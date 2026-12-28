import { test, expect } from './helpers/test';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { readFileSync, readdirSync } from 'node:fs';
import { createAuth, type Env } from '../worker/auth';
import worker, { cappedBody, readImage } from '../worker/index';
import { processSubmissions, submissionRequest, SubmissionError } from '../worker/submissions';
import { researchSubmission, type ResearchResult } from '../worker/submission-research';
import {
  normalizeAddress,
  verifiedEvidence,
  type Candidate,
  type SubmissionRow,
} from '../worker/submission-types';
import {
  cachedShops,
  invalidateShopCache,
  SHOP_CACHE_KEY,
  SHOP_CACHE_TTL,
} from '../worker/shop-cache';

const origin = 'http://127.0.0.1:8787';
const png = readFileSync(new URL('./fixtures/bowl.png', import.meta.url));
let mf: Miniflare, env: Env;
const sources = [
  {
    url: 'https://tabelog.com/tokyo/test',
    title: '中華そば 検証',
    text: '中華そば 検証 の所在地：東京都豊島区南大塚2-34-4。ラーメンを提供。',
    image: 'https://images.example.com/ramen.jpg',
  },
  {
    url: 'https://guide.example.org/shop',
    title: '中華そば 検証',
    text: '中華そば 検証。住所：東京都豊島区南大塚2-34-4。',
  },
];
const candidate: Candidate = {
  verdict: 'confirmed',
  name_ja: '中華そば 検証',
  address: '東京都豊島区南大塚2-34-4',
  area: '豊島区',
  station: '',
  soup_type: 'other',
  price_band: null,
  intro: {
    ja: '南大塚のラーメン店。',
    zh: '位于南大塚的拉面店。',
    zh_tw: '位於南大塚的拉麵店。',
    ko: '미나미오쓰카의 라멘 가게.',
    en: 'A ramen shop in Minamiotsuka.',
  },
  evidence: [0, 1].map((source_index) => ({
    source_index,
    name_quote: '中華そば 検証',
    address_quote: '東京都豊島区南大塚2-34-4',
  })),
  image_source_index: 0,
  official_source_index: 0,
};
const result: ResearchResult = {
  status: 'accepted',
  reason: 'verified',
  candidate,
  sources,
  location: {
    lat: 35.728722,
    lng: 139.730392,
    precision: 'address_area',
    source_url: 'https://msearch.gsi.go.jp/address-search/AddressSearch?q=test',
    label: '東京都豊島区南大塚二丁目３４番４号',
  },
};
test.beforeEach(async () => {
  mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      script: 'export default { fetch(){return new Response("test")} }',
      d1Databases: ['DB'],
      r2Buckets: ['PHOTOS'],
      kvNamespaces: ['SHOP_CACHE'],
      compatibilityDate: '2026-12-01',
      compatibilityFlags: ['nodejs_compat'],
    }),
  );
  const DB = await mf.getD1Database('DB');
  for (const name of readdirSync(new URL('../db/migrations/', import.meta.url)).sort()) {
    const sql = readFileSync(new URL(`../db/migrations/${name}`, import.meta.url), 'utf8').replace(
      /--[^\n]*/g,
      '',
    );
    for (const statement of sql
      .split(';')
      .map((s) => s.trim())
      .filter(Boolean))
      await DB.prepare(statement).run();
  }
  env = {
    DB,
    PHOTOS: await mf.getR2Bucket('PHOTOS'),
    SHOP_CACHE: await mf.getKVNamespace('SHOP_CACHE'),
    ASSETS: {} as Fetcher,
    BETTER_AUTH_URL: origin,
    BETTER_AUTH_SECRET: 'local-submission-tests-secret-long-enough',
    SUBMISSIONS_ENABLED: 'true',
    SUBMISSIONS_EXA_KEY: 'test-only',
    SUBMISSIONS_GEMINI_KEY: 'test-only',
    SUBMISSIONS_MODEL: 'test-model',
    SUBMISSIONS_DAILY_LIMIT: '20',
    SUBMISSIONS_USER_LIMIT: '3',
  } as unknown as Env;
});
test.afterEach(async () => {
  await mf?.dispose();
});
async function account(name: string, verified = true) {
  const response = await createAuth(env).handler(
    new Request(origin + '/api/auth/sign-up/email', {
      method: 'POST',
      headers: {
        Origin: origin,
        'Content-Type': 'application/json',
        'cf-connecting-ip': `198.18.3.${Math.floor(Math.random() * 200) + 1}`,
      },
      body: JSON.stringify({
        name,
        username: name,
        email: name + '@example.invalid',
        password: 'Test-Only-Password-2026!',
      }),
    }),
  );
  expect(response.status).toBe(200);
  const user = (await response.json()).user;
  if (verified)
    await env.DB.prepare('UPDATE users SET email_verified=1 WHERE id=?').bind(user.id).run();
  return {
    id: user.id,
    cookie: response.headers
      .getSetCookie()
      .map((c) => c.split(';')[0])
      .join('; '),
  };
}
async function submit(
  cookie: string,
  options: { id?: string; photos?: number; description?: string; origin?: string } = {},
) {
  const body = new FormData();
  body.set('request_id', options.id || crypto.randomUUID());
  body.set('description', options.description ?? '请收录南大塚的中華そば 検証');
  body.set('language', 'zh');
  for (let i = 0; i < (options.photos || 0); i++)
    body.append('photo', new File([png], 'bowl.png', { type: 'image/png' }));
  return worker.fetch(
    new Request(origin + '/api/submissions', {
      method: 'POST',
      headers: { Origin: options.origin || origin, Cookie: cookie },
      body,
    }),
    env,
  );
}
test('submissions enforce verified ownership, idempotency, daily limits and private photo access', async () => {
  expect((await submit('')).status).toBe(401);
  const unverified = await account('pending_user', false);
  expect((await submit(unverified.cookie)).status).toBe(403);
  const owner = await account('submission_owner'),
    other = await account('another_owner');
  expect((await submit(owner.cookie, { origin: 'https://evil.example' })).status).toBe(403);
  expect((await submit(owner.cookie, { description: '', photos: 0 })).status).toBe(400);
  expect((await submit(owner.cookie, { photos: 4 })).status).toBe(413);
  const id = crypto.randomUUID();
  const response = await submit(owner.cookie, { id, description: '', photos: 1 });
  expect(response.status).toBe(201);
  const first = await response.json();
  expect(first.status).toBe('queued');
  expect((await (await submit(owner.cookie, { id })).json()).id).toBe(first.id);
  const photo = await worker.fetch(
    new Request(origin + first.photos[0], { headers: { Cookie: owner.cookie } }),
    env,
  );
  expect(photo.status).toBe(200);
  expect(photo.headers.get('cache-control')).toContain('private');
  expect(
    (
      await worker.fetch(
        new Request(origin + first.photos[0], { headers: { Cookie: other.cookie } }),
        env,
      )
    ).status,
  ).toBe(404);
  await submit(owner.cookie);
  await submit(owner.cookie);
  expect((await submit(owner.cookie)).status).toBe(429);
  const listing = await worker.fetch(
    new Request(origin + '/api/submissions', { headers: { Cookie: owner.cookie } }),
    env,
  );
  const data = await listing.json();
  expect(data.remaining).toBe(0);
  expect(data.submissions).toHaveLength(3);
  expect(JSON.stringify(data)).not.toContain('user_id');
  expect(data.submissions[0]).not.toHaveProperty('photo_keys');
});
test('background jobs add a verified shop exactly once, preserve evidence and invalidate shared cache', async ({
  page,
}) => {
  const owner = await account('publisher');
  await submit(owner.cookie);
  await submit(owner.cookie);
  await env.SHOP_CACHE!.put(SHOP_CACHE_KEY, '{}');
  await processSubmissions(env, async () => structuredClone(result));
  const states = (
    await env.DB.prepare(
      'SELECT status,shop_id,result_json FROM shop_submissions ORDER BY created_at',
    ).all<any>()
  ).results;
  expect(states.map((s) => s.status)).toEqual(['accepted', 'duplicate']);
  expect(states[0].shop_id).toBe(states[1].shop_id);
  expect((await env.DB.prepare('SELECT COUNT(*) n FROM shops').first<any>()).n).toBe(1);
  expect(await env.SHOP_CACHE!.get(SHOP_CACHE_KEY)).toBeNull();
  const detail = await (
    await worker.fetch(new Request(origin + '/api/shops/' + states[0].shop_id), env)
  ).json();
  expect(detail.shop.name_ja).toBe(candidate.name_ja);
  expect(detail.shop.price_band).toBeNull();
  expect(detail.shop.michelin).toBe('none');
  expect(detail.resources.guide.address).toBe(candidate.address);
  expect(detail.resources.guide.links).toHaveLength(2);
  expect(detail.resources.guide.links[0].title.zh).toBe(sources[0].title);
  expect(detail.resources.guide.links[0].language).toBe('');
  expect(detail.shop.editorial_photo.url).toBe(sources[0].image);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('https://images.example.com/**', (route) =>
    route.fulfill({ contentType: 'image/png', body: png }),
  );
  await page.route('**/api/shops/' + states[0].shop_id, async (route) => {
    const response = await worker.fetch(new Request(route.request().url()), env);
    await route.fulfill({ status: response.status, json: await response.json() });
  });
  // Exercise the actual queue → database → API → browser path, including
  // already-published records with plain titles and no language metadata.
  for (const legacy of [false, true]) {
    if (legacy) {
      const guide = structuredClone(detail.resources.guide);
      guide.links = guide.links.map((link: any, index: number) => {
        const { language: _language, ...rest } = link;
        return { ...rest, title: sources[index].title };
      });
      await env.DB.prepare('UPDATE shop_resources SET guide_json=? WHERE shop_id=?')
        .bind(JSON.stringify(guide), states[0].shop_id)
        .run();
    }
    for (const lang of ['ja', 'zh', 'zh-tw', 'en', 'ko']) {
      await page.goto(`/${lang}/shops/${states[0].shop_id}`);
      await expect(
        page.getByRole('heading', { name: candidate.name_ja, exact: true }),
      ).toBeVisible();
      await expect(page.locator('.reading-title')).toHaveText(
        sources.map((source) => source.title),
      );
      await expect(page.locator('.reading-meta').first()).not.toContainText(' · ');
      await expect(page.locator('.shop-address')).toHaveText(candidate.address);
      await expect(page.locator('.google-map-open')).toHaveAttribute(
        'href',
        /google.com\/maps\/search/,
      );
    }
  }
  expect(errors).toEqual([]);
  await processSubmissions(env, async () => {
    throw new Error('Completed jobs must not rerun');
  });
  expect((await env.DB.prepare('SELECT used FROM submission_daily_usage').first<any>()).used).toBe(
    2,
  );
});
test('quota reservations remain bounded across concurrent processors and interrupted leases recover', async () => {
  const owner = await account('quota_owner');
  await submit(owner.cookie);
  await submit(owner.cookie);
  await submit(owner.cookie);
  env.SUBMISSIONS_DAILY_LIMIT = '1';
  let calls = 0;
  await Promise.all([
    processSubmissions(env, async () => {
      calls++;
      return { status: 'needs_info', reason: 'unclear_shop', sources: [] };
    }),
    processSubmissions(env, async () => {
      calls++;
      return { status: 'needs_info', reason: 'unclear_shop', sources: [] };
    }),
  ]);
  expect(calls).toBe(1);
  expect((await env.DB.prepare('SELECT used FROM submission_daily_usage').first<any>()).used).toBe(
    1,
  );
  expect(
    (
      await env.DB.prepare(
        "SELECT COUNT(*) n FROM shop_submissions WHERE status='queued'",
      ).first<any>()
    ).n,
  ).toBe(2);
  await env.DB.prepare(
    "UPDATE shop_submissions SET status='researching',lease_token='expired',lease_until=1,attempts=3 WHERE status='queued'",
  ).run();
  await processSubmissions(env, async () => {
    throw new Error('Exhausted jobs must not run');
  });
  expect(
    (
      await env.DB.prepare(
        "SELECT COUNT(*) n FROM shop_submissions WHERE status='failed'",
      ).first<any>()
    ).n,
  ).toBe(2);
});
test('research cross-checks actual quotations, refuses invented evidence and independently locates the address', async () => {
  const row = {
    description: '南大塚的中華そば 検証',
    name_hint: '',
    address_hint: '',
    source_url: '',
  } as SubmissionRow;
  let modelCalls = 0,
    geoCalls = 0;
  let answer = structuredClone(candidate);
  const transport = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/interactions'))
      return Response.json({
        status: 'completed',
        output_text: JSON.stringify(
          ++modelCalls % 2 === 1 ? { identifiable: true, query: '中華そば 検証 南大塚' } : answer,
        ),
      });
    if (url.includes('api.exa.ai')) return Response.json({ results: sources });
    if (url.includes('msearch.gsi.go.jp')) {
      geoCalls++;
      return Response.json([
        {
          geometry: { coordinates: [139.730392, 35.728722] },
          properties: { title: '東京都豊島区南大塚二丁目３４番４号' },
        },
      ]);
    }
    throw new Error('Unexpected network destination');
  }) as typeof fetch;
  const good = await researchSubmission(env, row, [], transport);
  expect(good.status).toBe('accepted');
  expect(good.location?.lat).toBe(35.728722);
  expect(geoCalls).toBe(1);
  answer.evidence[1].address_quote = '東京都豊島区南大塚9-99-9';
  const rejected = await researchSubmission(env, row, [], transport);
  expect(rejected.status).toBe('needs_info');
  expect(geoCalls).toBe(1);
  expect(
    verifiedEvidence(candidate, [
      sources[0],
      { ...sources[1], url: 'https://blog.tabelog.com/other' },
    ]),
  ).toHaveLength(1);
  expect(normalizeAddress('東京都豊島区南大塚二丁目３４番４号')).toBe(
    normalizeAddress(candidate.address),
  );
});
test('two-hour cache skips shop database reads and never shares viewer-specific flags', async () => {
  const owner = await account('cache_owner'),
    other = await account('cache_other');
  await submit(owner.cookie);
  await processSubmissions(env, async () => structuredClone(result));
  const first = await worker.fetch(new Request(origin + '/api/shops'), env);
  expect(first.headers.get('X-Shop-Cache')).toBe('MISS');
  const shop = (await first.json()).shops[0];
  await env.DB.prepare('INSERT INTO wants(user_id,shop_id,created_at) VALUES (?,?,?)')
    .bind(owner.id, shop.id, new Date().toISOString())
    .run();
  const mine = await worker.fetch(
    new Request(origin + '/api/shops', { headers: { Cookie: owner.cookie } }),
    env,
  );
  expect(mine.headers.get('X-Shop-Cache')).toBe('HIT');
  expect((await mine.json()).shops[0].want).toBe(1);
  const theirs = await worker.fetch(
    new Request(origin + '/api/shops', { headers: { Cookie: other.cookie } }),
    env,
  );
  expect((await theirs.json()).shops[0].want).toBe(0);
  const stored = await env.SHOP_CACHE!.get<any>(SHOP_CACHE_KEY, 'json');
  expect(stored.shops[0]).not.toHaveProperty('want');
  expect(stored.shops[0]).not.toHaveProperty('my_rating');
  const noDatabase = {
    ...env,
    DB: new Proxy(env.DB, {
      get(target, key) {
        if (key === 'prepare')
          return () => {
            throw new Error('Unexpected database read on cached anonymous request');
          };
        return Reflect.get(target, key);
      },
    }),
  };
  expect((await worker.fetch(new Request(origin + '/api/shops'), noDatabase)).status).toBe(200);
  stored.created_at = Date.now() - (SHOP_CACHE_TTL + 1) * 1000;
  await env.SHOP_CACHE!.put(SHOP_CACHE_KEY, JSON.stringify(stored));
  expect(
    (await worker.fetch(new Request(origin + '/api/shops'), env)).headers.get('X-Shop-Cache'),
  ).toBe('MISS');
  await invalidateShopCache(env);
  expect(await env.SHOP_CACHE!.get(SHOP_CACHE_KEY)).toBeNull();
});

