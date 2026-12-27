import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { requestFor, normalize, mergeEvidence, publicUrl } from './providers.mjs';
import { executePlan } from './runner.mjs';

const job = (provider, operation = 'search') => ({
  provider,
  operation,
  query: '鳴龍 Tokyo ramen',
  url: 'https://example.com/shop',
  limit: 5,
  model: 'configured-model',
});
const success = () =>
  new Response(
    JSON.stringify({
      results: [{ url: 'https://example.com/shop', title: 'Shop', highlights: ['Public excerpt'] }],
    }),
  );
const env = { EXA_API_KEY: 'test-secret-only', RESEARCH_EXA_REQUEST_LIMIT: '2' };
async function temporary(t) {
  const dir = await mkdtemp(join(tmpdir(), 'ramen-research-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

test('adapters use documented endpoints, basic modes and header-only credentials', () => {
  const cases = [
    ['exa', 'search', 'https://api.exa.ai/search'],
    ['exa', 'fetch', 'https://api.exa.ai/contents'],
    ['tavily', 'search', 'https://api.tavily.com/search'],
    ['tavily', 'fetch', 'https://api.tavily.com/extract'],
    ['firecrawl', 'search', 'https://api.firecrawl.dev/v2/search'],
    ['firecrawl', 'fetch', 'https://api.firecrawl.dev/v2/scrape'],
    ['jina', 'fetch', 'https://r.jina.ai/https://example.com/shop'],
    ['gemini', 'search', 'https://generativelanguage.googleapis.com/v1beta/interactions'],
  ];
  for (const [provider, operation, url] of cases) {
    const request = requestFor(
      job(provider, operation),
      Object.fromEntries(
        ['EXA', 'TAVILY', 'FIRECRAWL', 'JINA', 'GEMINI'].map((p) => [
          `${p}_API_KEY`,
          'test-secret-only',
        ]),
      ),
    );
    assert.equal(request.url, url);
    assert(!request.url.includes('test-secret-only'));
    assert(!request.body?.includes('test-secret-only'));
  }
  assert.equal(JSON.parse(requestFor(job('tavily')).body).auto_parameters, false);
  assert.equal(JSON.parse(requestFor(job('firecrawl')).body).lane, 'instant');
  assert.equal(JSON.parse(requestFor(job('gemini')).body).store, false);
  assert.equal(requestFor(job('jina', 'fetch')).headers['X-Token-Budget'], '12000');
  assert.equal(new URL(requestFor(job('jina')).url).searchParams.get('q'), '鳴龍 Tokyo ramen');
});

test('each provider preserves source text, publication dates and reported usage', () => {
  const cases = [
    [
      'exa',
      'search',
      {
        results: [{ url: 'https://example.com', highlights: ['one'], publishedDate: '2026-12-01' }],
        costDollars: { total: 0.01 },
      },
      'one',
    ],
    ['exa', 'fetch', { results: [{ url: 'https://example.com', text: 'page' }] }, 'page'],
    ['tavily', 'search', { results: [{ url: 'https://example.com', content: 'two' }] }, 'two'],
    [
      'tavily',
      'fetch',
      { results: [{ url: 'https://example.com', raw_content: 'three' }], failed_results: [] },
      'three',
    ],
    [
      'firecrawl',
      'search',
      {
        success: true,
        data: { web: [{ url: 'https://example.com', description: 'four' }] },
        creditsUsed: 2,
      },
      'four',
    ],
    [
      'firecrawl',
      'fetch',
      { success: true, data: { markdown: 'five', metadata: { statusCode: 200, title: 'Shop' } } },
      'five',
    ],
    [
      'jina',
      'search',
      { code: 200, data: [{ url: 'https://example.com', content: 'six' }] },
      'six',
    ],
    ['jina', 'fetch', { code: 200, data: { content: 'seven', usage: { tokens: 8 } } }, 'seven'],
  ];
  for (const [provider, operation, data, text] of cases)
    assert.equal(normalize(job(provider, operation), data).results[0].text, text);
  const normalized = normalize(job('exa'), cases[0][2]);
  assert.equal(normalized.results[0].published_at, '2026-12-01');
  assert.equal(normalized.reported_usage.total, 0.01);
});

test('Gemini keeps final answer and citation spans, drops reasoning, rejects uncited answers', () => {
  const data = {
    status: 'completed',
    steps: [
      { type: 'thought', summary: [{ text: 'not for the evidence report' }] },
      {
        type: 'model_output',
        content: [
          {
            type: 'text',
            text: 'Cited answer',
            annotations: [
              { type: 'url_citation', url: 'https://example.com', start_index: 0, end_index: 12 },
            ],
          },
        ],
      },
      { type: 'google_search_result', result: [{ search_suggestions: '<div>Attribution</div>' }] },
    ],
  };
  const result = normalize(job('gemini'), data);
  assert.equal(result.answer, 'Cited answer');
  assert.equal(result.citations[0].end_index, 12);
  assert.equal(result.search_suggestions.length, 1);
  assert(!JSON.stringify(result).includes('not for the evidence report'));
  assert.throws(() => normalize(job('gemini'), { steps: [] }), /no cited answer/);
});

test('semantic failures and target errors are not successful page extractions', () => {
  assert.throws(
    () =>
      normalize(job('tavily', 'fetch'), {
        results: [],
        failed_results: [{ url: 'https://example.com' }],
      }),
    /No readable/,
  );
  assert.throws(
    () =>
      normalize(job('firecrawl', 'fetch'), {
        success: true,
        data: { markdown: 'Not found', metadata: { statusCode: 404 } },
      }),
    /Target page/,
  );
  assert.throws(() => normalize(job('exa', 'fetch'), { results: [] }), /No readable/);
  assert.throws(() => normalize(job('jina'), { code: 429, data: [] }), /unsuccessful/);
  assert.throws(() => normalize(job('firecrawl'), { success: false }), /unsuccessful/);
});

test('deduplication preserves conflicting evidence rather than choosing a fact', () => {
  const reports = [
    {
      provider: 'exa',
      retrieved_at: 'first',
      results: [{ url: 'https://example.com/shop?utm_source=x', text: 'Open Monday' }],
    },
    {
      provider: 'tavily',
      retrieved_at: 'second',
      results: [{ url: 'https://example.com/shop#hours', text: 'Closed Monday' }],
    },
  ];
  const merged = mergeEvidence(reports);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].evidence.length, 2);
  assert.equal(merged[0].evidence[1].text, 'Closed Monday');
});

test('private, credential-bearing and unsupported target URLs are rejected', () => {
  for (const url of [
    'file:///etc/passwd',
    'http://localhost',
    'http://127.0.0.1',
    'http://10.0.0.1',
    'http://[::1]',
    'http://[::ffff:127.0.0.1]',
    'http://router.internal',
    'https://user:secret@example.com',
    'https://example.com?api_key=secret',
  ])
    assert.throws(() => publicUrl(url));
  assert.equal(publicUrl('https://example.com/shop'), 'https://example.com/shop');
});

test('usage is persisted before transport; a cached run sends no request', async (t) => {
  const directory = await temporary(t);
  let calls = 0;
  const fetchImpl = async () => {
    calls++;
    const ledger = JSON.parse(await readFile(join(directory, 'usage.json'), 'utf8'));
    assert.equal(ledger.providers.exa.attempts, 1);
    return success();
  };
  const first = await executePlan([job('exa')], { env, directory, fetchImpl });
  const second = await executePlan([job('exa')], { env: {}, directory, fetchImpl });
  assert.equal(first.requests_sent, 1);
  assert.equal(second.requests_sent, 0);
  assert.equal(second.cached, 1);
  assert.equal(calls, 1);
  assert(!(await readFile(first.path, 'utf8')).includes('test-secret-only'));
});

test('zero budget, missing keys and oversized batches fail before network calls', async (t) => {
  const directory = await temporary(t);
  const fetchImpl = () => assert.fail('Must not call provider');
  await assert.rejects(executePlan([job('exa')], { env: {}, directory, fetchImpl }), /Missing EXA/);
  await assert.rejects(
    executePlan([job('exa')], { env: { EXA_API_KEY: 'test' }, directory, fetchImpl }),
    /allowance exhausted/,
  );
  await assert.rejects(
    executePlan([job('exa'), job('tavily')], { env, directory, fetchImpl }),
    /Plan needs 2/,
  );
  await assert.rejects(
    executePlan([job('gemini')], { env: { GEMINI_API_KEY: 'test' }, directory, fetchImpl }),
    /Gemini is disabled/,
  );
});

test('rate limits stop the batch, count the attempt and block subsequent live runs', async (t) => {
  const directory = await temporary(t);
  let calls = 0;
  const fetchImpl = async () => {
    calls++;
    return new Response('test-secret-only', { status: 429 });
  };
  await assert.rejects(
    executePlan([job('exa'), { ...job('exa'), query: 'another' }], {
      env,
      directory,
      maxRequests: 2,
      fetchImpl,
    }),
    /HTTP 429/,
  );
  assert.equal(calls, 1);
  await assert.rejects(
    executePlan([job('exa')], { env, directory, fetchImpl }),
    /blocked after HTTP 429/,
  );
  const ledger = await readFile(join(directory, 'usage.json'), 'utf8');
  assert.equal(JSON.parse(ledger).providers.exa.attempts, 1);
  assert(!ledger.includes('test-secret-only'));
});

test('timeouts remain charged locally; corrupted ledgers and active locks fail closed', async (t) => {
  const directory = await temporary(t);
  await assert.rejects(
    executePlan([job('exa')], {
      env,
      directory,
      fetchImpl: async () => {
        throw new Error('network details with token');
      },
    }),
    /connection failed/,
  );
  assert.equal(
    JSON.parse(await readFile(join(directory, 'usage.json'), 'utf8')).providers.exa.attempts,
    1,
  );
  await mkdir(join(directory, '.lock'));
  await assert.rejects(executePlan([job('exa')], { env, directory }), /already active/);
  await rm(join(directory, '.lock'), { recursive: true });
  await writeFile(join(directory, 'usage.json'), '{}');
  await assert.rejects(executePlan([job('exa')], { env, directory }), /Invalid research usage/);
});

test('CLI prepares a shop query without keys, network calls or exposing secrets', () => {
  const result = spawnSync(
    process.execPath,
    [
      'scripts/research.mjs',
      'search',
      '--shop',
      'nakiryu',
      '--purpose',
      'hours',
      '--provider',
      'exa',
    ],
    {
      cwd: new URL('../../', import.meta.url),
      encoding: 'utf8',
      env: { ...process.env, EXA_API_KEY: 'test-secret-only' },
    },
  );
  assert.equal(result.status, 0, result.stderr);
  const output = JSON.parse(result.stdout);
  assert.equal(output.dry_run, true);
  assert.match(output.plan[0].query, /鳴龍/);
  assert.match(output.plan[0].query, /営業時間/);
  assert(!result.stdout.includes('test-secret-only'));
});
