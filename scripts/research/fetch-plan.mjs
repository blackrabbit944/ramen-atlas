export function sourceScore(source) {
  const u = new URL(source.url),
    host = u.hostname.replace(/^www\./, '');
  if (
    /(^|\.)(youtube\.com|youtu\.be|instagram\.com|facebook\.com|tiktok\.com|x\.com|twitter\.com|tripadvisor\.[a-z.]+|trip\.com|autoreserve\.com)$/.test(
      host,
    )
  )
    return -1;
  if (
    /\.(pdf|jpg|jpeg|png|webp|mp4)(?:$|\?)/i.test(u.pathname) ||
    /\/(search|ranking|rank|categories)\//.test(u.pathname)
  )
    return -1;
  if (
    host === 'cookpit.jp' ||
    /\.(stores\.jp|base\.shop)$/.test(host) ||
    /\/(items|products)\//.test(u.pathname)
  )
    return -1;
  let score = Math.max(0, 8 - source.discovery_rank);
  if (/公式|Official|オフィシャル/.test(source.title)) score += 10;
  if (host === 'guide.michelin.com') score += u.pathname.includes('/restaurant/') ? 18 : -30;
  if (host === 'tablecheck.com') score += u.pathname.includes('/shops/') ? 15 : 5;
  if (host === 'tokyoramenoftheyear.com') score += 12;
  if (host === 'tabelog.com' || host === 's.tabelog.com') score += 3;
  if (/レビュー|実食|食べ歩|訪問|Review|食記/.test(source.title)) score += 3;
  return score;
}

export function planFetches(db, perShop = 4) {
  const put = db.prepare(`INSERT INTO fetch_jobs(url,priority,status,updated_at)
    VALUES(?,?,?,?) ON CONFLICT(url) DO UPDATE SET priority=MIN(fetch_jobs.priority,excluded.priority)`);
  let added = 0;
  for (const shop of db
    .prepare('SELECT id,priority FROM research_shops ORDER BY priority,id')
    .all()) {
    const rows = db
      .prepare(
        `SELECT s.url,s.title,ss.discovery_rank FROM shop_sources ss
      JOIN sources s USING(url) WHERE ss.shop_id=? AND ss.review_status NOT LIKE 'rejected%'`,
      )
      .all(shop.id);
    rows.sort(
      (a, b) =>
        sourceScore(b) - sourceScore(a) ||
        a.discovery_rank - b.discovery_rank ||
        a.url.localeCompare(b.url),
    );
    const hosts = new Map();
    let selected = 0;
    for (const s of rows) {
      if (selected >= perShop) break;
      const host = new URL(s.url).hostname.replace(/^www\./, '').replace(/^s\.tabelog/, 'tabelog');
      if (sourceScore(s) < 0 || (hosts.get(host) || 0) >= 2) continue;
      hosts.set(host, (hosts.get(host) || 0) + 1);
      selected++;
      const existing = db
        .prepare(
          `SELECT 1 FROM captures WHERE url=?
        AND content_kind='page_text' AND length(body)>200 LIMIT 1`,
        )
        .get(s.url);
      const result = put.run(
        s.url,
        shop.priority,
        existing ? 'completed' : 'pending',
        new Date().toISOString(),
      );
      added += result.changes;
    }
    // A failed URL is retained. Try a different candidate when a shop still lacks
    // two readable sources after its initial jobs finish; never retry a blocked URL.
    const readable = db
      .prepare(
        `SELECT COUNT(DISTINCT ss.url) n FROM shop_sources ss
      JOIN captures c USING(url) WHERE ss.shop_id=? AND c.content_kind='page_text'
      AND length(c.body)>200 AND ss.review_status NOT LIKE 'rejected%'`,
      )
      .get(shop.id).n;
    const active = db
      .prepare(
        `SELECT COUNT(*) n FROM shop_sources ss JOIN fetch_jobs j USING(url)
      WHERE ss.shop_id=? AND j.status IN ('pending','scraping')`,
      )
      .get(shop.id).n;
    if (readable < 2 && active === 0) {
      const alternative = rows.find(
        (s) =>
          sourceScore(s) >= 0 && !db.prepare('SELECT 1 FROM fetch_jobs WHERE url=?').get(s.url),
      );
      if (alternative) put.run(alternative.url, shop.priority, 'pending', new Date().toISOString());
    }
  }
  return added;
}
