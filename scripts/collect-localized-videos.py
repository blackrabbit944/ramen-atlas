#!/usr/bin/env python3
"""Collect shop-matched YouTube metadata, verifying original language without downloading media."""
import concurrent.futures
import argparse
import json
import re
import subprocess
import threading
import time
import unicodedata
import urllib.request
import urllib.error
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / '.wrangler/video-language-cache'
CACHE.mkdir(parents=True, exist_ok=True)
OUTPUT = CACHE / 'candidates.json'
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--retry', action='store_true', help='Recheck previously collected candidates using the local cache')
parser.add_argument('--shop', action='append', help='Limit searches to the specified shop ID (repeatable)')
args = parser.parse_args()
shops = json.loads((ROOT / 'db/seed-300.json').read_text())
existing = json.loads((ROOT / 'db/youtube.json').read_text())
exclusions = json.loads((ROOT / 'db/youtube-exclusions.json').read_text())
result = json.loads(OUTPUT.read_text()) if OUTPUT.exists() else {}
lock = threading.Lock()
failures = []
stopped = threading.Event()

class RateLimited(Exception):
    pass

def normalized(value):
    return re.sub(r'[^\w一-龯ぁ-んァ-ヶ가-힣]', '', unicodedata.normalize('NFKC', value).lower())

def metadata(video_id):
    path = CACHE / f'{video_id}.json'
    if path.exists():
        return json.loads(path.read_text())
    # One HTML metadata request. Do not fetch media, manifests, captions or player JavaScript.
    request = urllib.request.Request(f'https://www.youtube.com/watch?v={video_id}&hl=en', headers={'User-Agent': 'Mozilla/5.0'})
    try:
        with urllib.request.urlopen(request, timeout=20) as response:
            html = response.read().decode('utf-8')
    except urllib.error.HTTPError as error:
        if error.code == 429:
            raise RateLimited('YouTube returned HTTP 429; stop and resume after the limit clears.') from error
        raise
    match = re.search(r'var ytInitialPlayerResponse\s*=\s*(\{.+?\});', html, re.S)
    if not match:
        raise ValueError('Player metadata is unavailable')
    player = json.loads(match.group(1))
    if player.get('playabilityStatus', {}).get('status') != 'OK':
        raise ValueError('Video is unavailable')
    data = player.get('videoDetails', {})
    caption_tracks = player.get('captions', {}).get('playerCaptionsTracklistRenderer', {}).get('captionTracks', [])
    original_languages = {track.get('languageCode', '').lower().split('-')[0] for track in caption_tracks if track.get('kind') == 'asr'}
    language = next(iter(original_languages)) if len(original_languages) == 1 else ''
    language = 'zh' if language in ('zh', 'cmn', 'yue') else language
    value = {
        'video_id': video_id,
        'title': data.get('title', ''),
        'language': language,
        'channel': data.get('author', ''),
        'description': data.get('shortDescription', '')[:12000],
        'embeddable': bool(player.get('playabilityStatus', {}).get('playableInEmbed')),
        'language_basis': 'YouTube original automatic-caption language metadata; captions not downloaded',
    }
    path.write_text(json.dumps(value, ensure_ascii=False))
    return value

def extract(url, flat=True):
    command = ['yt-dlp', '--ignore-config', '--skip-download', '--dump-single-json',
               '--no-warnings', '--socket-timeout', '15', '--retries', '0', '--extractor-retries', '0']
    if flat:
        command.append('--flat-playlist')
    process = subprocess.run(command + [url], capture_output=True, text=True, timeout=60)
    if '429' in process.stderr:
        raise RateLimited('YouTube search returned HTTP 429; collection paused.')
    process.check_returncode()
    return json.loads(process.stdout)

def aliases(shop):
    values = [shop[f'name_{lang}'] for lang in ('ja', 'zh', 'zh_tw', 'ko', 'en')]
    # Keep distinctive shop names while removing descriptive Japanese prefixes.
    for name in list(values):
        clean = re.sub(r'^(?:創作麺工房|Japanese Soba Noodles|SOBAHOUSE|自家製麺|中華そば|中華蕎麦|らぁ麺|らーめん|ラーメン|麺屋|麺処|支那そば)\s*', '', name, flags=re.I)
        if len(normalized(clean)) >= 3:
            values.append(clean)
    specific = {
        'nakiryu': ['鳴龍', '鸣龙', 'nakiryu', '나키류'],
        'japanese-soba-noodles-tsuta': ['蔦拉麵', '蔦ラーメン', '茑拉面', 'tsuta', '츠타'],
        'ginza-hachigou': ['銀座八五', '银座八五', 'hachigo', '하치고'],
        'soba-house-konjiki-hototogisu': ['金色不如帰', '金色不如歸', '金色不如归', 'hototogisu', '호토토기스'],
    }
    return {normalized(v) for v in values if len(normalized(v)) >= 3} | set(map(normalized, specific.get(shop['id'], [])))

