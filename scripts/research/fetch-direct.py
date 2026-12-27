#!/usr/bin/env python3
"""Archive ordinary public HTML alongside provider extraction; no authenticated pages."""
import argparse
from collections import defaultdict
import concurrent.futures
import hashlib
import ipaddress
import json
from pathlib import Path
import re
import socket
import sqlite3
import threading
import time
from urllib.parse import urljoin, urlparse
import requests
from bs4 import BeautifulSoup
import trafilatura
from trafilatura.utils import decode_file

p=argparse.ArgumentParser()
p.add_argument('--watch',action='store_true')
p.add_argument('--limit',type=int,default=1200)
args=p.parse_args()
if not 1<=args.limit<=1600:raise SystemExit('Use --limit 1..1600')
db=sqlite3.connect('db/research.sqlite',timeout=30)
db.execute('PRAGMA busy_timeout=30000')
db.execute('''CREATE TABLE IF NOT EXISTS direct_attempts (
  url TEXT PRIMARY KEY,status TEXT NOT NULL,error TEXT,retrieved_at TEXT NOT NULL)''')
db.commit()
directory=Path('.wrangler/research/html');directory.mkdir(parents=True,exist_ok=True)
hosts=defaultdict(threading.Lock)

def safe_url(url):
    u=urlparse(url)
    if u.scheme not in ('http','https') or not u.hostname or u.username or u.password:
        raise ValueError('Not a public web URL')
    addrs=socket.getaddrinfo(u.hostname,u.port or (443 if u.scheme=='https' else 80),type=socket.SOCK_STREAM)
    if any(not ipaddress.ip_address(a[4][0]).is_global for a in addrs):raise ValueError('Non-public address')

def fetch(url):
    result={'url':url,'status':'failed','error':None,'at':time.strftime('%Y-%m-%dT%H:%M:%SZ',time.gmtime())}
    try:
        current=url
        for _ in range(5):
            safe_url(current)
            with hosts[urlparse(current).hostname]:
                r=requests.get(current,headers={'User-Agent':'RamenAtlas-Research/1.0'},timeout=15,allow_redirects=False,stream=True)
                if r.is_redirect:
                    current=urljoin(current,r.headers['Location']);r.close();time.sleep(0.4);continue
                if r.status_code!=200:
                    result['error']=f'HTTP {r.status_code}';r.close();return result
                if 'html' not in r.headers.get('Content-Type','').lower():
                    r.close();raise ValueError('Non-HTML response')
                content=bytearray()
                for chunk in r.iter_content(65536):
                    content.extend(chunk)
                    if len(content)>3_000_000:r.close();raise ValueError('HTML exceeds 3 MB')
                encoding=r.encoding if r.encoding and r.encoding.lower()!='iso-8859-1' else 'utf-8'
                r.close();time.sleep(0.4)
            html=decode_file(bytes(content));break
        else:raise ValueError('Too many redirects')
        path=directory/(hashlib.sha256(url.encode()).hexdigest()+'.html');path.write_text(html)
        soup=BeautifulSoup(html,'html.parser')
        title=soup.title.get_text(' ',strip=True) if soup.title else ''
        if re.search(r'Access Denied|Just a moment|Attention Required|403 Forbidden|Not Found',title,re.I):
            raise ValueError('Blocked or unavailable page')
        body=trafilatura.extract(html,include_comments=False,include_tables=True,favor_precision=True) or ''
        if len(body.strip())<350:raise ValueError('Insufficient readable text')
        og=[urljoin(current,m.get('content','')) for m in soup.select('meta[property="og:image"],meta[name="twitter:image"]') if m.get('content')]
        date=soup.select_one('meta[property="article:published_time"],meta[name="pubdate"]')
        metadata={'final_url':current,'og':og,'images':[
            {'url':urljoin(current,x.get('data-src') or x.get('src') or ''),'alt':x.get('alt','')}
            for x in soup.select('img')][:200]}
        result.update(status='completed',title=title,text=body,raw_file=str(path),metadata=metadata,
                      published_at=date.get('content') if date else None)
    except Exception as e:result['error']=str(e) if isinstance(e,ValueError) else type(e).__name__
    return result

done=0;idle=0
while done<args.limit:
    # Provider batches continue in priority order; ordinary HTML can be collected independently.
    candidates=[r[0] for r in db.execute('''SELECT j.url FROM fetch_jobs j LEFT JOIN direct_attempts a USING(url)
      WHERE j.status='pending' AND a.url IS NULL ORDER BY j.priority DESC,j.url DESC''')]
    groups=defaultdict(list)
    for url in candidates:groups[urlparse(url).hostname].append(url)
    todo=[]
    while groups and len(todo)<min(40,args.limit-done):
        for host in list(groups):
            todo.append(groups[host].pop(0))
            if not groups[host]:del groups[host]
            if len(todo)>=min(40,args.limit-done):break
    if not todo:
        active=db.execute("SELECT COUNT(*) FROM fetch_jobs WHERE status IN ('pending','scraping')").fetchone()[0]
        covered=db.execute('SELECT COUNT(DISTINCT shop_id) FROM shop_sources').fetchone()[0]
        total=db.execute('SELECT COUNT(*) FROM research_shops').fetchone()[0]
        if not args.watch or idle>=60 or (active==0 and covered==total):break
        idle+=1;time.sleep(15);continue
    idle=0
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
        for r in pool.map(fetch,todo):
            db.execute('INSERT OR REPLACE INTO direct_attempts VALUES(?,?,?,?)',(r['url'],r['status'],r['error'],r['at']))
            if r['status']=='completed':
                identity=json.dumps([r['url'],'direct-http','page_text',r['at'],r['text']],ensure_ascii=False,separators=(',',':'))
                cid=hashlib.sha256(identity.encode()).hexdigest()
                db.execute('''INSERT OR IGNORE INTO captures VALUES(?,?,?,?,?,?,?,?,?,?)''',
                  (cid,r['url'],'direct-http','page_text',r['at'],r['published_at'],r['text'],0,r['raw_file'],json.dumps(r['metadata'],ensure_ascii=False)))
                db.execute("UPDATE fetch_jobs SET status='completed',error=NULL,updated_at=? WHERE url=? AND status='pending'",(r['at'],r['url']))
            db.commit();done+=1
    print(json.dumps({'processed_this_run':done,'attempts':dict(db.execute('SELECT status,COUNT(*) FROM direct_attempts GROUP BY status'))}),flush=True)
db.close()
