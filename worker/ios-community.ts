import { betterAuth } from 'better-auth';
import { authOptions, createAuth, type Env } from './auth';
import { invalidateShopCache } from './shop-cache';

const reply = (data: object, status = 200) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
const fail = (error: string, status = 400) => reply({ error }, status);
const bundle = 'com.xiuyuan.ramen';

export function unsafePost(text: string) {
  return /(?:https?:\/\/|www\.|(?:kill|rape) (?:you|yourself)|死ね|殺すぞ|去死|去死吧|죽어라|援交|约炮|加微信|무료성인|児童ポルノ)/iu.test(
    text.normalize('NFKC').replace(/[\u200B-\u200D\uFEFF]/gu, ''),
  );
}

// Use Apple's native ID token flow only. Keep this provider off the public OAuth router.
// Better Auth validates the signed identity token, issuer, audience, age and nonce.
async function apple(env: Env, req: Request, body: Record<string, unknown>) {
  const { token, nonce } = body;
  if (
    typeof token !== 'string' ||
    typeof nonce !== 'string' ||
    !/^[0-9a-f]{64}$/.test(nonce) ||
    token.length > 8192
  )
    return fail('INVALID_LOGIN');
  const result = await env.DB.prepare('DELETE FROM apple_logins WHERE nonce=? AND expires_at>?')
    .bind(nonce, Date.now())
    .run();
  if (!result.meta.changes) return fail('INVALID_LOGIN', 401);
  const auth = betterAuth({
    ...authOptions(env),
    socialProviders: {
      apple: {
        clientId: bundle,
        appBundleIdentifier: bundle,
        mapProfileToUser: () => ({ name: 'Ramen' }),
      },
    },
  });
  const response = await auth.api.signInSocial({
    body: { provider: 'apple', idToken: { token, nonce } },
    headers: req.headers,
    asResponse: true,
  });
  if (!response.ok) return fail('INVALID_LOGIN', 401);
  const res = reply({ ok: true });
  for (const cookie of response.headers.getSetCookie()) res.headers.append('Set-Cookie', cookie);
  return res;
}

export async function cleanRemovedMedia(env: Env) {
  const { results } = await env.DB.prepare('SELECT object_key FROM removed_media LIMIT 100').all<{
    object_key: string;
  }>();
  if (!results.length) return;
  const keys = results.map((r) => r.object_key);
  if (
    !keys.every((k) => /^(?:submissions\/[0-9a-f-]{36}\/)?[0-9a-f-]{36}\.(jpg|png|webp)$/.test(k))
  )
    throw Error('Invalid media key');
  await env.PHOTOS.delete(keys);
  await env.DB.prepare(
    'DELETE FROM removed_media WHERE object_key IN (SELECT value FROM json_each(?))',
  )
    .bind(JSON.stringify(keys))
    .run();
}

async function removeUser(env: Env, uid: string) {
  const sql = (query: string) => env.DB.prepare(query).bind(uid);
  // Queue only media owned by this account, in the same transaction as the deletion.
  await env.DB.batch([
    sql(`INSERT OR IGNORE INTO removed_media SELECT substr(p.value,9) FROM checkins c,json_each(c.photo_urls_json) p
 WHERE c.user_id=? AND p.value GLOB '/photos/*' AND instr(substr(p.value,9),'/')=0`),
    sql(`INSERT OR IGNORE INTO removed_media SELECT p.value FROM shop_submissions s,json_each(s.photo_keys) p
 WHERE s.user_id=? AND p.value LIKE 'submissions/'||s.id||'/%'`),
    sql(`INSERT OR IGNORE INTO removed_media SELECT substr(u.image,9) FROM users u WHERE u.id=? AND u.image GLOB '/photos/*'
 AND length(u.image) IN (48,49) AND instr(substr(u.image,9),'/')=0
 AND NOT EXISTS(SELECT 1 FROM users o WHERE o.id<>u.id AND o.image=u.image)
 AND NOT EXISTS(SELECT 1 FROM checkins c,json_each(c.photo_urls_json) p WHERE p.value=u.image)`),
    sql('DELETE FROM verifications WHERE value=?'),
    sql('DELETE FROM users WHERE id=?'),
  ]);
  await Promise.allSettled([invalidateShopCache(env), cleanRemovedMedia(env)]);
  return reply({ deleted: true });
}

export async function community(
  req: Request,
  env: Env,
  path: string,
  read: (req: Request, max: number) => Promise<Uint8Array | ArrayBuffer>,
) {
  if (
    req.method !== 'POST' ||
    req.headers.get('Origin') !== new URL(env.BETTER_AUTH_URL).origin ||
    !req.headers.get('Content-Type')?.startsWith('application/json')
  )
    return fail('FORBIDDEN', 403);
  const body = await new Response((await read(req, 12288)) as ArrayBuffer)
    .json<Record<string, unknown>>()
    .catch(() => null);
  if (!body || typeof body !== 'object') return fail('INVALID_INPUT');
  if (path === '/api/ios/apple/nonce') {
    const ip = req.headers.get('cf-connecting-ip');
    if (ip) {
      const key = 'apple:' + ip;
      const now = Date.now();
      const rate = await env.DB.prepare(
        `INSERT INTO rate_limits (id,key,count,last_request) VALUES(?,?,1,?)
        ON CONFLICT(key) DO UPDATE SET count=CASE WHEN last_request<? THEN 1 ELSE count+1 END,
        last_request=CASE WHEN last_request<? THEN ? ELSE last_request END RETURNING count`,
      )
        .bind(crypto.randomUUID(), key, now, now - 60000, now - 60000, now)
        .first<number>('count');
      if ((rate ?? 0) > 30) return fail('RATE_LIMITED', 429);
    }
    const nonce = crypto.randomUUID().replaceAll('-', '') + crypto.randomUUID().replaceAll('-', '');
    await env.DB.prepare('INSERT INTO apple_logins VALUES(?,?)')
      .bind(nonce, Date.now() + 300000)
      .run();
    return reply({ nonce });
  }
  if (path === '/api/ios/apple/login') return apple(env, req, body);
  const session = await createAuth(env).api.getSession({ headers: req.headers });
  if (!session) return fail('UNAUTHORIZED', 401);
  const uid = session.user.id;
  if (path === '/api/ios/delete-account') {
    if (body.confirm !== uid) return fail('INVALID_INPUT');
    if (Date.now() - session.session.createdAt.getTime() > 15 * 60000)
      return fail('REAUTHENTICATE', 403);
    return removeUser(env, uid);
  }
  if (path !== '/api/ios/moderate' || typeof body.checkin !== 'string')
    return fail('INVALID_INPUT');
  const author = await env.DB.prepare('SELECT user_id FROM checkins WHERE id=?')
    .bind(body.checkin)
    .first<string>('user_id');
  if (!author || uid === author) return fail('INVALID_INPUT');
  if (body.action === 'block') {
    await env.DB.prepare('INSERT OR IGNORE INTO community_blocks VALUES(?,?)')
      .bind(uid, author)
      .run();
  } else if (body.action === 'report') {
    const now = Date.now();
    await env.DB.batch([
      env.DB.prepare('INSERT OR IGNORE INTO community_reports VALUES(?,?,?)').bind(
        uid,
        body.checkin,
        now,
      ),
      env.DB.prepare(
        'INSERT OR IGNORE INTO review_moderation(checkin,updated_at) VALUES(?,?)',
      ).bind(body.checkin, now),
    ]);
  } else return fail('INVALID_INPUT');
  return reply({ ok: true });
}
