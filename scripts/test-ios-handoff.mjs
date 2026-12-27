// Run only against the local Wrangler emulator with placeholder Google credentials.
// A local email session stands in for the session created by Google's callback.
import assert from 'node:assert/strict';
import { randomBytes, createHash } from 'node:crypto';
const origin = 'http://127.0.0.1:8787';
const random = () => randomBytes(32).toString('hex');
const state = random(),
  verifier = random();
const challenge = createHash('sha256').update(verifier).digest('hex');
const headers = { Origin: origin, 'Content-Type': 'application/json' };
const post = (path, body) =>
  fetch(origin + path, { method: 'POST', headers, body: JSON.stringify(body), redirect: 'manual' });
const start = await fetch(
  origin + '/api/ios/google/start?state=' + state + '&challenge=' + challenge,
  { redirect: 'manual' },
);
assert.equal(start.status, 302);
assert.equal(new URL(start.headers.get('location')).origin, 'https://accounts.google.com');
const flow = start.headers
  .getSetCookie()
  .find((c) => c.startsWith('ramen-ios='))
  .split(';')[0];
const nonce = flow.split('=')[1].split('.')[0];
const username = 'ios_' + random().slice(0, 14);
const session = await post('/api/auth/sign-up/email', {
  username,
  email: username + '@example.com',
  password: random(),
  name: username,
});
assert.equal(session.status, 200);
const cookies = (r) =>
  r.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ');
const finish = async (id) =>
  fetch(origin + '/api/ios/google/finish?nonce=' + id, {
    headers: { Cookie: flow + '; ' + cookies(session) },
    redirect: 'manual',
  });
assert.equal((await finish(random())).status, 400);
const result = await finish(nonce);
assert.equal(result.status, 302);
const callback = new URL(result.headers.get('location'));
assert.equal(callback.protocol, 'com.xiaofushi.ramenatlas:');
assert.equal(callback.searchParams.get('state'), state);
const code = callback.searchParams.get('code');
assert.ok(code && code.length === 64);
const exchange = (verifier) => post('/api/ios/google/exchange', { code, verifier });
assert.equal((await exchange(random())).status, 400);
const ok = await exchange(verifier);
assert.equal(ok.status, 200);
assert.deepEqual(await ok.json(), { ok: true });
assert.equal((await exchange(verifier)).status, 400);
const fresh = await fetch(origin + '/api/auth/get-session', { headers: { Cookie: cookies(ok) } });
assert.equal((await fresh.json()).user.username, username);
console.log('Local Google redirect, callback, verifier, single use and app session OK');
