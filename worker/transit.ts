import snapshot from '../db/transit/access.json' with { type: 'json' };
import type { ShopAccess } from '../src/types';

type Station = { id: string; name: string; lat: number; lng: number; line_ids: string[] };
type Entry = {
  station_id: string;
  distance_m: number | null;
  walk_minutes: number | null;
  walk_method: string;
};
const stations: Record<string, Station> = snapshot.stations;
const shops: Record<string, { lat: number; lng: number; stations: Entry[] }> = snapshot.shops;

export function stationAccess(shop: Record<string, unknown>): ShopAccess[] {
  const source = shops[String(shop.id)];
  // Never reuse calculated access after a shop's coordinates have changed.
  if (!source || source.lat !== Number(shop.lat) || source.lng !== Number(shop.lng)) return [];
  return source.stations.map((entry) => {
    const station = stations[entry.station_id];
    return {
      station_id: station.id,
      station_name: station.name,
      station_lat: station.lat,
      station_lng: station.lng,
      line_ids: station.line_ids,
      distance_m: entry.distance_m,
      walk_minutes: entry.walk_minutes,
      walk_estimate: entry.walk_method === 'geographic_estimate',
    };
  });
}
