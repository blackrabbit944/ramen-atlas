import type { Lang } from './i18n';
export interface EditorialPhoto {
  subject?: 'ramen' | 'shop';
  url: string;
  source_url: string;
  publisher: string;
  width: number;
  height: number;
}
export interface ShopAccess {
  station_id: string;
  station_name: string;
  station_lat: number;
  station_lng: number;
  line_ids: string[];
  distance_m: number | null;
  walk_minutes: number | null;
  walk_estimate: boolean;
}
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
  awards_ja: string;
  awards_zh: string;
  awards_zh_tw: string;
  awards_ko: string;
  awards_en: string;
  lat: number;
  lng: number;
  area: string;
  station: string;
  access?: ShopAccess[];
  soup_type: string;
  photo_url: string | null;
  checkin_photo_url: string | null;
  editorial_photo?: EditorialPhoto | null;
  price_band: number | null;
  michelin: 'none' | 'bib_gourmand' | 'star';
  tier: 'none' | 'bib_gourmand' | 'star';
  michelin_years: { star: number[]; bib_gourmand: number[] };
  history_status: '' | 'closed' | 'relocated' | 'uncertain';
  average_rating: number | null;
  checkin_count: number;
  want_count?: number;
  eaten_count?: number;
  rating_count: number;
  want: boolean | number;
  eaten: boolean | number;
  my_rating: number | null;
}
export interface Checkin {
  id: string;
  shop_id: string;
  rating: number;
  comment: string;
  photo_url: string | null;
  photo_urls?: string[];
  visited_at: string;
  username: string;
  created_at: string;
}
export interface Atlas {
  user: { username: string };
  shops: Shop[];
  visited: number;
  target: number;
  checkins?: Checkin[];
}
export interface PopularUser {
  image?: string | null;
  rank: number;
  username: string;
  visited: number;
}
export const localized = (shop: Shop, field: 'name' | 'intro' | 'awards', lang: Lang) =>
  shop[`${field}_${lang.replace('-', '_')}` as keyof Shop] as string;

export interface ShopDetail {
  resources?: ShopResources | null;
  shop: Shop;
  avg: number | null;
  count: number;
  rating_distribution: Record<number, number>;
  my_review: Checkin | null;
  checkins: Checkin[];
  nextOffset: number | null;
}
export interface ShopVideo {
  video_id: string;
  title: string;
  language?: 'ja' | 'zh' | 'ko' | 'en';
}
export interface ShopResources {
  long_ja: string;
  long_zh: string;
  long_zh_tw: string;
  long_ko: string;
  long_en: string;
  official_url: string;
  michelin_url: string;
  videos: ShopVideo[];
  guide?: ShopGuide;
}

export interface ShopGuide {
  location_precision?: 'address_area';
  location_source?: string;
  checked_at?: string;
  address?: string;
  google_place_id?: string;
  google_embed_url?: string;
  links?: {
    url: string;
    kind: 'official' | 'booking' | 'guide' | 'review';
    publisher: string;
    language: string;
    title: Record<Lang, string>;
    description: Record<Lang, string>;
    image?: {
      url: string;
      source_url: string;
      width: number;
      height: number;
    };
  }[];
}
