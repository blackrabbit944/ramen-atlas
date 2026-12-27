#!/usr/bin/env python3
"""Verify public YouTube metadata without fetching media or subtitles.

Inputs are shop ID -> candidate video arrays. Output remains in the ignored cache
for branch/language review, never in the publishable dataset. Requests are serial,
checkpointed, bounded and stop immediately on rate limiting.
"""
import argparse
import datetime
import json
import re
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / '.wrangler/video-language-cache'
SOURCES = json.loads((ROOT / 'db/youtube-language-sources.json').read_text())
EDITORIAL = json.loads((ROOT / 'db/youtube-language-editorial.json').read_text())


def save(path, value):
    temporary = path.with_suffix('.tmp')
    temporary.write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n')
    temporary.replace(path)


def resolve_language(value):
    """Accept an explicit spoken-language declaration, never a translated title.

    A title saying Chinese subtitles is not evidence of Chinese speech. This
    narrow fallback only applies when original ASR language is unavailable.
    """
    if value.get('language'):
        return value
    # Per-video editorial decisions are separate from automatic language evidence.
    # Match the immutable ID AND the reviewed creator/title; never trust a whole
    # channel or Chinese-looking title on its own, and never override ASR evidence.
    review = EDITORIAL.get(value.get('video_id'))
    if (review and review['channel_id'] == value.get('channel_id')
            and review['title'] == value.get('title')):
        return {**value, 'language': review['language'],
                'language_basis': 'Per-video editorial language classification; inferred from original creator/series context and authored description, not audio transcription',
                'language_evidence': review['evidence']}
    declaration = re.search(
        r'(?:[|｜【\[(])(?:廣東話|广东话|普通話|普通话|國語|国语|粵語|粤语)(?:食評|食评)?(?:[】\])]|\s*$)',
        value.get('title', ''),
    )
    if declaration:
        return {**value, 'language': 'zh',
            'language_basis': 'Creator explicitly labels spoken Chinese/Cantonese in the public video title; not inferred from subtitle availability',
            'language_evidence': declaration.group(0)}
    source = SOURCES.get(value.get('channel_id'))
    captions = value.get('manual_caption_languages', [])
    if (source and captions and set(captions).issubset(source['caption_languages'])
            and any(value.get('title', '').startswith(prefix) for prefix in source['series_prefixes'])):
        return {**value, 'language': source['language'],
                'language_basis': 'Reviewed spoken-language series AND matching creator-authored caption-language metadata; subtitle text not downloaded',
                'language_evidence': {'channel_id': value['channel_id'], 'caption_languages': captions}}
    return value


