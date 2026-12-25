#!/usr/bin/env python3
"""Rate-limited metadata-only YouTube search; atomically checkpoint every shop."""
import argparse
import json
import re
import subprocess
import time
from pathlib import Path

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--output', type=Path, default=Path.home() / 'ai-team-work/ramen-atlas-seed/youtube.json')
parser.add_argument('--batch-size', type=int, default=25)
parser.add_argument('--delay', type=float, default=2)
parser.add_argument('--retry-empty', action='store_true')
args = parser.parse_args()
root = Path(__file__).resolve().parents[1]
shops = json.loads((root / 'db/seed-300.json').read_text())
awards = json.loads((root / 'db/awards.json').read_text())
exclusions_path = root / 'db/youtube-exclusions.json'
exclusions = json.loads(exclusions_path.read_text()) if exclusions_path.exists() else {}
# Current Michelin recipients, then award winners, then the remaining shops.
shops.sort(key=lambda s: (s['michelin'] == 'none', s['id'] not in awards))
output = json.loads(args.output.read_text()) if args.output.exists() else {}
pending = [s for s in shops if s['id'] not in output or (args.retry_empty and not output[s['id']])]
args.output.parent.mkdir(parents=True, exist_ok=True)
failures = []
for index, shop in enumerate(pending):
    query = f"ytsearch3:{shop['name_ja']} ラーメン"
    try:
        result = subprocess.run([
            'yt-dlp', '--ignore-config', '--flat-playlist', '--skip-download',
            '--dump-single-json', '--no-warnings', '--socket-timeout', '20',
            '--retries', '2', '--extractor-retries', '2', query,
        ], capture_output=True, text=True, timeout=90, check=True)
        entries = json.loads(result.stdout).get('entries', [])
        videos = []
        for entry in entries:
            if (entry and re.fullmatch(r'[A-Za-z0-9_-]{11}', entry.get('id', ''))
                    and entry.get('title') and entry.get('live_status') != 'is_live'
                    and entry['id'] not in {v['video_id'] for v in videos}
                    and entry['id'] not in exclusions.get(shop['id'], [])):
                videos.append({'video_id': entry['id'], 'title': entry['title']})
        output[shop['id']] = videos[:3]
        temp = args.output.with_suffix('.tmp')
        temp.write_text(json.dumps(output, ensure_ascii=False, indent=2) + '\n')
        temp.replace(args.output)
        print(f"{index + 1}/{len(pending)} {shop['id']}: {len(videos)} videos; checkpoint {len(output)}/{len(shops)}", flush=True)
    except (subprocess.SubprocessError, ValueError) as error:
        failures.append(shop['id'])
        # Failed searches are not checkpointed as empty, so rerunning retries them.
        print(f"FAILED {shop['id']}: {type(error).__name__}", flush=True)
        time.sleep(15)
    time.sleep(max(1, args.delay))
    if (index + 1) % max(1, args.batch_size) == 0:
        print('Batch complete; cooling down for 10 seconds.', flush=True)
        time.sleep(10)
print(json.dumps({'searched': len(output), 'covered': sum(bool(v) for v in output.values()), 'failures': failures}), flush=True)
