#!/usr/bin/env node
// Bounded Firecrawl batches; raw evidence only, never generated copy or production writes.
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { parseArgs, parseEnv } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import { randomUUID } from 'node:crypto';
import {
  openResearch,
  seedResearch,
  ingestArchives,
  addCapture,
  researchStats,
} from './database.mjs';
import { planFetches } from './fetch-plan.mjs';
import { publicUrl } from './providers.mjs';

const { values: args } = parseArgs({
  options: {
    execute: { type: 'boolean', default: false },
    watch: { type: 'boolean', default: false },
    'max-pages': { type: 'string', default: '20' },
    'batch-size': { type: 'string', default: '20' },
  },
});
const maximum = Number(args['max-pages']),
  size = Number(args['batch-size']);
if (
  !Number.isInteger(maximum) ||
  maximum < 1 ||
  maximum > 1400 ||
  !Number.isInteger(size) ||
  size < 1 ||
  size > 100
)
  throw new Error('Use --max-pages 1..1400 --batch-size 1..100');
const directory = '.wrangler/research/batches';
await mkdir(directory, { recursive: true, mode: 0o700 });
const lock = `${directory}/.lock`;
await mkdir(lock);
const db = openResearch();
const env = { ...process.env, ...parseEnv(await readFile('.env.research', 'utf8')) };
const headers = {
  Authorization: `Bearer ${env.FIRECRAWL_API_KEY}`,
  'Content-Type': 'application/json',
};
const stamp = () => new Date().toISOString();
async function request(path, body) {
  const url = new URL(path, 'https://api.firecrawl.dev');
  if (url.origin !== 'https://api.firecrawl.dev') throw new Error('Unexpected pagination origin');
  const r = await fetch(url, {
    method: body ? 'POST' : 'GET',
    headers,
    body: body ? JSON.stringify(body) : undefined,
    redirect: 'error',
    signal: AbortSignal.timeout(60000),
  });
  if (!r.ok) throw new Error(`Firecrawl HTTP ${r.status}; stopped without automatic retry`);
  const data = await r.json();
  if (data.success === false) throw new Error('Firecrawl reported failure');
  return data;
}
async function ingestBatch(id) {
  const row = db.prepare('SELECT * FROM batches WHERE id=?').get(id);
  let state;
  do {
    state = await request(`/v2/batch/scrape/${id}`);
    console.log(
      JSON.stringify({
        batch: id,
        status: state.status,
        completed: state.completed,
        total: state.total,
      }),
    );
    if (!['completed', 'failed', 'cancelled'].includes(state.status)) await delay(15000);
  } while (!['completed', 'failed', 'cancelled'].includes(state.status));
  const pages = [state];
  let next = state.next;
  for (let n = 0; next; n++) {
    if (n >= 100) throw new Error('Unexpected pagination length');
    const p = await request(next);
    pages.push(p);
    next = p.next;
  }
  const raw_file = `${directory}/${id}.json`;
  await writeFile(raw_file, JSON.stringify(pages), { mode: 0o600 });
  const requested = new Set(JSON.parse(row.urls_json));
  const captured = new Set();
  const when = state.completedAt || stamp();
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const p of pages)
      for (const page of p.data || []) {
        const meta = page.metadata || {};
        let url;
        try {
          url = publicUrl(meta.sourceURL || meta.url);
        } catch {
          continue;
        }
        // Do not bind redirected content to another shop by guessing its identity.
        if (!requested.has(url)) {
          const slash = [...requested].find((u) => u.replace(/\/$/, '') === url.replace(/\/$/, ''));
          if (slash) url = slash;
          else continue;
        }
        const body = page.markdown || '';
        const good =
          body.trim().length > 200 && Number(meta.statusCode || 200) < 400 && !meta.error;
        addCapture(db, {
          url,
          title: meta.title || '',
          provider: 'firecrawl',
          content_kind: good ? 'page_text' : 'fetch_error',
          retrieved_at: when,
          published_at: meta.publishedTime || meta['article:published_time'] || null,
          text: body,
          raw_file,
          metadata: { ...meta, images: page.images || [], links: page.links || [] },
        });
        db.prepare('UPDATE fetch_jobs SET status=?,error=?,updated_at=? WHERE url=?').run(
          good ? 'completed' : 'failed',
          good ? null : 'Empty, short or unavailable page',
          stamp(),
          url,
        );
        captured.add(url);
      }
    for (const url of requested)
      if (!captured.has(url))
        db.prepare('UPDATE fetch_jobs SET status=?,error=?,updated_at=? WHERE url=?').run(
          'failed',
          'No matching page returned; inspect batch result',
          stamp(),
          url,
        );
    db.prepare(
      'UPDATE batches SET status=?,completed_at=?,credits_used=?,raw_file=? WHERE id=?',
    ).run(state.status, when, state.creditsUsed ?? null, raw_file, id);
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}
try {
  seedResearch(db, JSON.parse(readFileSync('db/research-queue.json', 'utf8')));
  if (db.prepare("SELECT 1 FROM batches WHERE status IN ('submitting','uncertain')").get())
    throw new Error('Resolve the previous submission before starting another batch');
  if (args.execute)
    for (const b of db.prepare("SELECT id FROM batches WHERE status='scraping'").all())
      await ingestBatch(b.id);
  for (;;) {
    ingestArchives(db);
    planFetches(db);
    const jobs = db
      .prepare(
        "SELECT url,priority FROM fetch_jobs WHERE status='pending' ORDER BY priority,url LIMIT ?",
      )
      .all(size);
    const stats = researchStats(db);
    if (!args.execute) {
      console.log(JSON.stringify({ stats, next_urls: jobs }, null, 2));
      break;
    }
    if (!jobs.length) {
      if (args.watch && stats.shops_with_sources < stats.shops) {
        await delay(15000);
        continue;
      }
      console.log(JSON.stringify(stats));
      break;
    }
    const used = db
      .prepare('SELECT COALESCE(SUM(json_array_length(urls_json)),0) n FROM batches')
      .get().n;
    const ledger = JSON.parse(await readFile('.wrangler/research/usage.json', 'utf8'));
    if (ledger.providers?.firecrawl?.blocked)
      throw new Error('Firecrawl blocked; resolve account status');
    if (used >= maximum) {
      console.log(`Batch page cap reached: ${used}/${maximum}; stopped`);
      break;
    }
    jobs.splice(maximum - used);
    const credit = await request('/v2/team/credit-usage');
    if (Number(credit.data?.remainingCredits) < jobs.length + 25)
      throw new Error('Insufficient free-credit buffer');
    const reserve = `pending-${randomUUID()}`;
    const urls = jobs.map((j) => publicUrl(j.url));
    db.prepare(
      'INSERT INTO batches(id,provider,status,urls_json,created_at) VALUES(?,?,?,?,?)',
    ).run(reserve, 'firecrawl', 'submitting', JSON.stringify(urls), stamp());
    let result;
    try {
      result = await request('/v2/batch/scrape', {
        urls,
        formats: ['markdown', 'images', 'links'],
        onlyMainContent: true,
        maxConcurrency: 4,
        timeout: 30000,
        proxy: 'basic',
        parsers: [],
      });
      if (!result.id) throw new Error('Missing batch id');
    } catch (e) {
      db.prepare("UPDATE batches SET status='uncertain' WHERE id=?").run(reserve);
      throw e;
    }
    db.exec('BEGIN IMMEDIATE');
    db.prepare("UPDATE batches SET id=?,status='scraping' WHERE id=?").run(result.id, reserve);
    for (const url of urls)
      db.prepare(
        "UPDATE fetch_jobs SET status='scraping',batch_id=?,attempts=attempts+1,updated_at=? WHERE url=?",
      ).run(result.id, stamp(), url);
    db.exec('COMMIT');
    await ingestBatch(result.id);
  }
} finally {
  db.close();
  await rm(lock, { recursive: true, force: true });
}
