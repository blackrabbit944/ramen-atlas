import { community, cleanRemovedMedia, unsafePost } from './ios-community';
import { iosGoogle } from './ios-google';
import { normalizeShopGuide } from '../src/shop-guide';
import { createAuth, type Env } from './auth';
import { emailVerificationEnabled } from './email';
import { submissionEnabled } from './submission-types';
import { submissionRequest, processSubmissions, SubmissionError } from './submissions';
import { cachedShops, invalidateShopCache, SHOP_CACHE_TTL, SHOP_CACHE_KEY } from './shop-cache';
import { stationAccess } from './transit';
import { leaderboardSql } from './leaderboard';
import { languageFromAcceptLanguage } from '../src/language-detection';
import { railLineById, servesLine } from '../src/transit';
import editorialPhotos from '../db/shop-editorial-photos.json' with { type: 'json' };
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
const checkinPhoto = `(SELECT cp.photo_url FROM published_checkins cp WHERE cp.shop_id=s.id AND cp.photo_url IS NOT NULL ORDER BY cp.created_at DESC,cp.id DESC LIMIT 1) AS checkin_photo_url`;
const latestRating = `NOT EXISTS (
  SELECT 1 FROM checkins newer WHERE newer.shop_id=c.shop_id AND newer.user_id=c.user_id
  AND (newer.created_at>c.created_at OR (newer.created_at=c.created_at AND newer.id>c.id))
)`;
// Each diner contributes their latest rating; repeat visits remain in the check-in history.
const shopSelect = `SELECT s.*, ${checkinPhoto},
  ROUND(AVG(c.rating),1) AS average_rating, COUNT(c.id) AS rating_count,
  COUNT(c.id) AS eaten_count,
  (SELECT COUNT(*) FROM wants interested WHERE interested.shop_id=s.id) AS want_count,
  (SELECT COUNT(*) FROM published_checkins total WHERE total.shop_id=s.id) AS checkin_count,
  EXISTS(SELECT 1 FROM wants w WHERE w.shop_id=s.id AND w.user_id=?) AS want,
  EXISTS(SELECT 1 FROM checkins mine WHERE mine.shop_id=s.id AND mine.user_id=?) AS eaten,
  (SELECT mine.rating FROM checkins mine WHERE mine.shop_id=s.id AND mine.user_id=? ORDER BY mine.created_at DESC,mine.id DESC LIMIT 1) AS my_rating
  FROM shops s LEFT JOIN published_checkins c ON c.shop_id=s.id AND ${latestRating}`;
