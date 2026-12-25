import type { Lang } from './i18n';
export interface Shop {
  id: string;
  name_ja: string;
  name_zh: string;
  name_zh_tw: string;
  name_ko: string;
  name_en: string;
  intro_ja: string;
  intro_zh: string;
  intro_zh_tw: string;
  intro_ko: string;
  intro_en: string;
  lat: number;
  lng: number;
  area: string;
  station: string;
  soup_type: string;
  price_band: number;
  michelin: 'none' | 'bib_gourmand' | 'star';
  average_rating: number | null;
  checkin_count: number;
}
export interface Checkin {
  id: string;
  shop_id: string;
  rating: number;
  comment: string;
  photo_url: string | null;
  visited_at: string;
  username: string;
}
export interface Atlas {
  user: { username: string };
  shops: Shop[];
  visited: number;
  target: number;
  checkins?: Checkin[];
}
export const localized = (shop: Shop, field: 'name' | 'intro', lang: Lang) =>
  shop[`${field}_${lang.replace('-', '_')}` as keyof Shop] as string;
