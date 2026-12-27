import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
const base = 'http://127.0.0.1:8787';
async function request(path, body, cookie = '', expected = 200) {
  const form = body instanceof FormData;
  const r = await fetch(base + path, {
    method: body ? 'POST' : 'GET',
    headers: {
      Origin: base,
      Cookie: cookie,
      ...(form ? {} : { 'Content-Type': 'application/json' }),
    },
    body: form ? body : JSON.stringify(body),
    redirect: 'error',
  });
  assert.equal(r.status, expected, path + ' ' + r.status);
  return r;
}
for (const lang of ['ja', 'en', 'zh', 'zh-tw', 'ko'])
  for (const page of ['support', 'privacy'])
    assert.match(await (await request('/ios/' + lang + '/' + page + '/')).text(), /mailto:/);
const path = '/api/ios/';
const { nonce } = await (await request(path + 'apple/nonce', {})).json();
for (let i = 0; i < 2; i++)
  await request(path + 'apple/login', { nonce, token: 'invalid' }, '', 401);
await request(path + 'delete-account', {}, '', 401);
const create = async () => {
  const username = 'safe' + randomUUID().slice(0, 8);
  const r = await request('/api/auth/sign-up/email', {
    username,
    name: username,
    email: username + '@example.com',
    password: randomUUID(),
  });
  const { user } = await r.json();
  return {
    ...user,
    cookie: r.headers
      .getSetCookie()
      .map((s) => s.split(';')[0])
      .join('; '),
  };
};
const a = await create(),
  b = await create();
const shop = (await (await request('/api/shops')).json()).shops[0].id;
const detail = async (user) =>
  (await (await request('/api/shops/' + shop, undefined, user.cookie)).json()).checkins.filter(
    (c) => c.username === a.username,
  );
const checkin = async () => {
  const data = new FormData();
  data.set('rating', '5');
  data.set('comment', 'local test');
  data.set('shop_id', shop);
  data.set(
    'photo',
    new Blob(
      [
        Buffer.from(
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAQCE/YQAAAABJRU5ErkJggg==',
          'base64',
        ),
      ],
      { type: 'image/png' },
    ),
    'sample.png',
  );
  return (await request('/api/checkins', data, a.cookie, 201)).json();
};
await request(
  '/api/checkins',
  { shop_id: shop, rating: 3, comment: 'www.example.com' },
  a.cookie,
  400,
);
const first = await checkin();
assert.equal((await detail(b)).length, 1);
await request(path + 'moderate', { action: 'report', checkin: first.id }, b.cookie);
assert.equal((await detail(b)).length, 0);
const second = await checkin();
assert.equal((await detail(b)).length, 1);
await request(path + 'moderate', { action: 'block', checkin: second.id }, b.cookie);
assert.equal((await detail(b)).length, 0);
assert.equal((await detail(a)).length, 1);
await request(path + 'delete-account', { confirm: a.id }, b.cookie, 400);
await request(first.photo_url);
for (const u of [a, b]) {
  await request(path + 'delete-account', { confirm: u.id }, u.cookie);
  assert.equal(await (await request('/api/auth/get-session', undefined, u.cookie)).json(), null);
}
for (const photo of [first, second]) await request(photo.photo_url, undefined, '', 404);
assert.equal((await detail(b)).length, 0);
console.log(
  'PASS: ten pages, token rejection, filtering, report, block, owner-only deletion, sessions, media',
);
