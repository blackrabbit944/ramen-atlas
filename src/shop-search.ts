import type { Shop } from './types';

const normalize = (value: string) =>
  value
    .normalize('NFKC')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]/gu, '');

export function matchesShopName(shop: Shop, query: string) {
  const term = normalize(query);
  return (
    !term ||
    [shop.name_ja, shop.name_zh, shop.name_zh_tw, shop.name_en, shop.name_ko].some((name) =>
      normalize(name || '').includes(term),
    )
  );
}
