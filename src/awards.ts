import type { Shop } from './types';

// Structured edition years distinguish past stars from Bib years and current listings.
const history = (shop: Shop) =>
  [shop.awards_ja, shop.awards_zh, shop.awards_zh_tw, shop.awards_ko, shop.awards_en]
    .filter(Boolean)
    .join(' ');
export const hasAwards = (shop: Shop) => Boolean(history(shop).trim());
export const hasBibHistory = (shop: Shop) => Boolean(shop.michelin_years?.bib_gourmand.length);
export const hasMichelinHistory = (shop: Shop) => shop.tier === 'star';
export const bibInYear = (shop: Shop, year: string) =>
  hasBibHistory(shop) && (!year || shop.michelin_years.bib_gourmand.includes(Number(year)));
export const michelinEditions = Array.from({ length: 12 }, (_, index) => 2015 + index);
