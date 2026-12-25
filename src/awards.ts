import type { Shop } from './types';

// History comes from awards, independently of the current edition's michelin status.
const history = (shop: Shop) =>
  [shop.awards_ja, shop.awards_zh, shop.awards_zh_tw, shop.awards_ko, shop.awards_en]
    .filter(Boolean)
    .join(' ');
export const hasAwards = (shop: Shop) => Boolean(history(shop).trim());
export const hasBibHistory = (shop: Shop) =>
  /ビブグルマン|必比登|bib\s+gourmand|빕\s*구르망/i.test(history(shop));
export const hasMichelinHistory = (shop: Shop) =>
  /ミシュラン|米其林|michelin|미쉐린/i.test(history(shop)) &&
  (/星|\bstars?\b|스타/i.test(history(shop)) || hasBibHistory(shop));
