import { betterAuth } from 'better-auth';
import { oneTimeToken } from 'better-auth/plugins/one-time-token';
import { authOptions, createAuth, type Env } from './auth';

const valid = (value: string | null): value is string => !!value && /^[a-f0-9]{64}$/.test(value);
const hex = (bytes: Uint8Array) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
const random = () => hex(crypto.getRandomValues(new Uint8Array(32)));
const reject = () =>
  Response.json(
    { error: 'INVALID_IOS_LOGIN' },
    { status: 400, headers: { 'Cache-Control': 'no-store' } },
  );

// This instance is only used via server APIs. Never expose its token endpoints to the router.
function handoff(env: Env, challenge: string) {
  const options = authOptions(env);
  return betterAuth({
    ...options,
    plugins: [
      ...options.plugins,
      oneTimeToken({
        expiresIn: 1,
        storeToken: 'hashed',
        disableClientRequest: true,
        generateToken: async () => random() + challenge,
      }),
    ],
  });
}

export async function iosGoogle(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const origin = new URL(env.BETTER_AUTH_URL).origin;
  if (url.origin !== origin || !env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) return reject();
  const headers = new Headers({ 'Cache-Control': 'no-store' });
  const secure = url.protocol === 'https:';
  const key = secure ? '__Host-ramen-ios' : 'ramen-ios';
  const cookie = '; Path=/; HttpOnly; SameSite=Lax' + (secure ? '; Secure' : '');
  const state = url.searchParams.get('state');
  if (url.pathname === '/api/ios/google/start' && request.method === 'GET') {
    const challenge = url.searchParams.get('challenge');
    if (!valid(challenge) || !valid(state)) return reject();
    const nonce = random();
    const finish = origin + '/api/ios/google/finish?nonce=' + nonce;
    const result = await createAuth(env).api.signInSocial({
      body: {
        provider: 'google',
        callbackURL: finish,
        errorCallbackURL: finish,
        disableRedirect: true,
      },
      headers: request.headers,
      asResponse: true,
    });
    if (!result.ok) return reject();
    const destination = ((await result.json()) as { url: string }).url;
    if (new URL(destination).origin !== 'https://accounts.google.com') return reject();
    for (const value of result.headers.getSetCookie()) headers.append('Set-Cookie', value);
    headers.append(
      'Set-Cookie',
      key + '=' + nonce + '.' + state + '.' + challenge + '; Max-Age=600' + cookie,
    );
    headers.set('Location', destination);
    return new Response(null, { status: 302, headers });
  }

  if (url.pathname === '/api/ios/google/finish' && request.method === 'GET') {
    const value = request.headers
      .get('cookie')
      ?.split(/;\s*/)
      .find((v) => v.startsWith(key + '='))
      ?.slice(key.length + 1);
    const [nonce, expectedState, challenge] = (value || '').split('.');
    if (
      !valid(nonce) ||
      nonce !== url.searchParams.get('nonce') ||
      !valid(expectedState) ||
      !valid(challenge)
    )
      return reject();
    const callback = new URL('com.xiaofushi.ramenatlas://oauth/google');
    callback.searchParams.set('state', expectedState);
    try {
      if (url.searchParams.has('error')) throw new Error();
      const { token } = await handoff(env, challenge).api.generateOneTimeToken({
        headers: request.headers,
      });
      // Only the single-use random code travels through the system browser.
      callback.searchParams.set('code', token.slice(0, 64));
    } catch {
      callback.searchParams.set(
        'error',
        url.searchParams.get('error') === 'account_not_linked'
          ? 'account_not_linked'
          : 'login_failed',
      );
    }
    headers.append('Set-Cookie', key + '=; Max-Age=0' + cookie);
    headers.set('Location', callback.href);
    return new Response(null, { status: 302, headers });
  }

  if (url.pathname === '/api/ios/google/exchange' && request.method === 'POST') {
    if (
      request.headers.get('Origin') !== origin ||
      !request.headers.get('Content-Type')?.startsWith('application/json') ||
      Number(request.headers.get('Content-Length') ?? Infinity) > 1024
    )
      return reject();
    try {
      const { code, verifier } = await request.json<{ code: string; verifier: string }>();
      if (!valid(code) || !valid(verifier)) return reject();
      const challenge = hex(
        new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))),
      );
      const result = await handoff(env, challenge).api.verifyOneTimeToken({
        body: { token: code + challenge },
        headers: request.headers,
        asResponse: true,
      });
      if (!result.ok || !result.headers.has('set-cookie')) return reject();
      for (const value of result.headers.getSetCookie()) headers.append('Set-Cookie', value);
      return Response.json({ ok: true }, { headers });
    } catch {
      return reject();
    }
  }
  return reject();
}
