#!/usr/bin/env python3
"""Archive page-provided cover candidates. Images remain unreviewed and unpublished."""
import argparse
import concurrent.futures
import hashlib
import io
import ipaddress
import json
from pathlib import Path
import socket
import sqlite3
import time
from urllib.parse import urljoin, urlparse
import requests
from PIL import Image

parser = argparse.ArgumentParser()
parser.add_argument('--watch', action='store_true')
parser.add_argument('--limit', type=int, default=1400)
args = parser.parse_args()
if not 1 <= args.limit <= 2000:
    raise SystemExit('Use --limit 1..2000')
root = Path('.wrangler/research/assets')
root.mkdir(parents=True, exist_ok=True)
db = sqlite3.connect('db/research.sqlite', timeout=30)
db.execute('PRAGMA busy_timeout=30000')
db.execute('''CREATE TABLE IF NOT EXISTS image_candidates (
    source_url TEXT NOT NULL REFERENCES sources(url), image_url TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending', local_path TEXT, width INTEGER, height INTEGER,
    mime_type TEXT, error TEXT, retrieved_at TEXT,
    review_status TEXT NOT NULL DEFAULT 'unreviewed', PRIMARY KEY(source_url,image_url))''')

def public(url):
    p = urlparse(url)
    if p.scheme != 'https' or not p.hostname or p.username or p.password:
        raise ValueError('Invalid public image URL')
    addresses = socket.getaddrinfo(p.hostname, p.port or 443, type=socket.SOCK_STREAM)
    if not addresses or any(not ipaddress.ip_address(a[4][0]).is_global for a in addresses):
        raise ValueError('Non-public image host')
    return url

def download(item):
    source, image_url = item
    result = dict(source=source, image_url=image_url, status='failed', path=None, width=None,
                  height=None, mime=None, error=None, at=time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()))
    try:
        current = image_url
        for _ in range(5):
            public(current)
            r = requests.get(current, timeout=20, stream=True, allow_redirects=False,
                             headers={'User-Agent':'RamenAtlas-Research/1.0'})
            if r.is_redirect:
                current = urljoin(current, r.headers['Location']); r.close(); continue
            r.raise_for_status()
            content = bytearray()
            for part in r.iter_content(65536):
                content.extend(part)
                if len(content) > 10_000_000:
                    r.close(); raise ValueError('Image exceeds 10 MB')
            r.close(); break
        else:
            raise ValueError('Too many image redirects')
        im = Image.open(io.BytesIO(content)); im.verify()
        if im.width < 120 or im.height < 80 or im.width * im.height > 60_000_000:
            raise ValueError('Icon or oversized image')
        suffix = {'JPEG':'.jpg','PNG':'.png','WEBP':'.webp','AVIF':'.avif','GIF':'.gif'}.get(im.format)
        if not suffix:
            raise ValueError('Unsupported image format')
        path = root / (hashlib.sha256(image_url.encode()).hexdigest() + suffix)
        path.write_bytes(content)
        result.update(status='downloaded', path=str(path), width=im.width, height=im.height,
                      mime=Image.MIME.get(im.format))
    except Exception as e:
        result['error'] = type(e).__name__
    return result

done = 0
idle = 0
while done < args.limit:
    for source, metadata in db.execute("SELECT url,metadata_json FROM captures WHERE content_kind='page_text' AND metadata_json<>'{}'").fetchall():
        m = json.loads(metadata)
        candidates = []
        for key in ('ogImage','og:image','twitter:image','twitter:image:src'):
            v = m.get(key)
            if isinstance(v, str) and v.startswith('https://'):
                candidates.append(v)
        og = m.get('og', [])
        if isinstance(og, dict):
            og = [og.get(k) for k in ('og:image', 'twitter:image', 'twitter:image:src')]
        candidates.extend(u for u in og if isinstance(u,str) and u.startswith('https://'))
        # Prefer explicitly declared page covers. All other image URLs stay in captures.
        for u in list(dict.fromkeys(candidates))[:2]:
            db.execute('INSERT OR IGNORE INTO image_candidates(source_url,image_url) VALUES(?,?)',(source,u))
    db.commit()
    todo = db.execute("SELECT source_url,image_url FROM image_candidates WHERE status='pending' LIMIT ?",(min(40,args.limit-done),)).fetchall()
    if not todo:
        active = db.execute("SELECT COUNT(*) FROM fetch_jobs WHERE status IN ('pending','scraping')").fetchone()[0]
        covered = db.execute('SELECT COUNT(DISTINCT shop_id) FROM shop_sources').fetchone()[0]
        total = db.execute('SELECT COUNT(*) FROM research_shops').fetchone()[0]
        if not args.watch or idle >= 120 or (active == 0 and covered == total and idle >= 2):
            break
        idle += 1
        time.sleep(15)
        continue
    idle = 0
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        for r in pool.map(download,todo):
            db.execute('''UPDATE image_candidates SET status=?,local_path=?,width=?,height=?,mime_type=?,error=?,retrieved_at=?
                WHERE source_url=? AND image_url=?''',
                (r['status'],r['path'],r['width'],r['height'],r['mime'],r['error'],r['at'],r['source'],r['image_url']))
            db.commit(); done += 1
    counts = dict(db.execute('SELECT status,COUNT(*) FROM image_candidates GROUP BY status'))
    print(json.dumps({'processed_this_run':done,'images':counts}),flush=True)
db.close()
