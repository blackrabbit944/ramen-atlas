import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const [kind, input, mode, ...extra] = process.argv.slice(2);
if (
  !['youtube', 'intros'].includes(kind) ||
  !input ||
  extra.length ||
  !['--validate', '--local', '--remote'].includes(mode)
) {
  throw new Error(
    'Usage: node scripts/import-resources.mjs youtube|intros file.json --validate|--local|--remote',
  );
}
const data = JSON.parse(readFileSync(input, 'utf8'));
if (!data || Array.isArray(data) || typeof data !== 'object' || !Object.keys(data).length)
  throw new Error('Expected a non-empty shop ID → resources object');
const known = new Set(
  JSON.parse(readFileSync(new URL('../db/seed-300.json', import.meta.url))).map((s) => s.id),
);
const locales = ['ja', 'zh', 'zh_tw', 'ko', 'en'];
const fields =
  kind === 'youtube'
    ? ['youtube_json']
    : [...locales.map((l) => `long_${l}`), 'official_url', 'michelin_url'];
const normalized = new Map();
for (const [id, row] of Object.entries(data)) {
  if (!known.has(id)) throw new Error(`Unknown shop ID: ${id}`);
  const values = {};
  if (kind === 'youtube') {
    if (!Array.isArray(row) || row.length > 3) throw new Error(`Invalid video list: ${id}`);
    const seen = new Set();
    for (const video of row) {
      if (
        !video ||
        !/^[A-Za-z0-9_-]{11}$/.test(video.video_id) ||
        seen.has(video.video_id) ||
        typeof video.title !== 'string' ||
        !video.title.trim() ||
        video.title.length > 1000 ||
        video.title.includes('\0')
      )
        throw new Error(`Invalid/duplicate video: ${id}`);
      seen.add(video.video_id);
    }
    values.youtube_json = JSON.stringify(row.map(({ video_id, title }) => ({ video_id, title })));
  } else {
    if (!row || typeof row !== 'object' || Array.isArray(row))
      throw new Error(`Invalid intro: ${id}`);
    for (const locale of locales) {
      // Accept flat long_* fields or a multilingual long object; a plain long is Chinese.
      const value =
        row[`long_${locale}`] ??
        row.long?.[locale] ??
        row.long?.[locale.replace('_', '-')] ??
        (locale === 'zh' && typeof row.long === 'string' ? row.long : '');
      if (typeof value !== 'string' || value.length > 16000 || value.includes('\0'))
        throw new Error(`Invalid long_${locale}: ${id}`);
      values[`long_${locale}`] = value;
    }
    if (!locales.some((locale) => values[`long_${locale}`].trim()))
      throw new Error(`Missing long introduction: ${id}`);
    for (const field of ['official_url', 'michelin_url']) {
      const value = row[field] ?? '';
      if (typeof value !== 'string' || value.length > 2048 || value.includes('\0'))
        throw new Error(`Invalid ${field}: ${id}`);
      if (value) {
        const url = new URL(value);
        if (
          !['https:', 'http:'].includes(url.protocol) ||
          url.username ||
          url.password ||
          (field === 'michelin_url' && url.hostname !== 'guide.michelin.com')
        )
          throw new Error(`Unsafe ${field}: ${id}`);
      }
      values[field] = value;
    }
  }
  normalized.set(id, values);
}
console.log(`Validated ${normalized.size} ${kind} records.`);
if (mode === '--validate') process.exit(0);
function run(args) {
  const result = spawnSync(
    'npx',
    ['--no-install', 'wrangler', 'd1', 'execute', 'ramen-atlas', mode, ...args],
    { encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 },
  );
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(result.stderr || result.stdout || 'D1 command failed');
  return result.stdout;
}
const target = new Set(
  JSON.parse(run(['--command', 'SELECT id FROM shops', '--json']))
    .flatMap((r) => r.results)
    .map((s) => s.id),
);
for (const id of normalized.keys())
  if (!target.has(id)) throw new Error(`Target database missing shop: ${id}`);
const quote = (value) => `'${value.replaceAll("'", "''")}'`;
const sql = [...normalized]
  .map(
    ([id, row]) =>
      `INSERT INTO shop_resources (shop_id,${fields.join(',')}) VALUES (${[id, ...fields.map((f) => row[f])].map(quote).join(',')}) ON CONFLICT(shop_id) DO UPDATE SET ${fields.map((f) => `${f}=excluded.${f}`).join(',')};`,
  )
  .join('\n');
const dir = mkdtempSync(join(tmpdir(), 'ramen-resources-'));
try {
  const file = join(dir, 'resources.sql');
  writeFileSync(file, sql);
  run(['--file', file, '--yes']);
  const imported = new Map(
    JSON.parse(
      run(['--command', `SELECT shop_id,${fields.join(',')} FROM shop_resources`, '--json']),
    )
      .flatMap((r) => r.results)
      .map((r) => [r.shop_id, r]),
  );
  for (const [id, row] of normalized) {
    if (fields.some((f) => imported.get(id)?.[f] !== row[f]))
      throw new Error(`Readback mismatch: ${id}`);
  }
  console.log(`Imported and verified ${normalized.size} ${kind} records (${mode.slice(2)}).`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
