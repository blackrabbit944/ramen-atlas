#!/usr/bin/env node
// Resumable evidence collection only. This command never writes shop copy or publishes.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { parseArgs, parseEnv } from 'node:util';
import { executePlan } from './runner.mjs';
import { openResearch, seedResearch, ingestReport } from './database.mjs';

const { values } = parseArgs({
  options: {
    priority: { type: 'string', default: '1' },
    limit: { type: 'string', default: '5' },
    execute: { type: 'boolean', default: false },
  },
});
const priority = Number(values.priority),
  limit = Number(values.limit);
if (![1, 2, 3].includes(priority) || !Number.isInteger(limit) || limit < 1 || limit > 327)
  throw new Error('Use --priority 1|2|3 --limit 1..327 [--execute]');
const queue = JSON.parse(await readFile('db/research-queue.json', 'utf8'));
const shops = new Map(JSON.parse(await readFile('db/seed-300.json', 'utf8')).map((s) => [s.id, s]));
const directory = '.wrangler/research/enrichment';
await mkdir(directory, { recursive: true, mode: 0o700 });
const pending = [];
for (const row of queue.shops.filter((s) => s.priority === priority && s.status !== 'published')) {
  const path = `${directory}/${row.id}-search.json`;
  try {
    const existing = JSON.parse(await readFile(path, 'utf8'));
    if (existing.sources?.length && existing.reports?.length >= 2) continue;
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
  pending.push({ row, path });
}
console.log(
  JSON.stringify({
    priority,
    shops: pending.slice(0, limit).map((s) => s.row.id),
    requests: Math.min(limit, pending.length) * 2,
    execute: values.execute,
  }),
);
if (!values.execute) process.exit(0);
const db = openResearch();
seedResearch(db, queue);
const env = { ...process.env, ...parseEnv(await readFile('.env.research', 'utf8')) };
// Allowances are supplied explicitly by the caller after checking the live balance.
for (const name of ['RESEARCH_TAVILY_REQUEST_LIMIT'])
  if (process.env[name]) env[name] = process.env[name];
for (const { row, path } of pending.slice(0, limit)) {
  const shop = shops.get(row.id);
  const queries = [
    `"${shop.name_ja}" ${shop.area} 公式 メニュー 店舗情報`,
    `"${shop.name_ja}" ${shop.station} ラーメン 実食 レビュー`,
  ];
  const result = await executePlan(
    queries.map((query) => ({
      provider: 'tavily',
      operation: 'search',
      query,
      shop_id: shop.id,
      lang: 'ja',
      limit: 6,
    })),
    { env, directory: '.wrangler/research', maxRequests: 2 },
  );
  await writeFile(path, await readFile(result.path), { mode: 0o600 });
  ingestReport(db, JSON.parse(await readFile(path, 'utf8')), path);
  console.log(
    JSON.stringify({
      id: row.id,
      evidence_file: path,
      sources: result.sources,
      requests: result.requests_sent,
    }),
  );
}
db.close();
