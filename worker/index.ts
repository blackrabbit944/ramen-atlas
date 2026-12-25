import { createAuth, type Env } from './auth';
const soups = [
  'shoyu',
  'miso',
  'tonkotsu',
  'shio',
  'gyokai',
  'iekei',
  'jiro',
  'tsukemen',
  'tantan',
  'vegan',
  'other',
];
const langs = ['ja', 'zh', 'zh-tw', 'ko', 'en'];
const json = (value: unknown, status = 200) =>
  Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } });
class HttpError extends Error {
  constructor(
    public code: string,
    public status = 400,
  ) {
    super(code);
  }
}
const checkinPhoto = `(SELECT cp.photo_url FROM checkins cp WHERE cp.shop_id=s.id AND cp.photo_url IS NOT NULL ORDER BY cp.created_at DESC,cp.id DESC LIMIT 1) AS checkin_photo_url`;
const latestRating = `NOT EXISTS (
  SELECT 1 FROM checkins newer WHERE newer.shop_id=c.shop_id AND newer.user_id=c.user_id
  AND (newer.created_at>c.created_at OR (newer.created_at=c.created_at AND newer.id>c.id))
)`;
// Each diner contributes their latest rating; repeat visits remain in the check-in history.
const shopSelect = `SELECT s.*, ${checkinPhoto},
  ROUND(AVG(c.rating),1) AS average_rating, COUNT(c.id) AS rating_count,
  (SELECT COUNT(*) FROM checkins total WHERE total.shop_id=s.id) AS checkin_count,
  EXISTS(SELECT 1 FROM wants w WHERE w.shop_id=s.id AND w.user_id=?) AS want,
  EXISTS(SELECT 1 FROM checkins mine WHERE mine.shop_id=s.id AND mine.user_id=?) AS eaten,
  (SELECT mine.rating FROM checkins mine WHERE mine.shop_id=s.id AND mine.user_id=? ORDER BY mine.created_at DESC,mine.id DESC LIMIT 1) AS my_rating
  FROM shops s LEFT JOIN checkins c ON c.shop_id=s.id AND ${latestRating}`;
