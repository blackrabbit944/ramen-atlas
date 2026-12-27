import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const [mode, ...extra] = process.argv.slice(2);
if (extra.length || !['--validate', '--local', '--remote'].includes(mode))
  throw new Error('Usage: node scripts/import-wards.mjs --validate|--local|--remote');
const { shops: wards } = JSON.parse(
  readFileSync(new URL('../db/shop-wards.json', import.meta.url), 'utf8'),
);
const seed = JSON.parse(readFileSync(new URL('../db/seed-300.json', import.meta.url), 'utf8'));
for (const shop of seed) {
  const ward = wards[shop.id];
  if (!ward || ward.lat !== shop.lat || ward.lng !== shop.lng || ward.area !== shop.area)
    throw new Error(`Ward assignment needs rechecking: ${shop.id}`);
  if (!/^13\d{3}$/.test(ward.municipality_code))
    throw new Error(`Invalid municipality: ${shop.id}`);
}
console.log(`Validated ${seed.length} ward assignments against their source coordinates.`);
if (mode === '--validate') process.exit(0);
function run(args) {
  const r = spawnSync(
    'npx',
    ['--no-install', 'wrangler', 'd1', 'execute', 'ramen-atlas', mode, ...args],
    { encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 },
  );
  if (r.error || r.status !== 0) throw new Error(r.error?.message || r.stderr || r.stdout);
  // Remote file imports print upload progress even with --json; only SELECT output is parsed.
  if (args.includes('--file')) return [];
  return JSON.parse(r.stdout).flatMap((row) => row.results);
}
const target = run(['--command', 'SELECT id,lat,lng,area FROM shops', '--json']);
for (const shop of target) {
  const ward = wards[shop.id];
  if (!ward || ward.lat !== shop.lat || ward.lng !== shop.lng)
    throw new Error(`Target coordinates differ; recheck before assigning district: ${shop.id}`);
}
const quote = (value) => `'${value.replaceAll("'", "''")}'`;
const sql = target
  .map(
    (s) =>
      `UPDATE shops SET area=${quote(wards[s.id].area)} WHERE id=${quote(s.id)} AND lat=${s.lat} AND lng=${s.lng};`,
  )
  .join('\n');
const directory = mkdtempSync(join(tmpdir(), 'ramen-wards-'));
try {
  const file = join(directory, 'wards.sql');
  writeFileSync(file, sql);
  run(['--file', file, '--json', '--yes']);
  const checked = run(['--command', 'SELECT id,area FROM shops', '--json']);
  if (checked.some((s) => s.area !== wards[s.id].area)) throw new Error('Ward readback mismatch');
  console.log(`Updated and verified ${checked.length} district labels (${mode.slice(2)}).`);
} finally {
  rmSync(directory, { recursive: true, force: true });
}