def related(shop, video, trusted_ids):
    text = normalized(video.get('title', ''))
    if re.search(r'カップ|日清|杯麵|杯面|泡麵|泡面|instant|cup ramen|cup noodle|컵라면|inspired by|homemade|recipe|試作|原點|原点|読み上げ|Singapore|NYC|New York|Manila|Bangkok|central world', video.get('title', ''), re.I):
        return False
    return video['video_id'] in trusted_ids or any(alias in text for alias in aliases(shop))

def probable_language(title):
    # Used only to avoid irrelevant metadata requests; never used as publication evidence.
    if len(re.findall(r'[가-힣]', title)) >= 4:
        return 'ko'
    if len(re.findall(r'[ぁ-んァ-ヶ]', title)) >= 5:
        return 'ja'
    if len(re.findall(r'[A-Za-z]{3,}', title)) >= 5:
        return 'en'
    if len(re.findall(r'[一-龯]', title)) >= 6:
        return 'zh'
    return None

def collect(shop):
    if stopped.is_set():
        return
    shop_id = shop['id']
    candidates = {v['video_id']: v for v in existing.get(shop_id, [])}
    trusted_ids = set(candidates)
    searches = {
        'ja': f"{shop['name_ja']} ラーメン",
        'zh': f"{shop['name_zh']} 東京 拉麵",
        'ko': f"{shop['name_ko']} 도쿄 라멘",
        'en': f"{shop['name_en']} Tokyo ramen review",
    }
    query_failures = []
    for language, query in searches.items():
        if stopped.is_set():
            return
        search_path = CACHE / f'search-{shop_id}-{language}.json'
        try:
            if search_path.exists():
                entries = json.loads(search_path.read_text())
            else:
                entries = extract('ytsearch20:' + query).get('entries', [])
                search_path.write_text(json.dumps(entries, ensure_ascii=False))
            for v in entries:
                if not v or not re.fullmatch(r'[A-Za-z0-9_-]{11}', v.get('id', '')):
                    continue
                candidate = {'video_id': v['id'], 'title': v.get('title', ''), 'description': v.get('description') or ''}
                if related(shop, candidate, trusted_ids):
                    candidates[v['id']] = candidate
        except RateLimited:
            stopped.set()
            raise
        except (subprocess.SubprocessError, ValueError) as error:
            query_failures.append(language)
        time.sleep(1)
    accepted = {language: [] for language in searches}
    unresolved = 0
    for video_id, candidate in candidates.items():
        if stopped.is_set():
            return
        if video_id in exclusions.get(shop_id, []):
            continue
        likely = probable_language(candidate['title'])
        if likely and len(accepted[likely]) >= 8:
            continue
        try:
            video = metadata(video_id)
            language = video['language']
            if language in accepted and len(accepted[language]) < 8 and video['embeddable'] and related(shop, video, trusted_ids):
                accepted[language].append({key: video[key] for key in ('video_id', 'title', 'language')})
            elif language not in accepted:
                unresolved += 1
        except RateLimited:
            stopped.set()
            raise
        except (subprocess.SubprocessError, ValueError, OSError):
            unresolved += 1
        time.sleep(1)
    with lock:
        result[shop_id] = [v for language in accepted for v in accepted[language]]
        temp = OUTPUT.with_suffix('.tmp')
        temp.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n')
        temp.replace(OUTPUT)
        summary_path = CACHE / f'coverage-{shop_id}.json'
        summary = {'counts': {k: len(v) for k, v in accepted.items()}, 'failed_searches': query_failures, 'unresolved_metadata': unresolved}
        summary_path.write_text(json.dumps(summary))
        if query_failures:
            failures.append(shop_id)
        print(f'{len(result)}/{len(shops)} {shop_id}: {summary}', flush=True)

shops.sort(key=lambda s: (s.get('tier') != 'star', s['michelin'] == 'none', s['id']))
pending = [s for s in shops if (not args.shop or s['id'] in args.shop) and (args.retry or s['id'] not in result)]
with concurrent.futures.ThreadPoolExecutor(max_workers=1) as pool:
    for completed in concurrent.futures.as_completed([pool.submit(collect, shop) for shop in pending]):
        try:
            completed.result()
        except RateLimited as error:
            print(str(error), flush=True)
print(json.dumps({'candidate_shops': len(result), 'videos': sum(map(len, result.values())), 'search_failures': failures, 'rate_limited': stopped.is_set(), 'publication': 'Candidates require title, branch and language review before copying to db/youtube-localized.json.'}), flush=True)
if stopped.is_set():
    raise SystemExit(2)
