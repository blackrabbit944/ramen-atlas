#!/usr/bin/env python3
"""Check official oEmbed metadata (never media) and recover untruncated titles."""
import json
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

root = Path(__file__).resolve().parents[1]
source = Path.home() / 'ai-team-work/ramen-atlas-seed/youtube.json'
target = source.with_suffix('.metadata.json')
metadata = json.loads(target.read_text()) if target.exists() else {}
while True:
    shops = json.loads(source.read_text())
    additions = json.loads((root / 'db/youtube-additions.json').read_text())
    candidates = {v['video_id'] for videos in [*shops.values(), *additions.values()] for v in videos}
    pending = sorted(candidates - metadata.keys())
    for video_id in pending:
        url = 'https://www.youtube.com/oembed?' + urllib.parse.urlencode({
            'url': f'https://www.youtube.com/watch?v={video_id}', 'format': 'json'})
        try:
            with urllib.request.urlopen(url, timeout=15) as response:
                data = json.load(response)
            metadata[video_id] = {'status': 'ok', 'title': data['title']}
        except urllib.error.HTTPError as error:
            if error.code in [401, 404]:
                metadata[video_id] = {'status': 'unavailable'}
            elif error.code == 403:
                metadata[video_id] = {'status': 'unverified'}
            else:
                print(f'Retry later: HTTP {error.code}', flush=True)
                time.sleep(10)
                continue
        except (OSError, ValueError):
            print(f'Retry later: {video_id}', flush=True)
            time.sleep(5)
            continue
        temp = target.with_suffix('.tmp')
        temp.write_text(json.dumps(metadata, ensure_ascii=False, indent=2) + '\n')
        temp.replace(target)
        if len(metadata) % 25 == 0:
            print(f'Checked {len(metadata)} video metadata records; {len(shops)}/304 shops searched', flush=True)
        time.sleep(0.6)
    if len(shops) == 304 and candidates.issubset(metadata):
        print(f'Completed metadata checks: {len(metadata)} videos', flush=True)
        break
    time.sleep(10)