def fetch_metadata(video_id):
    request = urllib.request.Request(
        f'https://www.youtube.com/watch?v={video_id}&hl=en',
        headers={'User-Agent': 'Mozilla/5.0'},
    )
    with urllib.request.urlopen(request, timeout=25) as response:
        html = response.read().decode('utf-8')
    match = re.search(r'(?:var\s+)?ytInitialPlayerResponse\s*=\s*', html)
    if not match:
        raise ValueError('Missing player metadata')
    player, _ = json.JSONDecoder().raw_decode(html[match.end():])
    status = player.get('playabilityStatus', {})
    if status.get('status') != 'OK':
        raise ValueError('Video is unavailable: ' + str(status.get('status')))
    details = player.get('videoDetails', {})
    if details.get('videoId') != video_id:
        raise ValueError('Video ID mismatch')
    tracks = player.get('captions', {}).get('playerCaptionsTracklistRenderer', {}).get('captionTracks', [])
    languages = {track.get('languageCode', '').lower().split('-')[0] for track in tracks if track.get('kind') == 'asr'}
    original = next(iter(languages)) if len(languages) == 1 else ''
    language = 'zh' if original in ('zh', 'cmn', 'yue') else original
    return resolve_language({
        'video_id': video_id,
        'title': details.get('title', ''),
        'language': language,
        'channel': details.get('author', ''),
        'channel_id': details.get('channelId', ''),
        'description': details.get('shortDescription', '')[:16000],
        'embeddable': status.get('playableInEmbed') is True,
        'language_basis': 'YouTube original automatic-caption language metadata; captions not downloaded',
        'original_language_code': original,
        'manual_caption_languages': [track.get('languageCode', '') for track in tracks if track.get('kind') != 'asr'],
        'checked_at': datetime.datetime.now(datetime.timezone.utc).isoformat(),
    })


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--input', type=Path, default=ROOT / 'db/youtube.json')
    parser.add_argument('--max-requests', type=int, default=150)
    parser.add_argument('--refresh-unknown', action='store_true', help='Refresh cached unknown languages to collect additional caption-track metadata')
    parser.add_argument('--refresh-legacy', action='store_true', help='Recheck older extractor language guesses against original ASR metadata')
    parser.add_argument('--delay', type=float, default=2)
    parser.add_argument('--output', type=Path, default=CACHE / 'metadata-review.json')
    args = parser.parse_args()
    if args.max_requests < 0 or args.delay < 1:
        parser.error('Use a nonnegative request budget and a delay of at least one second')
    if not args.output.resolve().is_relative_to(CACHE.resolve()):
        parser.error('Review output must stay in the ignored metadata cache')
    CACHE.mkdir(parents=True, exist_ok=True)
    source = json.loads(args.input.read_text())
    known = {shop['id'] for shop in json.loads((ROOT / 'db/seed-300.json').read_text())}
    exclusions = json.loads((ROOT / 'db/youtube-exclusions.json').read_text())
    # Interleave shops: verify one candidate per shop before their second candidate.
    queue, associations = [], {}
    for shop_id, videos in source.items():
        if shop_id not in known:
            raise ValueError('Unknown shop: ' + shop_id)
        for video in videos:
            video_id = video['video_id']
            if not re.fullmatch(r'[A-Za-z0-9_-]{11}', video_id):
                raise ValueError('Invalid video ID')
            if video_id not in exclusions.get(shop_id, []):
                associations.setdefault(video_id, []).append(shop_id)
    for index in range(max(map(len, source.values()), default=0)):
        for videos in source.values():
            if index < len(videos):
                video_id = videos[index]['video_id']
                if video_id in associations and video_id not in queue:
                    queue.append(video_id)
    metadata, errors, requests = {}, {}, 0
    limited = False
    for video_id in queue:
        path = CACHE / f'{video_id}.json'
        if path.exists():
            metadata[video_id] = resolve_language(json.loads(path.read_text()))
    def checkpoint():
        rows = [
            {'shop_id': shop_id, **video}
            for video_id, video in metadata.items()
            for shop_id in associations[video_id]
        ]
        report = {'checked_at': datetime.datetime.now(datetime.timezone.utc).isoformat(),
                  'candidate_pairs': len(rows), 'new_requests': requests,
                  'rate_limited': limited, 'unresolved': len(queue) - len(metadata),
                  'errors': errors, 'videos': rows,
                  'publication': 'Review exact shop/branch and original language before publishing. Unknown languages stay hidden.'}
        save(args.output, report)
    checkpoint()
    try:
        for video_id in queue:
            cached = metadata.get(video_id)
            refresh = cached and (
                (args.refresh_unknown and not cached.get('language')) or
                (args.refresh_legacy and cached.get('language_basis') == 'YouTube original audio language metadata'))
            if (cached and not refresh) or requests >= args.max_requests:
                continue
            requests += 1
            try:
                value = fetch_metadata(video_id)
                save(CACHE / f'{video_id}.json', value)
                metadata[video_id] = value
            except urllib.error.HTTPError as error:
                errors[video_id] = f'HTTP {error.code}'
                if error.code == 429:
                    limited = True
                    break
            except (OSError, ValueError) as error:
                errors[video_id] = str(error)[:180]
            checkpoint()
            if requests % 10 == 0:
                print(json.dumps({'requests': requests, 'verified_metadata': len(metadata), 'errors': len(errors)}), flush=True)
            time.sleep(args.delay)
    finally:
        checkpoint()
    print(json.dumps({'output': str(args.output), 'verified_metadata': len(metadata),
                      'new_requests': requests, 'rate_limited': limited, 'errors': len(errors)}), flush=True)
    if limited:
        raise SystemExit(2)


if __name__ == '__main__':
    main()