const viewerBindings = (userId: string | null) => [userId, userId, userId];
const serializeShop = (shop: Record<string, unknown>) => ({
  ...shop,
  michelin_years: JSON.parse(String(shop.michelin_years || '{"star":[],"bib_gourmand":[]}')),
});
async function publicMap(env: Env, username: string, viewer: string | null = null) {
  const user = await env.DB.prepare('SELECT username FROM users WHERE username=? COLLATE NOCASE')
    .bind(username)
    .first();
  if (!user) throw new HttpError('NOT_FOUND', 404);
  const { results: shops } = await env.DB.prepare(
    `${shopSelect} WHERE EXISTS (SELECT 1 FROM checkins visited JOIN users u ON visited.user_id=u.id WHERE visited.shop_id=s.id AND u.username=? COLLATE NOCASE) GROUP BY s.id ORDER BY (SELECT MAX(v.visited_at) FROM checkins v JOIN users u ON v.user_id=u.id WHERE v.shop_id=s.id AND u.username=? COLLATE NOCASE) DESC`,
  )
    .bind(...viewerBindings(viewer), username, username)
    .all();
  const total = await env.DB.prepare('SELECT COUNT(*) AS count FROM shops').first<{
    count: number;
  }>();
  return {
    user,
    shops: shops.map(serializeShop),
    visited: shops.length,
    target: total?.count ?? 0,
  };
}
async function cappedBody(request: Request, limit: number) {
  if (Number(request.headers.get('Content-Length')) > limit)
    throw new HttpError('PHOTO_TOO_LARGE', 413);
  const reader = request.body?.getReader();
  if (!reader) throw new HttpError('INVALID_INPUT');
  const chunks: Uint8Array[] = [];
  let length = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > limit) {
      await reader.cancel();
      throw new HttpError('PHOTO_TOO_LARGE', 413);
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}
async function handle(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  if (path.startsWith('/api/auth/')) return createAuth(env).handler(request);
  if (path === '/api/config')
    return json({
      sample: env.DATASET_STAGE !== 'production',
      google: Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET),
    });
  if (path.startsWith('/api/') && !['GET', 'POST', 'DELETE'].includes(request.method))
    throw new HttpError('METHOD_NOT_ALLOWED', 405);
  if (path === '/api/shops' && request.method === 'GET') {
    const session = await createAuth(env).api.getSession({ headers: request.headers });
    const where: string[] = [];
    const values: string[] = [];
    for (const key of ['soup_type', 'area', 'michelin']) {
      const val = url.searchParams.get(key);
      if (val) {
        if (
          (key === 'soup_type' && !soups.includes(val)) ||
          (key === 'michelin' && !['none', 'star', 'bib_gourmand'].includes(val))
        )
          throw new HttpError('INVALID_INPUT');
        where.push(`s.${key}=?`);
        values.push(val);
      }
    }
    const { results } = await env.DB.prepare(
      `${shopSelect} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} GROUP BY s.id ORDER BY checkin_count DESC, average_rating DESC, s.name_ja`,
    )
      .bind(...viewerBindings(session?.user.id ?? null), ...values)
      .all();
    const areas = await env.DB.prepare('SELECT DISTINCT area FROM shops ORDER BY area').all();
    return json({ shops: results.map(serializeShop), areas: areas.results.map((a) => a.area) });
  }
  const shopMatch = path.match(/^\/api\/shops\/([^/]+)$/);
  if (shopMatch && request.method === 'GET') {
    const session = await createAuth(env).api.getSession({ headers: request.headers });
    const shop = await env.DB.prepare(`${shopSelect} WHERE s.id=? GROUP BY s.id`)
      .bind(...viewerBindings(session?.user.id ?? null), decodeURIComponent(shopMatch[1]))
      .first();
    if (!shop) throw new HttpError('NOT_FOUND', 404);
    const resourceRow = await env.DB.prepare('SELECT * FROM shop_resources WHERE shop_id=?')
      .bind(shop.id)
      .first<{ youtube_json: string; [key: string]: unknown }>();
    let resources = null;
    if (resourceRow) {
      const { youtube_json, shop_id: _shopId, ...referenceFields } = resourceRow;
      resources = { ...referenceFields, videos: JSON.parse(youtube_json) };
    }
    const rawOffset = Number(url.searchParams.get('offset') || 0);
    const offset = Number.isSafeInteger(rawOffset) && rawOffset >= 0 ? rawOffset : 0;
    const { results } = await env.DB.prepare(
      `SELECT c.id,c.rating,c.comment,c.photo_url,c.visited_at,c.created_at,u.username FROM checkins c JOIN users u ON u.id=c.user_id WHERE c.shop_id=? AND ${latestRating} ORDER BY c.created_at DESC,c.id DESC LIMIT 30 OFFSET ?`,
    )
      .bind(shop.id, offset)
      .all();
    const distribution = await env.DB.prepare(
      `SELECT c.rating,COUNT(*) AS n FROM checkins c WHERE c.shop_id=? AND ${latestRating} GROUP BY c.rating`,
    )
      .bind(shop.id)
      .all<{ rating: number; n: number }>();
    const rating_distribution: Record<number, number> = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
    for (const row of distribution.results) rating_distribution[row.rating] = row.n;
    const my_review = session
      ? await env.DB.prepare(
          'SELECT id,shop_id,rating,comment,photo_url,visited_at,created_at FROM checkins WHERE shop_id=? AND user_id=? ORDER BY created_at DESC,id DESC LIMIT 1',
        )
          .bind(shop.id, session.user.id)
          .first()
      : null;
    return json({
      shop: serializeShop(shop),
      resources,
      avg: shop.average_rating,
      count: shop.rating_count,
      rating_distribution,
      my_review,
      checkins: results,
      nextOffset: results.length === 30 ? offset + 30 : null,
    });
  }
  if (path === '/api/me/wants' && request.method === 'GET') {
    const session = await createAuth(env).api.getSession({ headers: request.headers });
    if (!session) throw new HttpError('UNAUTHORIZED', 401);
    const { results } = await env.DB.prepare(
      `${shopSelect} JOIN wants wanted ON wanted.shop_id=s.id AND wanted.user_id=? GROUP BY s.id ORDER BY wanted.created_at DESC,s.id`,
    )
      .bind(...viewerBindings(session.user.id), session.user.id)
      .all();
    return json({ shops: results.map(serializeShop) });
  }
  if (path === '/api/wants' && ['POST', 'DELETE'].includes(request.method)) {
    if (request.headers.get('Origin') !== new URL(env.BETTER_AUTH_URL).origin)
      throw new HttpError('FORBIDDEN', 403);
    const session = await createAuth(env).api.getSession({ headers: request.headers });
    if (!session) throw new HttpError('UNAUTHORIZED', 401);
    let data;
    try {
      data = JSON.parse(new TextDecoder().decode(await cappedBody(request, 4096)));
    } catch {
      throw new HttpError('INVALID_INPUT');
    }
    if (!data || typeof data.shop_id !== 'string' || !data.shop_id || data.shop_id.length > 200)
      throw new HttpError('INVALID_INPUT');
    if (!(await env.DB.prepare('SELECT id FROM shops WHERE id=?').bind(data.shop_id).first()))
      throw new HttpError('NOT_FOUND', 404);
    if (request.method === 'POST') {
      await env.DB.prepare(
        'INSERT INTO wants (user_id,shop_id,created_at) VALUES (?,?,?) ON CONFLICT(user_id,shop_id) DO NOTHING',
      )
        .bind(session.user.id, data.shop_id, new Date().toISOString())
        .run();
    } else {
      await env.DB.prepare('DELETE FROM wants WHERE user_id=? AND shop_id=?')
        .bind(session.user.id, data.shop_id)
        .run();
    }
    return json({ shop_id: data.shop_id, want: request.method === 'POST' });
  }
  if (path === '/api/me/checkins' && request.method === 'GET') {
    const session = await createAuth(env).api.getSession({ headers: request.headers });
    if (!session) throw new HttpError('UNAUTHORIZED', 401);
    const { results } = await env.DB.prepare(
      'SELECT c.*,s.name_ja,s.name_en FROM checkins c JOIN shops s ON s.id=c.shop_id WHERE c.user_id=? ORDER BY c.visited_at DESC,c.created_at DESC',
    )
      .bind(session.user.id)
      .all();
    const map = await publicMap(env, session.user.username!, session.user.id);
    return json({ ...map, checkins: results });
  }
  const userMatch = path.match(/^\/api\/users\/([a-zA-Z0-9_]{3,30})\/map$/);
  if (userMatch && request.method === 'GET') {
    const session = await createAuth(env).api.getSession({ headers: request.headers });
    return json(await publicMap(env, userMatch[1], session?.user.id ?? null));
  }
  if (path === '/api/checkins' && request.method === 'POST') {
    if (request.headers.get('Origin') !== new URL(env.BETTER_AUTH_URL).origin)
      throw new HttpError('FORBIDDEN', 403);
    const session = await createAuth(env).api.getSession({ headers: request.headers });
    if (!session) throw new HttpError('UNAUTHORIZED', 401);
    const recent = await env.DB.prepare(
      'SELECT COUNT(*) n FROM checkins WHERE user_id=? AND created_at>=?',
    )
      .bind(session.user.id, new Date(Date.now() - 60_000).toISOString())
      .first<{ n: number }>();
    if ((recent?.n || 0) >= 5) throw new HttpError('RATE_LIMITED', 429);
    const contentType = request.headers.get('Content-Type') || '';
    const bytes = await cappedBody(request, 6 * 1024 * 1024);
    let data: Record<string, unknown>;
    let photo: File | undefined;
    if (contentType.startsWith('multipart/form-data')) {
      const form = await new Response(bytes, {
        headers: { 'Content-Type': contentType },
      }).formData();
      data = Object.fromEntries(form.entries());
      const file = form.get('photo');
      if (file instanceof File && file.size) photo = file;
    } else if (contentType.startsWith('application/json')) {
      try {
        data = JSON.parse(new TextDecoder().decode(bytes));
      } catch {
        throw new HttpError('INVALID_INPUT');
      }
    } else throw new HttpError('INVALID_INPUT');
    if (!data || typeof data !== 'object') throw new HttpError('INVALID_INPUT');
    const { shop_id, comment = '', visited_at } = data;
    const rating = Number(data.rating);
    if (
      typeof shop_id !== 'string' ||
      !Number.isInteger(rating) ||
      rating < 1 ||
      rating > 5 ||
      typeof comment !== 'string' ||
      comment.length > 1000 ||
      typeof visited_at !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(visited_at) ||
      !Number.isFinite(Date.parse(visited_at)) ||
      new Date(visited_at).toISOString().slice(0, 10) !== visited_at ||
      visited_at > new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10) ||
      data.photo_url
    )
      throw new HttpError('INVALID_INPUT');
    if (!(await env.DB.prepare('SELECT id FROM shops WHERE id=?').bind(shop_id).first()))
      throw new HttpError('NOT_FOUND', 404);
    let key: string | null = null;
    if (photo) {
      if (photo.size > 5 * 1024 * 1024) throw new HttpError('PHOTO_TOO_LARGE', 413);
      const image = new Uint8Array(await photo.arrayBuffer());
      const png =
        image[0] === 137 &&
        image[1] === 80 &&
        image[2] === 78 &&
        image[3] === 71 &&
        image[4] === 13 &&
        image[5] === 10 &&
        image[6] === 26 &&
        image[7] === 10;
      const jpg = image[0] === 255 && image[1] === 216 && image[2] === 255;
      const webp =
        new TextDecoder().decode(image.slice(0, 4)) === 'RIFF' &&
        new TextDecoder().decode(image.slice(8, 12)) === 'WEBP';
      const type = png ? 'image/png' : jpg ? 'image/jpeg' : webp ? 'image/webp' : null;
      if (!type || photo.type !== type) throw new HttpError('INVALID_PHOTO');
      key = `${crypto.randomUUID()}.${png ? 'png' : jpg ? 'jpg' : 'webp'}`;
      await env.PHOTOS.put(key, image, { httpMetadata: { contentType: type } });
    }
    const id = crypto.randomUUID();
    // Preserve only this diner's existing photo when editing without a new upload.
    const previous =
      !key && (data.preserve_photo === 'true' || data.preserve_photo === true)
        ? await env.DB.prepare(
            'SELECT photo_url FROM checkins WHERE shop_id=? AND user_id=? ORDER BY created_at DESC,id DESC LIMIT 1',
          )
            .bind(shop_id, session.user.id)
            .first<{ photo_url: string | null }>()
        : null;
    const photo_url = key ? `/photos/${key}` : (previous?.photo_url ?? null);
    try {
      await env.DB.batch([
        env.DB.prepare(
          'INSERT INTO checkins (id,user_id,shop_id,rating,comment,photo_url,visited_at,created_at) VALUES (?,?,?,?,?,?,?,?)',
        ).bind(
          id,
          session.user.id,
          shop_id,
          rating,
          comment,
          photo_url,
          visited_at,
          new Date().toISOString(),
        ),
        env.DB.prepare('DELETE FROM wants WHERE user_id=? AND shop_id=?').bind(
          session.user.id,
          shop_id,
        ),
      ]);
    } catch (err) {
      if (key) await env.PHOTOS.delete(key);
      throw err;
    }
    return json({ id, photo_url }, 201);
  }
  if (path.startsWith('/api/')) throw new HttpError('NOT_FOUND', 404);
  if (path.startsWith('/photos/')) {
    if (
      !/^\/photos\/(?:[0-9a-f-]{36}\.(?:png|jpg|webp)|shops\/[a-z]+\/[A-Za-z0-9_-]+\.jpg)$/.test(
        path,
      )
    )
      throw new HttpError('NOT_FOUND', 404);
    const photo = await env.PHOTOS.get(path.slice(8));
    if (!photo) throw new HttpError('NOT_FOUND', 404);
    const headers = new Headers({
      'Cache-Control': 'public, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    });
    photo.writeHttpMetadata(headers);
    headers.set('ETag', photo.httpEtag);
    return new Response(request.method === 'HEAD' ? null : photo.body, { headers });
  }
  if (path === '/') return Response.redirect(new URL('/ja/', url), 302);
  const shareMatch = path.match(/^\/(?:((?:ja|zh|zh-tw|ko|en))\/)?u\/([a-zA-Z0-9_]{3,30})\/?$/);
  if (shareMatch) {
    const locale = shareMatch[1] || 'ja';
    const username = shareMatch[2];
    const map = await publicMap(env, username);
    const titles: Record<string, string> = {
      ja: 'のラーメン地図',
      zh: '的拉面地图',
      'zh-tw': '的拉麵地圖',
      ko: '의 라멘 지도',
      en: '’s ramen map',
    };
    const descriptions: Record<string, string> = {
      ja: `東京で${map.visited} / ${map.target}軒を訪問。次の一杯を見つけよう。`,
      zh: `已探索东京 ${map.visited} / ${map.target} 家拉面店。寻找下一碗好面。`,
      'zh-tw': `已探索東京 ${map.visited} / ${map.target} 家拉麵店。尋找下一碗好麵。`,
      ko: `도쿄 라멘 ${map.visited} / ${map.target}곳 방문. 다음 한 그릇을 찾아보세요.`,
      en: `${map.visited} / ${map.target} Tokyo ramen shops explored. Find your next bowl.`,
    };
    const escape = (s: string) =>
      s.replace(
        /[&<>"']/g,
        (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
      );
    const title = `${map.user.username}${titles[locale]} · Ramen Atlas`;
    const description = descriptions[locale];
    const canonical = `${new URL(env.BETTER_AUTH_URL).origin}/${locale}/u/${map.user.username}`;
    const html = await env.ASSETS.fetch(new Request(new URL('/', url)));
    return new HTMLRewriter()
      .on('html', {
        element(e) {
          e.setAttribute('lang', locale === 'zh-tw' ? 'zh-Hant' : locale);
        },
      })
      .on('title', {
        element(e) {
          e.setInnerContent(title);
        },
      })
      .on('meta[name="description"]', {
        element(e) {
          e.setAttribute('content', description);
        },
      })
      .on('head', {
        element(e) {
          e.append(
            `<meta property="og:title" content="${escape(title)}"><meta property="og:description" content="${escape(description)}"><meta property="og:type" content="profile"><meta property="og:url" content="${escape(canonical)}"><meta property="og:site_name" content="Ramen Atlas"><meta property="og:image" content="${escape(new URL('/og-card.png', env.BETTER_AUTH_URL).href)}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="Ramen Atlas — Tokyo"><meta name="twitter:card" content="summary_large_image"><link rel="canonical" href="${escape(canonical)}">`,
            { html: true },
          );
        },
      })
      .transform(html);
  }
  if (path.includes('.') && !path.endsWith('/')) return env.ASSETS.fetch(request);
  const first = path.split('/')[1];
  if (!langs.includes(first)) throw new HttpError('NOT_FOUND', 404);
  return env.ASSETS.fetch(new Request(new URL('/', url), request));
}
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      const response = await handle(request, env);
      const secured = new Response(response.body, response);
      secured.headers.set('X-Content-Type-Options', 'nosniff');
      secured.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
      secured.headers.set('X-Frame-Options', 'DENY');
      return secured;
    } catch (err) {
      if (err instanceof HttpError) return json({ error: err.code }, err.status);
      console.error('Request failed', err);
      return json({ error: 'SERVER_ERROR' }, 500);
    }
  },
} satisfies ExportedHandler<Env>;
