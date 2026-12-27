#!/usr/bin/env python3
"""Build reproducible station access from a cached, paginated Tokyo rail snapshot.

No straight-line distance is represented as a measured walking route. Walking
minutes are explicitly estimates: station representative point to shop, 1.35
detour factor, 80 metres/minute, rounded up. Routing links let visitors confirm.
"""
import argparse
import collections
import datetime
import json
import math
import subprocess
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / '.wrangler/transit-cache'
SOURCE = 'https://train.teraren.com/prefectures/13/stations.json'
ALIASES = {11311: 11312}  # Tokyo Chuo Main Line and Chuo Rapid share the local corridor.
EXCLUDED = {11328}  # Narita Express is a reserved-seat limited express, not local access.


def distance(a, b):
    lat1, lat2 = math.radians(a['lat']), math.radians(b['lat'])
    dlat, dlon = lat2 - lat1, math.radians(b['lng'] - a['lng'])
    h = math.sin(dlat / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin(dlon / 2) ** 2
    return 6371000 * 2 * math.asin(min(1, math.sqrt(h)))


def download():
    CACHE.mkdir(parents=True, exist_ok=True)
    result = []
    for page in range(1, 41):
        path = CACHE / f'tokyo-stations-page-{page}.json'
        if not path.exists():
            temp = path.with_suffix('.tmp')
            subprocess.run(['curl', '-fsS', '--max-time', '30', f'{SOURCE}?page={page}', '-o', str(temp)], check=True)
            rows = json.loads(temp.read_text())
            if not isinstance(rows, list):
                raise ValueError('Unexpected station response')
            temp.replace(path)
            time.sleep(0.5)
        rows = json.loads(path.read_text())
        result.extend(rows)
        if len(rows) < 50:
            break
    else:
        raise ValueError('Pagination exceeded the expected Tokyo station budget')
    if len(result) < 800 or len({s['station_cd'] for s in result}) != len(result):
        raise ValueError('Incomplete or repeated station pages')
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--download', action='store_true')
    args = parser.parse_args()
    cache_file = CACHE / 'all-tokyo-stations.json'
    if args.download:
        rows = download()
        cache_file.write_text(json.dumps(rows, ensure_ascii=False, indent=2) + '\n')
    else:
        rows = json.loads(cache_file.read_text())
    catalog = json.loads((ROOT / 'db/transit/lines.json').read_text())
    line_ids = {line['id'] for line in catalog}
    grouped = collections.defaultdict(list)
    for row in rows:
        line = row['line_cd']
        if row['e_status'] != 0 or line < 10000 or line in EXCLUDED:
            continue
        # Separate differently named connected stations, e.g. Bakurocho and
        # Bakuro-yokoyama. Merge the same named station across operators/lines.
        grouped[(row['station_g_cd'], row['station_name'])].append(row)
    stations = []
    for (group, name), members in grouped.items():
        station = {
            'id': str(min(s['station_cd'] for s in members)), 'name': name,
            'lat': round(sum(float(s['lat']) for s in members) / len(members), 6),
            'lng': round(sum(float(s['lon']) for s in members) / len(members), 6),
            'line_ids': sorted({str(ALIASES.get(s['line_cd'], s['line_cd'])) for s in members}),
        }
        stations.append(station)
    shops = json.loads((ROOT / 'db/seed-300.json').read_text())
    pending = json.loads((ROOT / 'db/transit/pending.json').read_text())
    access = {}
    used = {}
    for shop in shops:
        ranked = sorted(((distance(shop, s), s) for s in stations), key=lambda row: row[0])
        nearby = [row for row in ranked if row[0] <= 900] or ranked[:1]
        # Known inaccurate shop coordinates must not publish invented access.
        # Keep the recorded primary station/line, but withhold distance/time.
        if shop['id'] in pending:
            nearby = [row for row in ranked if row[1]['name'] == shop['station']][:1]
            if not nearby:
                raise ValueError(f"Unresolved primary station: {shop['id']}")
        entries = []
        for metres, station in nearby:
            unknown = set(station['line_ids']) - line_ids
            if unknown:
                raise ValueError(f'Missing line labels/colors: {unknown}')
            used[station['id']] = station
            unconfirmed = shop['id'] in pending
            entries.append({'station_id': station['id'], 'distance_m': None if unconfirmed else round(metres),
                            'walk_minutes': None if unconfirmed else max(1, math.ceil(metres * 1.35 / 80)),
                            'walk_method': 'pending' if unconfirmed else 'geographic_estimate'})
        access[shop['id']] = {'lat': shop['lat'], 'lng': shop['lng'], 'stations': entries}
    result = {
        'updated_at': datetime.date.today().isoformat(),
        'source': {'provider': 'TERAREN / 駅データ.jp', 'url': SOURCE,
                   'terms': 'https://www.ekidata.jp/agreement.php',
                   'api_docs': 'https://train.teraren.com/doc'},
        'method': {'radius_m': 900, 'fallback': 'Nearest station if none within radius',
                   'walk_method': 'geographic_estimate', 'detour_factor': 1.35,
                   'walking_metres_per_minute': 80,
                   'note': 'Not a measured pedestrian route. Based on representative station points and existing shop coordinates; exits, crossings and barriers affect actual time.'},
        'stations': dict(sorted(used.items())), 'shops': access,
    }
    (ROOT / 'db/transit/access.json').write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n')
    print(json.dumps({'shops': len(access), 'stations': len(used),
                      'multi_station_shops': sum(len(s['stations']) > 1 for s in access.values()),
                      'lines': len({lid for s in used.values() for lid in s['line_ids']})}))


if __name__ == '__main__':
    main()
