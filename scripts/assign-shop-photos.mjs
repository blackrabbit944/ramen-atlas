import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const target = process.argv[2];
if (!['--local', '--remote'].includes(target))
  throw new Error('Usage: node scripts/assign-shop-photos.mjs --local|--remote');
const manifest = JSON.parse(readFileSync(new URL('../db/photo-sources.json', import.meta.url)));
function wrangler(args) {
  const result = spawnSync(
    'npx',
    ['--no-install', 'wrangler', 'd1', 'execute', 'ramen-atlas', target, ...args],
    { encoding: 'utf8' },
  );
  if (result.status !== 0) throw new Error(result.stderr || result.stdout);
  return result.stdout;
}
const shops = JSON.parse(
  wrangler(['--command', 'SELECT id,soup_type FROM shops ORDER BY id', '--json']),
)[0].results;
const hash = (value) => createHash('sha256').update(value).digest('hex');
const quote = (value) => `'${value.replaceAll("'", "''")}'`;
const sql = [],
  counts = {};
for (const soup of [...new Set(shops.map((s) => s.soup_type))].sort()) {
  const photos = manifest.photos
    .filter((p) => p.soup_type === soup)
    .sort((a, b) => a.key.localeCompare(b.key));
  const group = shops
    .filter((s) => s.soup_type === soup)
    .sort(
      (a, b) =>
        hash(`${soup}:${a.id}`).localeCompare(hash(`${soup}:${b.id}`)) || a.id.localeCompare(b.id),
    );
  if (!photos.length) {
    counts[soup] = { shops: group.length, photos: 0, assigned: 0 };
    continue;
  }
  // Hash order + round robin gives reproducible, balanced use within each broth.
  // A changed shop cohort may rebalance defaults. Check-in photos are untouched.
  group.forEach((shop, index) => {
    const photo = photos[index % photos.length];
    if (!/^shops\/[a-z]+\/[A-Za-z0-9_-]+\.jpg$/.test(photo.key))
      throw new Error('Invalid photo key');
    sql.push(
      `UPDATE shops SET photo_url=${quote('/photos/' + photo.key)} WHERE id=${quote(shop.id)} AND soup_type=${quote(soup)};`,
    );
  });
  counts[soup] = { shops: group.length, photos: photos.length, assigned: group.length };
}
const dir = mkdtempSync(join(tmpdir(), 'ramen-photos-'));
try {
  if (sql.length) {
    const path = join(dir, 'photos.sql');
    writeFileSync(path, sql.join('\n'));
    wrangler(['--file', path]);
  }
  console.log(JSON.stringify({ assigned: sql.length, distribution: counts }, null, 2));
} finally {
  rmSync(dir, { recursive: true, force: true });
}
