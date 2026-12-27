import { readFileSync, writeFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { spawnSync } from 'node:child_process';
import { openResearch } from './database.mjs';
const file = 'db/guides/identity-pending.json',
  rows = JSON.parse(readFileSync(file));
const c = parseEnv(readFileSync('.env.deploy', 'utf8'));
const env = {
  ...process.env,
  CLOUDFLARE_API_TOKEN: c.CLOUDFLARE_API_TOKEN,
  CLOUDFLARE_ACCOUNT_ID: c.CLOUDFLARE_ACCOUNT_ID,
};
const q = (v) => "'" + v.replaceAll("'", "''") + "'";
const locales = ['zh', 'zh_tw', 'ja', 'ko', 'en'];
const sql = Object.entries(rows)
  .map(
    ([id, row]) =>
      `UPDATE shops SET history_status='uncertain',${locales.map((l) => 'intro_' + l + '=' + q(row['intro_' + l])).join(',')} WHERE id=${q(id)};`,
  )
  .join('\n');
const sqlFile = '.wrangler/research/editorial/identity-pending.sql';
writeFileSync(sqlFile, sql, { mode: 0o600 });
function run(cmd, args) {
  const r = spawnSync(cmd, args, { env, stdio: 'inherit' });
  if (r.status !== 0) throw Error('Pending-identity update failed');
}
run('node', ['scripts/import-resources.mjs', 'intros', file, '--validate']);
for (const mode of ['--local', '--remote']) {
  run('node', ['scripts/import-resources.mjs', 'intros', file, mode]);
  run('npx', [
    '--no-install',
    'wrangler',
    'd1',
    'execute',
    'ramen-atlas',
    mode,
    '--file',
    sqlFile,
    '--yes',
  ]);
}
for (const [id, row] of Object.entries(rows)) {
  const r = await fetch('https://ramen.xiaofushi.com/api/shops/' + id);
  if (!r.ok) throw Error('Pending identity verification HTTP ' + r.status);
  const live = await r.json();
  if (live.shop.history_status !== 'uncertain') throw Error('Pending identity status mismatch');
  for (const l of locales)
    if (
      live.shop['intro_' + l] !== row['intro_' + l] ||
      live.resources['long_' + l] !== row['long_' + l]
    )
      throw Error('Pending identity text mismatch');
}
for (const file of ['db/seed-300.json', 'db/seed.json']) {
  const seed = JSON.parse(readFileSync(file));
  for (const s of seed)
    if (rows[s.id]) {
      s.history_status = 'uncertain';
      for (const l of locales) s['intro_' + l] = rows[s.id]['intro_' + l];
    }
  writeFileSync(file, JSON.stringify(seed, null, 2) + '\n');
}
const db = openResearch(),
  queue = JSON.parse(readFileSync('db/research-queue.json'));
for (const id of Object.keys(rows)) {
  db.prepare(
    "UPDATE research_shops SET chinese_status='blocked_identity',publication_status='identity_notice' WHERE id=?",
  ).run(id);
  db.prepare(
    "UPDATE shop_sources SET review_status='rejected_identity_mismatch' WHERE shop_id=?",
  ).run(id);
  const entry = queue.shops.find((s) => s.id === id);
  Object.assign(entry, {
    status: 'blocked_identity',
    chinese_status: 'blocked_identity',
    reason:
      'No source matches both the original shop name and Higashi-Nakano location. Identity notice published; no unrelated shop details substituted.',
  });
}
writeFileSync('db/research-queue.json', JSON.stringify(queue, null, 2) + '\n');
db.close();
console.log('IDENTITY_NOTICE_PUBLISHED_AND_VERIFIED', Object.keys(rows).length);
