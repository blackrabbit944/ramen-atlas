#!/usr/bin/env python3
"""Find Chinese/English video candidates; never download media or publish results.

Simplified and traditional Chinese queries both feed the zh pool. Search-language
hints are not evidence of spoken language: use collect-youtube-metadata.py and
review the exact shop/branch before importing any result.
"""
import argparse
import hashlib
import json
import re
import subprocess
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / '.wrangler/video-language-cache'


def save(path, value):
    temporary = path.with_suffix('.tmp')
    temporary.write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n')
    temporary.replace(path)


def queries(shop, language):
    # Long translated shop names often return generic travel videos. Keep the
    # distinctive names that creators actually put in titles.
    aliases = {
        'japanese-soba-noodles-tsuta': ('蔦拉麵', 'Tsuta'),
        'nakiryu': ('鳴龍', 'Nakiryu'),
        'soba-house-konjiki-hototogisu': ('金色不如帰', 'Konjiki Hototogisu'),
        'homemade-ramen-muginae': ('麦苗', 'Muginae'),
        'ginza-hachigou': ('銀座八五', 'Ginza Hachigo'),
        'mensobo-mutekiya': ('無敵家', 'Mutekiya'),
        'karashibi-miso-ramen-kikanbo-kanda-honten': ('神田 鬼金棒', 'Kanda Kikanbo'),
        'karashibi-miso-ramen-kikanbo-ikebukuro': ('池袋 鬼金棒', 'Ikebukuro Kikanbo'),
        'fuunji-shinjuku-honten': ('新宿 風雲児', 'Shinjuku Fuunji'),
        'rokurinsha-tokyo-ramen-street': ('東京站 六厘舎', 'Tokyo Station Rokurinsha'),
        'ginza-kagari-honten': ('銀座 篝', 'Ginza Kagari'),
        'ebisoba-ichigen-shinjuku': ('新宿 一幻', 'Shinjuku Ichigen'),
    }
    names = aliases.get(shop['id'])
    if language == 'zh':
        return [f"{names[0] if names else shop['name_zh']} 东京 拉面 中文",
                f"{names[0] if names else shop['name_zh_tw']} 東京 拉麵 食記"]
    return [f"{names[1] if names else shop['name_en']} Tokyo ramen review"]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--language', action='append', choices=['zh', 'en'], required=True)
    parser.add_argument('--shop', action='append')
    parser.add_argument('--max-searches', type=int, default=60)
    parser.add_argument('--results', type=int, default=12)
    parser.add_argument('--delay', type=float, default=2)
    args = parser.parse_args()
    if args.max_searches < 0 or not 1 <= args.results <= 30 or args.delay < 1:
        parser.error('Use a nonnegative budget, 1–30 results and at least one second delay')
    CACHE.mkdir(parents=True, exist_ok=True)
    shops = json.loads((ROOT / 'db/seed-300.json').read_text())
    published = json.loads((ROOT / 'db/youtube-localized.json').read_text())
    exclusions = json.loads((ROOT / 'db/youtube-exclusions.json').read_text())
    if args.shop:
        unknown = set(args.shop) - {s['id'] for s in shops}
        if unknown:
            parser.error('Unknown shops: ' + ', '.join(sorted(unknown)))
        shops = [s for s in shops if s['id'] in args.shop]
    languages = list(dict.fromkeys(args.language))
    work = {}
    for lang in languages:
        count = lambda s: sum(v['language'] == lang for v in published.get(s['id'], []))
        work[lang] = sorted([s for s in shops if count(s) < 8],
                            key=lambda s: (count(s) > 0, s.get('tier') != 'star', s['michelin'] == 'none', count(s), s['id']))
    output = CACHE / ('targeted-' + '-'.join(sorted(languages)) + '-candidates.json')
    report_path = output.with_name(output.stem + '-report.json')
    candidates = json.loads(output.read_text()) if output.exists() else {}
    requests, errors, limited = 0, [], False
    for index in range(max(map(len, work.values()), default=0)):
        for lang in languages:
            if index >= len(work[lang]):
                continue
            shop = work[lang][index]
            for query in queries(shop, lang):
                key = hashlib.sha256(f'{args.results}:{query}'.encode()).hexdigest()[:20]
                path = CACHE / f'discovery-{key}.json'
                if path.exists():
                    entries = json.loads(path.read_text())
                else:
                    if requests >= args.max_searches:
                        continue
                    requests += 1
                    command = ['yt-dlp', '--ignore-config', '--skip-download', '--flat-playlist',
                               '--dump-single-json', '--no-warnings', '--socket-timeout', '15',
                               '--retries', '0', '--extractor-retries', '0',
                               f'ytsearch{args.results}:' + query]
                    try:
                        process = subprocess.run(command, capture_output=True, text=True, timeout=60)
                        if '429' in process.stderr:
                            limited = True
                            break
                        if process.returncode:
                            raise ValueError('Search failed')
                        entries = json.loads(process.stdout).get('entries', [])
                        save(path, entries)
                    except (ValueError, subprocess.SubprocessError) as error:
                        errors.append({'shop_id': shop['id'], 'language': lang, 'error': str(error)[:100]})
                        continue
                    time.sleep(args.delay)
                bucket = candidates.setdefault(shop['id'], [])
                for video in entries:
                    if not video or not re.fullmatch(r'[A-Za-z0-9_-]{11}', video.get('id', '')):
                        continue
                    vid = video['id']
                    if vid in exclusions.get(shop['id'], []):
                        continue
                    row = next((v for v in bucket if v['video_id'] == vid), None)
                    if row is None:
                        row = {'video_id': vid, 'title': video.get('title', ''),
                               'channel': video.get('channel', ''), 'search_languages': [],
                               'queries': []}
                        bucket.append(row)
                    if lang not in row['search_languages']:
                        row['search_languages'].append(lang)
                    if query not in row['queries']:
                        row['queries'].append(query)
                save(output, candidates)
                save(report_path, {'new_searches': requests, 'errors': errors, 'rate_limited': limited,
                                   'note': 'Search hints only; original language and exact branch require review.'})
                print(json.dumps({'shop': shop['id'], 'pool': lang, 'candidates': len(bucket), 'new_searches': requests}), flush=True)
            if limited:
                break
        if limited:
            break
    save(report_path, {'new_searches': requests, 'errors': errors, 'rate_limited': limited})
    print(json.dumps({'output': str(output), 'shops': len(candidates), 'new_searches': requests, 'rate_limited': limited}), flush=True)
    if limited:
        raise SystemExit(2)


if __name__ == '__main__':
    main()