const viewerBindings = (userId: string | null) => [userId, userId, userId];
const serializeShop = (shop: Record<string, unknown>) => {
  const { editorial_photo_json, price_known, ...fields } = shop;
  return {
    ...fields,
    price_band: price_known === 0 ? null : shop.price_band,
    editorial_photo:
      editorialPhotos[String(shop.id) as keyof typeof editorialPhotos] ??
      JSON.parse(String(editorial_photo_json || 'null')),
    access: stationAccess(shop),
    michelin_years: JSON.parse(String(shop.michelin_years || '{"star":[],"bib_gourmand":[]}')),
  };
};
function serializeCheckin(row: Record<string, unknown>) {
  const { photo_urls_json, ...checkin } = row;
  const photos = JSON.parse(String(photo_urls_json || '[]')) as string[];
  return {
    ...checkin,
    photo_urls: photos.length ? photos : row.photo_url ? [String(row.photo_url)] : [],
  };
}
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
export async function cappedBody(request: Request, limit: number) {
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
export async function readImage(photo: File) {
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
  return {
    key: `${crypto.randomUUID()}.${png ? 'png' : jpg ? 'jpg' : 'webp'}`,
    image,
    type,
  };
}
async function handle(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  const submissionResponse = await submissionRequest(request, env, { cappedBody, readImage });
  if (submissionResponse) return submissionResponse;
  if (path === '/api/auth/error') {
    const lang = languageFromAcceptLanguage(request.headers.get('Accept-Language'));
    const destination = new URL(`/${lang}/login`, url.origin);
    destination.searchParams.set('error', url.searchParams.get('error') || 'oauth_error');
    return new Response(null, {
      status: 302,
      headers: { Location: destination.href, 'Cache-Control': 'no-store' },
    });
  }
  if (path.startsWith('/api/ios/google/')) return iosGoogle(request, env);
  if (path.startsWith('/api/ios/')) return community(request, env, path, cappedBody);
  if (path.startsWith('/api/auth/')) return createAuth(env).handler(request);
  if (path === '/api/config')
    return json({
      sample: env.DATASET_STAGE !== 'production',
      iosApple: true,
      iosGoogle: Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET),
      google: Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET),
      emailVerification: emailVerificationEnabled(env),
      submissions: submissionEnabled(env),
    });
  if (path.startsWith('/api/') && !['GET', 'POST', 'DELETE'].includes(request.method))
    throw new HttpError('METHOD_NOT_ALLOWED', 405);
  if (path === '/api/users/popular' && request.method === 'GET') {
    const active = await createAuth(env).api.getSession({ headers: request.headers });
    const leaders = active
      ? env.DB.prepare(
          leaderboardSql.replace(
            'GROUP BY u.id',
            'AND NOT EXISTS(SELECT 1 FROM community_blocks WHERE viewer=? AND author=u.id) GROUP BY u.id',
          ),
        ).bind(active.user.id)
      : env.DB.prepare(leaderboardSql);
    const { results } = await leaders.all<{
      username: string;
      image: string | null;
      visited: number;
    }>();
    return json({
      users: results.map((user, index) => ({ rank: index + 1, ...user })),
    });
  }
  if (path === '/api/shops' && request.method === 'GET') {
    const session = await createAuth(env).api.getSession({ headers: request.headers });
    const filters: [string, string][] = [];
    const line = url.searchParams.get('line') || '';
    if (line && !railLineById.has(line)) throw new HttpError('INVALID_INPUT');
    for (const key of ['soup_type', 'area', 'michelin']) {
      const val = url.searchParams.get(key);
      if (val) {
        if (
          (key === 'soup_type' && !soups.includes(val)) ||
          (key === 'michelin' && !['none', 'star', 'bib_gourmand'].includes(val))
        )
          throw new HttpError('INVALID_INPUT');
        filters.push([key, val]);
      }
    }
    const cached = await cachedShops(env, async () => {
      const { results } = await env.DB.prepare(
        `${shopSelect} GROUP BY s.id ORDER BY checkin_count DESC, average_rating DESC, s.name_ja`,
      )
        .bind(...viewerBindings(null))
        .all();
      return results.map((row) => {
        const { want: _want, eaten: _eaten, my_rating: _rating, ...publicRow } = row;
        return serializeShop(publicRow);
      });
    });
    const states = new Map<string, { want: number; eaten: number; my_rating: number | null }>();
    if (session) {
      const { results } = await env.DB.prepare(
        `SELECT shop_id,1 AS want,0 AS eaten,NULL AS my_rating FROM wants WHERE user_id=?
        UNION ALL SELECT c.shop_id,0 AS want,1 AS eaten,c.rating AS my_rating FROM checkins c WHERE c.user_id=? AND ${latestRating}`,
      )
        .bind(session.user.id, session.user.id)
        .all<{ shop_id: string; want: number; eaten: number; my_rating: number | null }>();
      for (const state of results) {
        const previous = states.get(state.shop_id) || { want: 0, eaten: 0, my_rating: null };
        states.set(state.shop_id, {
          want: previous.want || state.want,
          eaten: previous.eaten || state.eaten,
          my_rating: state.my_rating ?? previous.my_rating,
        });
      }
    }
    const response = json({
      shops: cached.shops
        .filter(
          (shop) =>
            filters.every(([key, value]) => shop[key as keyof typeof shop] === value) &&
            servesLine(shop, line),
        )
        .map((shop) => ({
          ...shop,
          ...(states.get(String((shop as Record<string, unknown>).id)) || {
            want: 0,
            eaten: 0,
            my_rating: null,
          }),
        })),
      areas: [
        ...new Set(cached.shops.map((shop) => (shop as Record<string, unknown>).area)),
      ].sort(),
    });
    response.headers.set('X-Shop-Cache', cached.status);
    response.headers.set('X-Shop-Cache-TTL', String(SHOP_CACHE_TTL));
    return response;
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
      const { youtube_json, guide_json, shop_id: _shopId, ...referenceFields } = resourceRow;
      resources = {
        ...referenceFields,
        videos: JSON.parse(youtube_json),
        guide: normalizeShopGuide(JSON.parse(String(guide_json || '{}'))),
      };
    }
    const rawOffset = Number(url.searchParams.get('offset') || 0);
    const offset = Number.isSafeInteger(rawOffset) && rawOffset >= 0 ? rawOffset : 0;
    const { results } = await env.DB.prepare(
      `SELECT c.id,c.rating,c.comment,c.photo_url,c.photo_urls_json,c.visited_at,c.created_at,u.username FROM published_checkins c JOIN users u ON u.id=c.user_id WHERE c.shop_id=? AND ${latestRating}
      AND NOT EXISTS(SELECT 1 FROM community_blocks WHERE viewer=? AND author=c.user_id)
      AND NOT EXISTS(SELECT 1 FROM community_reports WHERE reporter=? AND checkin=c.id)
      ORDER BY c.created_at DESC,c.id DESC LIMIT 30 OFFSET ?`,
    )
      .bind(shop.id, session?.user.id ?? null, session?.user.id ?? null, offset)
      .all();
    const distribution = await env.DB.prepare(
      `SELECT c.rating,COUNT(*) AS n FROM published_checkins c WHERE c.shop_id=? AND ${latestRating} GROUP BY c.rating`,
    )
      .bind(shop.id)
      .all<{ rating: number; n: number }>();
    const rating_distribution: Record<number, number> = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
    for (const row of distribution.results) rating_distribution[row.rating] = row.n;
    const my_review = session
      ? await env.DB.prepare(
          'SELECT id,shop_id,rating,comment,photo_url,photo_urls_json,visited_at,created_at FROM checkins WHERE shop_id=? AND user_id=? ORDER BY created_at DESC,id DESC LIMIT 1',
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
      my_review: my_review ? serializeCheckin(my_review) : null,
      checkins: results.map(serializeCheckin),
      nextOffset: results.length === 30 ? offset + 30 : null,
    });
  }
  if (path === '/api/me/profile' && request.method === 'POST') {
    if (request.headers.get('Origin') !== new URL(env.BETTER_AUTH_URL).origin)
      throw new HttpError('FORBIDDEN', 403);
    const auth = createAuth(env);
    const session = await auth.api.getSession({ headers: request.headers });
    if (!session) throw new HttpError('UNAUTHORIZED', 401);
    const contentType = request.headers.get('Content-Type') || '';
    if (!contentType.startsWith('multipart/form-data')) throw new HttpError('INVALID_INPUT');
    const bytes = await cappedBody(request, 6 * 1024 * 1024);
    const form = await new Response(bytes, { headers: { 'Content-Type': contentType } }).formData();
    const name = String(form.get('name') || '').trim();
    const username = form.has('username')
      ? String(form.get('username') || '')
          .trim()
          .toLowerCase()
      : undefined;
    if (
      username !== undefined &&
      (form.getAll('username').length !== 1 || !/^[a-z0-9_]{3,30}$/.test(username))
    )
      throw new HttpError('INVALID_USERNAME');
    if (!name || name.length > 60 || form.getAll('avatar').length > 1)
      throw new HttpError('INVALID_INPUT');
    const file = form.get('avatar');
    const upload = file instanceof File && file.size ? await readImage(file) : null;
    const image = upload
      ? `/photos/${upload.key}`
      : form.get('remove_avatar') === 'true'
        ? null
        : undefined;
    try {
      if (upload)
        await env.PHOTOS.put(upload.key, upload.image, {
          httpMetadata: { contentType: upload.type },
        });
      const response = await auth.api.updateUser({
        headers: request.headers,
        body: {
          name,
          ...(username !== undefined ? { username } : {}),
          ...(image !== undefined ? { image } : {}),
        },
        asResponse: true,
      });
      if (!response.ok && upload) await env.PHOTOS.delete(upload.key);
      const old = session.user.image;
      if (
        response.ok &&
        image !== undefined &&
        old &&
        /^\/photos\/[0-9a-f-]{36}\.(jpg|png|webp)$/.test(old)
      ) {
        await env.DB.prepare(
          `INSERT OR IGNORE INTO removed_media SELECT ? WHERE
          NOT EXISTS(SELECT 1 FROM users WHERE image=?) AND
          NOT EXISTS(SELECT 1 FROM checkins c,json_each(c.photo_urls_json) p WHERE p.value=?)`,
        )
          .bind(old.slice(8), old, old)
          .run();
      }
      return response;
    } catch (error) {
      if (upload) await env.PHOTOS.delete(upload.key);
      throw error;
    }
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
    await invalidateShopCache(env);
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
    return json({ ...map, checkins: results.map(serializeCheckin) });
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
    const bytes = await cappedBody(request, 31 * 1024 * 1024);
    let data: Record<string, unknown>;
    let photos: File[] = [];
    if (contentType.startsWith('multipart/form-data')) {
      const form = await new Response(bytes, {
        headers: { 'Content-Type': contentType },
      }).formData();
      data = Object.fromEntries(form.entries());
      photos = form
        .getAll('photo')
        .filter((file): file is File => file instanceof File && file.size > 0);
    } else if (contentType.startsWith('application/json')) {
      try {
        data = JSON.parse(new TextDecoder().decode(bytes));
      } catch {
        throw new HttpError('INVALID_INPUT');
      }
    } else throw new HttpError('INVALID_INPUT');
    if (!data || typeof data !== 'object') throw new HttpError('INVALID_INPUT');
    const { shop_id, comment = '' } = data;
    if (typeof comment === 'string' && unsafePost(comment)) throw new HttpError('UNSAFE_POST');
    const today = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
    let visited_at = data.visited_at ?? today;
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
      data.photo_url ||
      data.photo_urls ||
      data.photo_urls_json
    )
      throw new HttpError('INVALID_INPUT');
    if (!(await env.DB.prepare('SELECT id FROM shops WHERE id=?').bind(shop_id).first()))
      throw new HttpError('NOT_FOUND', 404);
    if (photos.length > 6) throw new HttpError('PHOTO_LIMIT');
    const previous = await env.DB.prepare(
      'SELECT photo_url,photo_urls_json,visited_at FROM checkins WHERE shop_id=? AND user_id=? ORDER BY created_at DESC,id DESC LIMIT 1',
    )
      .bind(shop_id, session.user.id)
      .first();
    const existing = previous ? serializeCheckin(previous).photo_urls : [];
    let retained: string[] = [];
    if (data.retained_photos !== undefined) {
      try {
        const selected =
          typeof data.retained_photos === 'string'
            ? JSON.parse(data.retained_photos)
            : data.retained_photos;
        if (
          !Array.isArray(selected) ||
          selected.some((url) => typeof url !== 'string' || !existing.includes(url)) ||
          new Set(selected).size !== selected.length
        )
          throw new Error();
        retained = selected;
      } catch {
        throw new HttpError('INVALID_INPUT');
      }
    } else if (!photos.length && (data.preserve_photo === 'true' || data.preserve_photo === true)) {
      retained = existing;
    }
    if (
      retained.length &&
      (await env.DB.prepare(
        'SELECT 1 FROM withheld_photos WHERE path IN (SELECT value FROM json_each(?)) LIMIT 1',
      )
        .bind(JSON.stringify(retained))
        .first())
    )
      throw new HttpError('INVALID_PHOTO');
    if (retained.length + photos.length > 6) throw new HttpError('PHOTO_LIMIT');
    if (
      previous &&
      data.visited_at === undefined &&
      (data.retained_photos !== undefined || data.preserve_photo)
    ) {
      visited_at = String(previous.visited_at);
    }
    // Validate the complete selection before writing any objects.
    const uploads: { key: string; image: Uint8Array; type: string }[] = [];
    for (const photo of photos) {
      uploads.push(await readImage(photo));
    }
    const id = crypto.randomUUID();
    const photo_urls = [...retained, ...uploads.map(({ key }) => `/photos/${key}`)];
    const photo_url = photo_urls[0] ?? null;
    try {
      for (const { key, image, type } of uploads)
        await env.PHOTOS.put(key, image, { httpMetadata: { contentType: type } });
      await env.DB.batch([
        env.DB.prepare(
          'INSERT INTO checkins (id,user_id,shop_id,rating,comment,photo_url,photo_urls_json,visited_at,created_at) VALUES (?,?,?,?,?,?,?,?,?)',
        ).bind(
          id,
          session.user.id,
          shop_id,
          rating,
          comment,
          photo_url,
          JSON.stringify(photo_urls),
          visited_at,
          new Date().toISOString(),
        ),
        env.DB.prepare('DELETE FROM wants WHERE user_id=? AND shop_id=?').bind(
          session.user.id,
          shop_id,
        ),
      ]);
    } catch (err) {
      if (uploads.length) await env.PHOTOS.delete(uploads.map(({ key }) => key));
      throw err;
    }
    await invalidateShopCache(env);
    return json({ id, photo_url, photo_urls }, 201);
  }
  if (path.startsWith('/api/')) throw new HttpError('NOT_FOUND', 404);
  if (path.startsWith('/photos/')) {
    if (
      !/^\/photos\/(?:[0-9a-f-]{36}\.(?:png|jpg|webp)|shops\/[a-z]+\/[A-Za-z0-9_-]+\.jpg)$/.test(
        path,
      )
    )
      throw new HttpError('NOT_FOUND', 404);
    const userPhoto = !path.startsWith('/photos/shops/');
    if (
      userPhoto &&
      (await env.DB.prepare('SELECT 1 FROM withheld_photos WHERE path=? LIMIT 1')
        .bind(path)
        .first())
    )
      throw new HttpError('NOT_FOUND', 404);
    const photo = await env.PHOTOS.get(path.slice(8));
    if (!photo) throw new HttpError('NOT_FOUND', 404);
    const headers = new Headers({
      'Cache-Control': userPhoto ? 'private, no-store' : 'public, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    });
    photo.writeHttpMetadata(headers);
    headers.set('ETag', photo.httpEtag);
    return new Response(request.method === 'HEAD' ? null : photo.body, { headers });
  }
  if (path === '/' || /^\/u\/[a-zA-Z0-9_]{3,30}\/?$/.test(path)) {
    const locale = languageFromAcceptLanguage(request.headers.get('Accept-Language'));
    const destination = new URL(url);
    destination.pathname = path === '/' ? `/${locale}/` : `/${locale}${path}`;
    return new Response(null, {
      status: 302,
      headers: {
        Location: destination.href,
        Vary: 'Accept-Language',
        'Cache-Control': 'private, no-store',
      },
    });
  }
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
  if (/^\/ios\/(ja|zh|zh-tw|en|ko)\/(privacy|support)\/?$/.test(path))
    return env.ASSETS.fetch(request);
  if (path.includes('.') && !path.endsWith('/')) return env.ASSETS.fetch(request);
  const first = path.split('/')[1];
  if (!langs.includes(first)) throw new HttpError('NOT_FOUND', 404);
  return env.ASSETS.fetch(new Request(new URL('/', url), request));
}
// Moderation is performed outside this Worker. Invalidate cached ratings after a decision.
async function refreshModeratedShops(env: Env) {
  if (!env.SHOP_CACHE) return;
  const row = await env.DB.prepare(
    'SELECT MAX(updated_at) AS cutoff FROM review_moderation WHERE refresh_cache=1',
  ).first<{ cutoff: number | null }>();
  if (!row?.cutoff) return;
  await env.SHOP_CACHE.delete(SHOP_CACHE_KEY);
  await env.DB.prepare(
    'UPDATE review_moderation SET refresh_cache=0 WHERE refresh_cache=1 AND updated_at<=?',
  )
    .bind(row.cutoff)
    .run();
}
export default {
  async scheduled(_event: ScheduledController, env: Env) {
    await Promise.allSettled([
      env.DB.prepare("DELETE FROM rate_limits WHERE key LIKE 'apple:%' AND last_request<?")
        .bind(Date.now() - 3600000)
        .run(),
      cleanRemovedMedia(env),
      refreshModeratedShops(env),
      env.DB.prepare('DELETE FROM apple_logins WHERE expires_at<=?').bind(Date.now()).run(),
    ]);
    await processSubmissions(env);
  },
  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      const response = await handle(request, env);
      const secured = new Response(response.body, response);
      secured.headers.set('X-Content-Type-Options', 'nosniff');
      secured.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
      secured.headers.set('X-Frame-Options', 'DENY');
      return secured;
    } catch (err) {
      if (err instanceof HttpError || err instanceof SubmissionError)
        return json({ error: err.code }, err.status);
      console.error('Request failed', err);
      return json({ error: 'SERVER_ERROR' }, 500);
    }
  },
} satisfies ExportedHandler<Env>;