test('reports enqueue once, protect the reporter immediately and hide confirmed violations globally', async () => {
  const { runOnce, decide } = await import('../scripts/review-moderation.mjs');
  const owner = await account('visit_owner'),
    reporter = await account('reporter'),
    other = await account('observer');
  await submit(owner.cookie);
  await processSubmissions(env, async () => structuredClone(result));
  const query = async (sql: string, params: (string | number)[] = []) =>
    (
      await env.DB.prepare(sql)
        .bind(...params)
        .all()
    ).results;
  const shop = (await query('SELECT id FROM shops LIMIT 1'))[0].id as string;
  const req = (path: string, cookie = '', body?: FormData | string) =>
    worker.fetch(
      new Request(origin + path, {
        method: body ? 'POST' : 'GET',
        headers: {
          Origin: origin,
          Cookie: cookie,
          ...(typeof body === 'string' ? { 'Content-Type': 'application/json' } : {}),
        },
        body,
      }),
      env,
    );
  async function add() {
    const form = new FormData();
    form.set('shop_id', shop);
    form.set('rating', '2');
    form.set('comment', 'test fixture');
    form.set('photo', new File([png], 'fixture.png', { type: 'image/png' }));
    const res = await req('/api/checkins', owner.cookie, form);
    expect(res.status).toBe(201);
    return res.json();
  }
  const detail = async (cookie = '') => (await req('/api/shops/' + shop, cookie)).json();
  const report = (id: string, cookie: string) =>
    req('/api/ios/moderate', cookie, JSON.stringify({ action: 'report', checkin: id }));
  const first = await add();
  expect((await report(first.id, '')).status).toBe(401);
  expect((await report(first.id, owner.cookie)).status).toBe(400);
  expect((await report(first.id, reporter.cookie)).status).toBe(200);
  expect((await report(first.id, reporter.cookie)).status).toBe(200);
  expect((await detail(reporter.cookie)).checkins).toHaveLength(0);
  expect((await detail(other.cookie)).checkins).toHaveLength(1);
  expect((await report(first.id, other.cookie)).status).toBe(200);
  expect(await query('SELECT * FROM review_moderation')).toHaveLength(1);
  expect((await req(first.photo_url)).status).toBe(200);
  await req('/api/shops');
  expect(
    await runOnce(query, async (review: { comment: string }) => {
      expect(Object.keys(review).sort()).toEqual(['comment', 'photo_urls_json']);
      expect(await runOnce(query)).toBe('idle');
      return decide(
        review,
        async () => ({ category: 'spam', clear: true }),
        async () => 'local',
      );
    }),
  ).toBe('hidden');
  const hidden = await detail();
  expect(hidden.checkins).toHaveLength(0);
  expect(hidden.count).toBe(0);
  expect(hidden.rating_distribution[2]).toBe(0);
  expect(hidden.shop.checkin_photo_url).toBeNull();
  expect((await detail(owner.cookie)).my_review.id).toBe(first.id);
  expect((await req(first.photo_url)).status).toBe(404);
  await worker.scheduled({} as ScheduledController, env);
  expect(await env.SHOP_CACHE!.get(SHOP_CACHE_KEY)).toBeNull();
  const next = await add();
  expect((await detail()).checkins[0].id).toBe(next.id);
  await report(next.id, other.cookie);
  expect(await runOnce(query, async () => ({ status: 'kept', reason: 'normal' }))).toBe('kept');
  expect((await detail()).checkins).toHaveLength(1);
  const uncertain = await add();
  await report(uncertain.id, reporter.cookie);
  expect(
    await runOnce(query, async (review: object) =>
      decide(
        review,
        async () => ({ category: 'spam', clear: false }),
        async () => 'local',
      ),
    ),
  ).toBe('manual');
  const broken = await add();
  await report(broken.id, reporter.cookie);
  for (const expected of ['pending', 'pending', 'manual']) {
    expect(
      await runOnce(
        query,
        async () => {
          throw Error('offline');
        },
        Date.now() + 1000000,
      ),
    ).toBe(expected);
  }
  expect((await detail()).checkins).toHaveLength(1);
  expect(
    (await req('/api/ios/delete-account', owner.cookie, JSON.stringify({ confirm: owner.id })))
      .status,
  ).toBe(200);
  expect(await query('SELECT * FROM review_moderation')).toHaveLength(0);
});
