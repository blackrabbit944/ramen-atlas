import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const [input, mode, ...extra] = process.argv.slice(2);
if (!input || extra.length || !['--local', '--remote', '--validate'].includes(mode)) {
  console.error('Usage: node scripts/import-awards.mjs awards.json --local|--remote|--validate');
  process.exit(1);
}
const fields = ['awards_ja', 'awards_zh', 'awards_zh_tw', 'awards_ko', 'awards_en'];
const awards = JSON.parse(readFileSync(input, 'utf8'));
if (!awards || Array.isArray(awards) || typeof awards !== 'object' || !Object.keys(awards).length)
  throw new Error('Expected a non-empty shop ID → awards object');
const knownIds = new Set(
  JSON.parse(readFileSync(new URL('../db/seed-300.json', import.meta.url), 'utf8')).map(
    (shop) => shop.id,
  ),
);
for (const [id, row] of Object.entries(awards)) {
  if (!knownIds.has(id)) throw new Error(`Unknown production shop: ${id}`);
  // An entirely empty five-language record explicitly clears a withdrawn award claim.
  if (fields.some((field) => row?.[field] === '') && fields.some((field) => row?.[field] !== ''))
    throw new Error(`Partially empty award record: ${id}`);
  for (const field of fields) {
    if (typeof row?.[field] !== 'string' || row[field].length > 4000 || row[field].includes('\0'))
      throw new Error(`Invalid ${field}: ${id}`);
  }
}
console.log(
  `Validated award histories for ${Object.keys(awards).length} shops in all five languages.`,
);
if (mode === '--validate') process.exit(0);
const run = (args) => {
  const result = spawnSync(
    'npx',
    ['--no-install', 'wrangler', 'd1', 'execute', 'ramen-atlas', mode, ...args],
    { encoding: 'utf8' },
  );
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(result.stderr || result.stdout || 'D1 command failed');
  return result.stdout;
};
// Validate against the actual target before updating, so missing IDs never silently disappear.
const target = JSON.parse(run(['--command', 'SELECT id FROM shops', '--json']));
const targetIds = new Set(target.flatMap((entry) => entry.results).map((shop) => shop.id));
const missing = Object.keys(awards).filter((id) => !targetIds.has(id));
if (missing.length) throw new Error(`Target database is missing shops: ${missing.join(', ')}`);
const quote = (value) => `'${value.replaceAll("'", "''")}'`;
const sql = Object.entries(awards)
  .map(
    ([id, row]) =>
      `UPDATE shops SET ${fields.map((field) => `${field}=${quote(row[field])}`).join(', ')} WHERE id=${quote(id)};`,
  )
  .join('\n');
const dir = mkdtempSync(join(tmpdir(), 'ramen-awards-'));
try {
  const file = join(dir, 'awards.sql');
  writeFileSync(file, sql);
  run(['--file', file, '--yes']);
  const imported = JSON.parse(
    run(['--command', `SELECT id, ${fields.join(', ')} FROM shops`, '--json']),
  );
  const rows = new Map(imported.flatMap((entry) => entry.results).map((row) => [row.id, row]));
  for (const [id, expected] of Object.entries(awards)) {
    if (fields.some((field) => rows.get(id)?.[field] !== expected[field]))
      throw new Error(`Import verification failed: ${id}`);
  }
  console.log(
    `Imported and verified ${Object.keys(awards).length} award histories (${mode.slice(2)}).`,
  );
} finally {
  rmSync(dir, { recursive: true, force: true });
}
