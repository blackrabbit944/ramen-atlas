export const SHOP_CACHE_KEY = 'shops:public:v1';
export const SHOP_CACHE_TTL = 2 * 60 * 60;
type CacheEnv = { SHOP_CACHE?: KVNamespace };
export async function cachedShops<T>(env: CacheEnv, load: () => Promise<T[]>) {
  if (!env.SHOP_CACHE) return { shops: await load(), status: 'BYPASS' };
  try {
    const value = await env.SHOP_CACHE.get<{ version: number; created_at: number; shops: T[] }>(
      SHOP_CACHE_KEY,
      'json',
    );
    if (
      value?.version === 1 &&
      Array.isArray(value.shops) &&
      Date.now() - value.created_at < SHOP_CACHE_TTL * 1000
    )
      return { shops: value.shops, status: 'HIT' };
  } catch {
    /* Cache outages must not make the atlas unavailable. */
  }
  const shops = await load();
  try {
    await env.SHOP_CACHE.put(
      SHOP_CACHE_KEY,
      JSON.stringify({ version: 1, created_at: Date.now(), shops }),
      { expirationTtl: SHOP_CACHE_TTL },
    );
  } catch {
    /* The database result is still valid. */
  }
  return { shops, status: 'MISS' };
}
export async function invalidateShopCache(env: CacheEnv) {
  try {
    await env.SHOP_CACHE?.delete(SHOP_CACHE_KEY);
  } catch {
    /* The two-hour TTL remains a fallback. */
  }
}
