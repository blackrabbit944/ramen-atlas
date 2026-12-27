import { createAuth, type Env } from './auth';
import { sourceTitle } from '../src/shop-guide';
import type { ShopGuide } from '../src/types';
import { Buffer } from 'node:buffer';
import { invalidateShopCache } from './shop-cache';
import { researchSubmission, ResearchFailure, type ResearchResult } from './submission-research';
import {
  boundedLimit,
  normalizeAddress,
  normalizeName,
  referenceUrl,
  submissionEnabled,
  tokyoDay,
  type SubmissionRow,
} from './submission-types';

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
export class SubmissionError extends Error {
  constructor(
    public code: string,
    public status = 400,
  ) {
    super(code);
  }
}
type UploadHelpers = {
  cappedBody: (request: Request, limit: number) => Promise<Uint8Array>;
  readImage: (photo: File) => Promise<{ key: string; image: Uint8Array; type: string }>;
};
function publicSubmission(row: SubmissionRow) {
  const result = JSON.parse(row.result_json);
  return {
    id: row.id,
    description: row.description,
    name_hint: row.name_hint,
    address_hint: row.address_hint,
    source_url: row.source_url,
    status: row.status,
    reason_code: row.reason_code,
    shop_id: row.shop_id,
    created_at: row.created_at,
    updated_at: row.updated_at,
    result,
    photos: (JSON.parse(row.photo_keys) as string[]).map(
      (_, i) => `/api/submissions/${row.id}/photos/${i}`,
    ),
  };
}
export async function submissionRequest(
  request: Request,
  env: Env,
  uploads: UploadHelpers,
): Promise<Response | null> {
  const path = new URL(request.url).pathname;
  if (path !== '/api/submissions' && !/^\/api\/submissions\/[a-f0-9-]+\/photos\/\d+$/.test(path))
    return null;
  if (!['GET', 'POST'].includes(request.method)) return json({ error: 'METHOD_NOT_ALLOWED' }, 405);
  if (
    request.method === 'POST' &&
    request.headers.get('Origin') !== new URL(env.BETTER_AUTH_URL).origin
  )
    throw new SubmissionError('FORBIDDEN', 403);
  const session = await createAuth(env).api.getSession({ headers: request.headers });
  if (!session) throw new SubmissionError('UNAUTHORIZED', 401);
  const photoMatch = path.match(/^\/api\/submissions\/([a-f0-9-]+)\/photos\/(\d+)$/);
  if (photoMatch) {
    if (request.method !== 'GET') return json({ error: 'METHOD_NOT_ALLOWED' }, 405);
    const row = await env.DB.prepare('SELECT * FROM shop_submissions WHERE id=? AND user_id=?')
      .bind(photoMatch[1], session.user.id)
      .first<SubmissionRow>();
    const key = row && JSON.parse(row.photo_keys)[Number(photoMatch[2])];
    if (!key) throw new SubmissionError('NOT_FOUND', 404);
    const object = await env.PHOTOS.get(key);
    if (!object) throw new SubmissionError('NOT_FOUND', 404);
    return new Response(object.body, {
      headers: {
        'Content-Type': object.httpMetadata?.contentType || 'application/octet-stream',
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }
  const userLimit = boundedLimit(env.SUBMISSIONS_USER_LIMIT, 3, 20);
  const startOfDay = Date.parse(`${tokyoDay()}T00:00:00+09:00`);
  if (request.method === 'GET') {
    const { results } = await env.DB.prepare(
      'SELECT * FROM shop_submissions WHERE user_id=? ORDER BY created_at DESC LIMIT 30',
    )
      .bind(session.user.id)
      .all<SubmissionRow>();
    const count = await env.DB.prepare(
      'SELECT COUNT(*) AS n FROM shop_submissions WHERE user_id=? AND created_at>=?',
    )
      .bind(session.user.id, startOfDay)
      .first<{ n: number }>();
    return json({
      enabled: submissionEnabled(env),
      user_limit: userLimit,
      remaining: Math.max(0, userLimit - (count?.n || 0)),
      submissions: results.map(publicSubmission),
    });
  }
  if (!submissionEnabled(env)) throw new SubmissionError('SUBMISSIONS_UNAVAILABLE', 503);
  if (!session.user.emailVerified) throw new SubmissionError('EMAIL_NOT_VERIFIED', 403);
  const type = request.headers.get('Content-Type') || '';
  if (!type.startsWith('multipart/form-data')) throw new SubmissionError('INVALID_INPUT');
  const bytes = await uploads.cappedBody(request, 10 * 1024 * 1024);
  const form = await new Response(new Uint8Array(bytes), {
    headers: { 'Content-Type': type },
  }).formData();
  const field = (key: string, max: number) => {
    if (form.getAll(key).length > 1 || (form.has(key) && typeof form.get(key) !== 'string'))
      throw new SubmissionError('INVALID_INPUT');
    const value = String(form.get(key) || '').trim();
    if (value.length > max || value.includes('\0')) throw new SubmissionError('INVALID_INPUT');
    return value;
  };
  const requestId = field('request_id', 80);
  if (!/^[a-zA-Z0-9-]{8,80}$/.test(requestId)) throw new SubmissionError('INVALID_INPUT');
  const existing = await env.DB.prepare(
    'SELECT * FROM shop_submissions WHERE user_id=? AND request_id=?',
  )
    .bind(session.user.id, requestId)
    .first<SubmissionRow>();
  if (existing) return json(publicSubmission(existing));
  const description = field('description', 2000),
    name = field('name', 150),
    address = field('address', 300),
    rawUrl = field('url', 2048);
  const url = rawUrl ? referenceUrl(rawUrl) : '';
  if (rawUrl && !url) throw new SubmissionError('INVALID_URL');
  const lang = field('language', 10) || 'ja';
  if (!['ja', 'zh', 'zh-tw', 'ko', 'en'].includes(lang)) throw new SubmissionError('INVALID_INPUT');
  const files = form.getAll('photo').filter((f): f is File => f instanceof File && f.size > 0);
  if (form.getAll('photo').length > 3 || files.some((f) => f.size > 3 * 1024 * 1024))
    throw new SubmissionError('PHOTO_TOO_LARGE', 413);
  if (!description && !name && !address && !url && !files.length)
    throw new SubmissionError('EMPTY_SUBMISSION');
  const count = await env.DB.prepare(
    'SELECT COUNT(*) AS n FROM shop_submissions WHERE user_id=? AND created_at>=?',
  )
    .bind(session.user.id, startOfDay)
    .first<{ n: number }>();
  if ((count?.n || 0) >= userLimit) throw new SubmissionError('SUBMISSION_LIMIT', 429);
  const id = crypto.randomUUID(),
    now = Date.now();
  const keys: string[] = [];
  try {
    for (const file of files) {
      const upload = await uploads.readImage(file);
      const key = `submissions/${id}/${upload.key}`;
      keys.push(key);
      await env.PHOTOS.put(key, upload.image, { httpMetadata: { contentType: upload.type } });
    }
    // The limit is checked again inside the insert to cover concurrent requests.
    const inserted = await env.DB.prepare(
      `INSERT OR IGNORE INTO shop_submissions
      (id,user_id,request_id,description,name_hint,address_hint,source_url,photo_keys,language,created_at,updated_at)
      SELECT ?,?,?,?,?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM shop_submissions WHERE user_id=? AND created_at>=?) < ?`,
    )
      .bind(
        id,
        session.user.id,
        requestId,
        description,
        name,
        address,
        url,
        JSON.stringify(keys),
        lang,
        now,
        now,
        session.user.id,
        startOfDay,
        userLimit,
      )
      .run();
    if (!inserted.meta.changes) {
      await Promise.all(keys.map((key) => env.PHOTOS.delete(key)));
      const retry = await env.DB.prepare(
        'SELECT * FROM shop_submissions WHERE user_id=? AND request_id=?',
      )
        .bind(session.user.id, requestId)
        .first<SubmissionRow>();
      if (retry) return json(publicSubmission(retry));
      throw new SubmissionError('SUBMISSION_LIMIT', 429);
    }
  } catch (error) {
    await Promise.all(keys.map((key) => env.PHOTOS.delete(key)));
    throw error;
  }
  const row = await env.DB.prepare('SELECT * FROM shop_submissions WHERE id=?')
    .bind(id)
    .first<SubmissionRow>();
  return json(publicSubmission(row!), 201);
}

type ExistingShop = {
  id: string;
  name_ja: string;
  name_zh: string;
  name_zh_tw: string;
  name_ko: string;
  name_en: string;
  area: string;
  lat: number;
  lng: number;
  guide_json: string | null;
};
export function findDuplicate(result: ResearchResult, shops: ExistingShop[]): string | null {
  if (!result.candidate || !result.location) return null;
  const name = normalizeName(result.candidate.name_ja),
    address = normalizeAddress(result.candidate.address);
  for (const shop of shops) {
    let knownAddress = '';
    try {
      knownAddress = normalizeAddress(JSON.parse(shop.guide_json || '{}').address || '');
    } catch {
      /* Missing legacy guide. */
    }
    const names = [shop.name_ja, shop.name_zh, shop.name_zh_tw, shop.name_ko, shop.name_en].map(
      normalizeName,
    );
    const similar = names.some(
      (n) =>
        n === name ||
        (Math.min(n.length, name.length) >= 2 && (n.includes(name) || name.includes(n))),
    );
    const sameAddress =
      knownAddress.length >= 8 &&
      (knownAddress.startsWith(address) || address.startsWith(knownAddress));
    const near =
      Math.hypot(
        (shop.lat - result.location.lat) * 111000,
        (shop.lng - result.location.lng) * 91000,
      ) < 200;
    if (
      similar &&
      (sameAddress || (names.includes(name) && shop.area === result.candidate.area && near))
    )
      return shop.id;
  }
  return null;
}
function publicResult(result: ResearchResult) {
  const candidate = result.candidate;
  const evidence = candidate?.evidence || [];
  return {
    ...(candidate ? { name: candidate.name_ja, address: candidate.address } : {}),
    sources: evidence
      .map((e) => result.sources[e.source_index])
      .filter(Boolean)
      .map((s) => ({ url: s.url, title: s.title })),
    ...(result.location ? { location: result.location } : {}),
  };
}
async function finish(
  env: Env,
  row: SubmissionRow,
  status: string,
  reason: string,
  result: ResearchResult,
  shopId: string | null = null,
) {
  await env.DB.prepare(
    `UPDATE shop_submissions SET status=?,reason_code=?,result_json=?,shop_id=?,updated_at=?,lease_token=NULL,lease_until=NULL
    WHERE id=? AND status='researching' AND lease_token=?`,
  )
    .bind(
      status,
      reason,
      JSON.stringify(publicResult(result)),
      shopId,
      Date.now(),
      row.id,
      row.lease_token,
    )
    .run();
}
async function publish(env: Env, row: SubmissionRow, result: ResearchResult) {
  const candidate = result.candidate!,
    location = result.location!;
  const identity = normalizeName(candidate.name_ja) + '|' + normalizeAddress(candidate.address);
  const identityMatch = await env.DB.prepare(
    'SELECT shop_id FROM shop_identities WHERE identity_key=?',
  )
    .bind(identity)
    .first<{ shop_id: string }>();
  const { results: existing } = await env.DB.prepare(
    'SELECT s.*,r.guide_json FROM shops s LEFT JOIN shop_resources r ON r.shop_id=s.id',
  ).all<ExistingShop>();
  const duplicate = identityMatch?.shop_id || findDuplicate(result, existing);
  if (duplicate) return finish(env, row, 'duplicate', 'already_listed', result, duplicate);
  const shopId = `community-${row.id}`;
  const selected = candidate.evidence.map((e) => result.sources[e.source_index]);
  const photoSource =
    candidate.image_source_index === null ? null : result.sources[candidate.image_source_index];
  const image =
    photoSource?.image && selected.includes(photoSource)
      ? {
          url: photoSource.image,
          source_url: photoSource.url,
          publisher: new URL(photoSource.url).hostname,
          width: 1200,
          height: 900,
          subject: 'shop',
        }
      : null;
  const official =
    candidate.official_source_index === null
      ? ''
      : selected.find((s) => s === result.sources[candidate.official_source_index!])?.url || '';
  const guide: ShopGuide = {
    address: candidate.address,
    checked_at: tokyoDay(),
    location_precision: location.precision,
    location_source: location.source_url,
    links: selected.map((s) => ({
      url: s.url,
      title: sourceTitle(s.title),
      language: '',
      publisher: new URL(s.url).hostname,
      kind: s.url === official ? 'official' : 'guide',
      description: {
        ja: '店名・所在地の確認資料',
        zh: '店名与地址核对来源',
        'zh-tw': '店名與地址核對來源',
        ko: '가게 이름과 주소 확인 자료',
        en: 'Source for the shop name and address',
      },
    })),
  };
  const languages = ['ja', 'zh', 'zh_tw', 'ko', 'en'];
  const now = Date.now();
  // A guarded batch prevents a stale worker from publishing after its lease was replaced.
  try {
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO shops (id,name_ja,name_zh,name_zh_tw,name_ko,name_en,lat,lng,area,station,soup_type,price_band,price_known,michelin,intro_ja,intro_zh,intro_zh_tw,intro_ko,intro_en,editorial_photo_json)
        SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,'none',?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM shop_submissions WHERE id=? AND status='researching' AND lease_token=?)`,
      ).bind(
        shopId,
        ...languages.map(() => candidate.name_ja),
        location.lat,
        location.lng,
        candidate.area,
        candidate.station.slice(0, 80),
        candidate.soup_type,
        candidate.price_band || 2,
        candidate.price_band ? 1 : 0,
        ...languages.map((l) => candidate.intro[l]),
        JSON.stringify(image),
        row.id,
        row.lease_token,
      ),
      env.DB.prepare(
        `INSERT INTO shop_resources (shop_id,long_ja,long_zh,long_zh_tw,long_ko,long_en,official_url,guide_json)
        SELECT ?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM shops WHERE id=?)`,
      ).bind(
        shopId,
        ...languages.map((l) => candidate.intro[l]),
        official,
        JSON.stringify(guide),
        shopId,
      ),
      env.DB.prepare(
        'INSERT INTO shop_identities(identity_key,shop_id) SELECT ?,? WHERE EXISTS(SELECT 1 FROM shops WHERE id=?)',
      ).bind(identity, shopId, shopId),
      env.DB.prepare(
        `UPDATE shop_submissions SET status='accepted',reason_code='verified',shop_id=?,result_json=?,updated_at=?,lease_token=NULL,lease_until=NULL
        WHERE id=? AND status='researching' AND lease_token=? AND EXISTS(SELECT 1 FROM shops WHERE id=?)`,
      ).bind(shopId, JSON.stringify(publicResult(result)), now, row.id, row.lease_token, shopId),
    ]);
    await invalidateShopCache(env);
  } catch (error) {
    // Another submission for the same shop may have won the unique identity race.
    const match = await env.DB.prepare('SELECT shop_id FROM shop_identities WHERE identity_key=?')
      .bind(identity)
      .first<{ shop_id: string }>();
    if (match) return finish(env, row, 'duplicate', 'already_listed', result, match.shop_id);
    throw error;
  }
}
export async function processSubmissions(
  env: Env,
  research: typeof researchSubmission = researchSubmission,
) {
  if (!submissionEnabled(env)) return;
  const now = Date.now();
  await env.DB.prepare(
    `UPDATE shop_submissions SET status=CASE WHEN attempts>=3 THEN 'failed' ELSE 'queued' END,reason_code='interrupted',lease_token=NULL,lease_until=NULL,updated_at=?
    WHERE status='researching' AND lease_until<?`,
  )
    .bind(now, now)
    .run();
  // Each scheduled invocation handles at most two items. Leases and the atomic
  // daily counter remain correct when invocations overlap or a Worker restarts.
  for (let i = 0; i < 2; i++) {
    const token = crypto.randomUUID(),
      started = Date.now();
    const row = await env.DB.prepare(
      `UPDATE shop_submissions SET status='researching',lease_token=?,lease_until=?,updated_at=?
      WHERE id=(SELECT id FROM shop_submissions WHERE status='queued' AND next_attempt_at<=? ORDER BY created_at LIMIT 1) AND status='queued' RETURNING *`,
    )
      .bind(token, started + 10 * 60_000, started, started)
      .first<SubmissionRow>();
    if (!row) return;
    const limit = boundedLimit(env.SUBMISSIONS_DAILY_LIMIT, 20, 1000);
    const reserved =
      limit > 0
        ? await env.DB.prepare(
            `INSERT INTO submission_daily_usage(day,used) VALUES (?,1)
      ON CONFLICT(day) DO UPDATE SET used=used+1 WHERE used<? RETURNING used`,
          )
            .bind(tokyoDay(), limit)
            .first()
        : null;
    if (!reserved) {
      const tomorrow = Date.parse(`${tokyoDay()}T00:00:00+09:00`) + 24 * 3600_000;
      await env.DB.prepare(
        `UPDATE shop_submissions SET status='queued',reason_code='daily_capacity',next_attempt_at=?,lease_token=NULL,lease_until=NULL WHERE id=? AND lease_token=?`,
      )
        .bind(tomorrow, row.id, token)
        .run();
      return;
    }
    row.attempts++;
    await env.DB.prepare('UPDATE shop_submissions SET attempts=? WHERE id=? AND lease_token=?')
      .bind(row.attempts, row.id, token)
      .run();
    try {
      const images = [];
      for (const key of JSON.parse(row.photo_keys) as string[]) {
        const object = await env.PHOTOS.get(key);
        if (!object || object.size > 3 * 1024 * 1024)
          throw new ResearchFailure('image_unavailable');
        images.push({
          type: 'image' as const,
          data: Buffer.from(await object.arrayBuffer()).toString('base64'),
          mime_type: object.httpMetadata?.contentType || 'image/webp',
        });
      }
      const result = await research(env, row, images);
      if (result.status === 'accepted' && result.candidate && result.location)
        await publish(env, row, result);
      else await finish(env, row, result.status, result.reason, result);
    } catch (error) {
      const retryable = error instanceof ResearchFailure ? error.retryable : true;
      const retry = retryable && row.attempts < 3;
      await env.DB.prepare(
        `UPDATE shop_submissions SET status=?,reason_code='service_unavailable',next_attempt_at=?,updated_at=?,lease_token=NULL,lease_until=NULL WHERE id=? AND status='researching' AND lease_token=?`,
      )
        .bind(retry ? 'queued' : 'failed', Date.now() + 10 * 60_000, Date.now(), row.id, token)
        .run();
      // Do not log provider payloads, submitted images, credentials or model output.
      console.warn(
        'Shop submission processing failed',
        error instanceof ResearchFailure ? error.code : 'processing_error',
      );
    }
  }
}
