import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const [mode, ...extra] = process.argv.slice(2);
if (extra.length || !['--local', '--remote', '--validate'].includes(mode))
  throw new Error('Usage: node scripts/import-michelin-history.mjs --local|--remote|--validate');
const read = (name) => JSON.parse(readFileSync(new URL(`../db/${name}`, import.meta.url), 'utf8'));
const history = read('michelin-history.json');
const seed = read('seed-300.json');
const additions = read('michelin-additions.json');
const awards = read('awards.json');
const starIds = [
  'ginza-hachigou',
  'nakiryu',
  'soba-house-konjiki-hototogisu',
  'japanese-soba-noodles-tsuta',
].sort();
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const known = new Map(seed.map((shop) => [shop.id, shop]));
if (
  known.size !== seed.length ||
  history.shops.length !== new Set(history.shops.map((s) => s.id)).size
)
  throw new Error('Duplicate shop IDs');
if (
  !same(
    history.shops
      .filter((s) => s.tier === 'star')
      .map((s) => s.id)
      .sort(),
    starIds,
  )
)
  throw new Error('Historical one-star collection must contain exactly the four reviewed shops');
for (const row of history.shops) {
  const shop = known.get(row.id);
  if (!shop || !same(shop.michelin_years, row.michelin_years) || shop.tier !== row.tier)
    throw new Error(`Seed/history mismatch: ${row.id}`);
  for (const kind of ['star', 'bib_gourmand']) {
    const years = row.michelin_years[kind];
    if (
      !Array.isArray(years) ||
      !same([...new Set(years)].sort(), years) ||
      years.some((y) => !Number.isInteger(y) || y < 2015 || y > 2026)
    )
      throw new Error(`Invalid edition years: ${row.id}`);
  }
  if (
    !row.michelin_years.bib_gourmand.length ||
    (row.tier === 'star') !== Boolean(row.michelin_years.star.length)
  )
    throw new Error(`Invalid highest historical distinction: ${row.id}`);
}
const historicalIds = new Set(history.shops.map((s) => s.id));
for (const shop of seed) {
  if (
    !historicalIds.has(shop.id) &&
    (shop.tier !== 'none' || Object.values(shop.michelin_years).some((years) => years.length))
  )
    throw new Error(`Unreviewed Michelin history: ${shop.id}`);
}
if (
  !same(
    additions.map((s) => s.id).sort(),
    history.shops
      .filter((s) => s.missing_from_seed)
      .map((s) => s.id)
      .sort(),
  )
)
  throw new Error('Missing-shop manifest mismatch');
function child(args) {
  const r = spawnSync(process.execPath, args, { encoding: 'utf8' });
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(r.stderr || r.stdout);
  console.log(r.stdout.trim());
}
child(['scripts/import-shops.mjs', 'db/michelin-additions.json', '--validate']);
child(['scripts/import-awards.mjs', 'db/awards.json', '--validate']);
console.log(JSON.stringify(history.counts));
if (mode === '--validate') process.exit(0);
const run = (args) => {
  const r = spawnSync(
    'npx',
    ['--no-install', 'wrangler', 'd1', 'execute', 'ramen-atlas', mode, ...args],
    { encoding: 'utf8' },
  );
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(r.stderr || r.stdout);
  return r.stdout;
};
const target = JSON.parse(run(['--command', 'SELECT id FROM shops', '--json'])).flatMap(
  (r) => r.results,
);
const targetIds = new Set([...target.map((s) => s.id), ...additions.map((s) => s.id)]);
const absent = seed.filter((s) => !targetIds.has(s.id));
if (absent.length)
  throw new Error(`Import db/seed-300.json first; target is missing ${absent.length} shops`);
// UPSERT preserves foreign keys, check-ins, photos and resource records.
child(['scripts/import-shops.mjs', 'db/michelin-additions.json', mode]);
const quote = (value) => `'${String(value).replaceAll("'", "''")}'`;
const fields = ['tier', 'michelin_years', 'history_status'];
const expected = seed.map((shop) => ({
  id: shop.id,
  tier: shop.tier,
  michelin_years: JSON.stringify(shop.michelin_years),
  history_status: shop.history_status,
}));
const sql = expected
  .map(
    (row) =>
      `UPDATE shops SET ${fields.map((k) => `${k}=${quote(row[k])}`).join(',')} WHERE id=${quote(row.id)};`,
  )
  .join('\n');
const dir = mkdtempSync(join(tmpdir(), 'ramen-michelin-'));
try {
  const file = join(dir, 'history.sql');
  writeFileSync(file, sql);
  run(['--file', file, '--yes']);
  child(['scripts/import-awards.mjs', 'db/awards.json', mode]);
  const rows = new Map(
    JSON.parse(run(['--command', `SELECT id,${fields.join(',')} FROM shops`, '--json']))
      .flatMap((r) => r.results)
      .map((row) => [row.id, row]),
  );
  for (const row of expected)
    if (fields.some((k) => rows.get(row.id)?.[k] !== row[k]))
      throw new Error(`Verification failed: ${row.id}`);
  console.log(
    `Verified ${rows.size} shops, ${history.counts.star} historical stars, ${history.counts.bib_union} historical Bib recipients (${mode.slice(2)}).`,
  );
} finally {
  rmSync(dir, { recursive: true, force: true });
}
