import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
const [input, ...args] = process.argv.slice(2);
if (!input || args.length !== 1 || !['--local', '--remote', '--validate'].includes(args[0])) {
  console.error('Usage: node scripts/import-shops.mjs shops.json --local|--remote|--validate');
  process.exit(1);
}
const fields = [
  'id',
  'name_ja',
  'name_zh',
  'name_zh_tw',
  'name_ko',
  'name_en',
  'lat',
  'lng',
  'area',
  'station',
  'soup_type',
  'price_band',
  'michelin',
  'intro_ja',
  'intro_zh',
  'intro_zh_tw',
  'intro_ko',
  'intro_en',
];
const soups = [
  'shoyu',
  'miso',
  'tonkotsu',
  'shio',
  'gyokai',
  'iekei',
  'jiro',
  'tsukemen',
  'tantan',
  'vegan',
  'other',
];
const shops = JSON.parse(readFileSync(input, 'utf8'));
if (!Array.isArray(shops) || !shops.length) throw new Error('Expected a non-empty array of shops');
const ids = new Set();
for (const [i, s] of shops.entries()) {
  if (!s || typeof s !== 'object') throw new Error(`Invalid shop at row ${i}`);
  for (const key of fields.filter((f) => !['lat', 'lng', 'price_band'].includes(f)))
    if (
      typeof s[key] !== 'string' ||
      !s[key].trim() ||
      s[key].length > 4000 ||
      s[key].includes('\0')
    )
      throw new Error(`Invalid ${key} at row ${i}`);
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s.id) || s.id.length > 80 || ids.has(s.id))
    throw new Error(`Invalid/duplicate ID: ${s.id}`);
  ids.add(s.id);
  if (
    !Number.isFinite(s.lat) ||
    s.lat < 35.4 ||
    s.lat > 35.95 ||
    !Number.isFinite(s.lng) ||
    s.lng < 138.9 ||
    s.lng > 140.0
  )
    throw new Error(`Coordinates outside Tokyo sample bounds: ${s.id}`);
  if (
    !Number.isInteger(s.price_band) ||
    s.price_band < 1 ||
    s.price_band > 3 ||
    !soups.includes(s.soup_type) ||
    !['none', 'bib_gourmand', 'star'].includes(s.michelin)
  )
    throw new Error(`Invalid enum: ${s.id}`);
}
console.log(`Validated ${shops.length} shops.`);
if (args[0] === '--validate') process.exit(0);
const quote = (value) =>
  typeof value === 'number' ? String(value) : `'${value.replaceAll("'", "''")}'`;
// UPSERT keeps IDs and existing check-in foreign keys. This never deletes shops.
const sql = shops
  .map(
    (s) =>
      `INSERT INTO shops (${fields.join(',')}) VALUES (${fields.map((k) => quote(s[k])).join(',')}) ON CONFLICT(id) DO UPDATE SET ${fields
        .slice(1)
        .map((k) => `${k}=excluded.${k}`)
        .join(',')};`,
  )
  .join('\n');
const dir = mkdtempSync(join(tmpdir(), 'ramen-import-'));
try {
  const file = join(dir, 'shops.sql');
  writeFileSync(file, sql);
  const result = spawnSync(
    'npx',
    ['--no-install', 'wrangler', 'd1', 'execute', 'ramen-atlas', args[0], '--file', file],
    { stdio: 'inherit' },
  );
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  rmSync(dir, { recursive: true, force: true });
}
