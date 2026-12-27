import { readFileSync, writeFileSync } from 'node:fs';
import { parseEnv, isDeepStrictEqual } from 'node:util';
import { spawnSync } from 'node:child_process';
import { openResearch } from './database.mjs';
const group = process.argv[2];
if (!['important', 'other'].includes(group)) throw Error('Specify important or other');
const file = `db/guides/enriched-${group}.json`;
const resources = JSON.parse(readFileSync(file)),
  shorts = JSON.parse(readFileSync(`db/guides/enriched-${group}-shorts.json`));
const ids = Object.keys(resources);
if (!ids.length) throw Error('No completed shops to publish');
const c = parseEnv(readFileSync('.env.deploy', 'utf8'));
const env = {
  ...process.env,
  CLOUDFLARE_API_TOKEN: c.CLOUDFLARE_API_TOKEN,
  CLOUDFLARE_ACCOUNT_ID: c.CLOUDFLARE_ACCOUNT_ID,
  WRANGLER_HIDE_BANNER: 'true',
};
function run(command, args) {
  const r = spawnSync(command, args, { env, stdio: 'inherit' });
  if (r.status !== 0) throw Error('Command failed: ' + command + ' ' + args.join(' '));
}
for (const kind of ['intros', 'guide'])
  run('node', ['scripts/import-resources.mjs', kind, file, '--validate']);
run('npm', ['run', 'deploy']);
for (const mode of ['--local', '--remote']) {
  for (const kind of ['intros', 'guide'])
    run('node', ['scripts/import-resources.mjs', kind, file, mode]);
  run('npx', [
    '--no-install',
    'wrangler',
    'd1',
    'execute',
    'ramen-atlas',
    mode,
    '--file',
    `.wrangler/research/editorial/enriched-${group}-shorts.sql`,
    '--yes',
  ]);
}
const original = new Map(
  JSON.parse(readFileSync('.wrangler/research/backups/resources-before-full-editorial.json')).map(
    (r) => [r.shop_id, r],
  ),
);
let next = 0;
const verified = [],
  failed = [];
async function check() {
  while (next < ids.length) {
    const id = ids[next++];
    try {
      const r = await fetch('https://ramen.xiaofushi.com/api/shops/' + id, {
        signal: AbortSignal.timeout(30000),
      });
      if (!r.ok) throw Error('HTTP ' + r.status);
      const live = await r.json();
      for (const lang of ['zh', 'ja', 'zh_tw', 'ko', 'en'])
        if (
          live.resources['long_' + lang] !== resources[id]['long_' + lang] ||
          live.shop['intro_' + lang] !== shorts[id]['intro_' + lang]
        )
          throw Error('Text mismatch ' + lang);
      if (!isDeepStrictEqual(live.resources.guide, resources[id].guide))
        throw Error('Guide mismatch');
      if (live.shop.history_status !== shorts[id].history_status) throw Error('Status mismatch');
      if (
        original.has(id) &&
        !isDeepStrictEqual(live.resources.videos, JSON.parse(original.get(id).youtube_json))
      )
        throw Error('Existing videos changed');
      verified.push(id);
    } catch (e) {
      failed.push({ id, error: String(e.message) });
    }
  }
}
await Promise.all(Array.from({ length: 6 }, check));
writeFileSync(
  `.wrangler/research/editorial/published-${group}-verification.json`,
  JSON.stringify({ at: new Date().toISOString(), verified, failed }, null, 2) + '\n',
  { mode: 0o600 },
);
if (failed.length) throw Error('Live verification failures: ' + JSON.stringify(failed));
const db = openResearch(),
  queue = JSON.parse(readFileSync('db/research-queue.json'));
for (const id of verified) {
  db.prepare("UPDATE research_shops SET publication_status='published' WHERE id=?").run(id);
  const q = queue.shops.find((s) => s.id === id);
  Object.assign(q, {
    status: 'published',
    chinese_status: 'reviewed',
    translation_status: 'reviewed',
    published_at: new Date().toISOString(),
    published_url: 'https://ramen.xiaofushi.com/zh/shops/' + id,
  });
}
writeFileSync('db/research-queue.json', JSON.stringify(queue, null, 2) + '\n');
for (const path of ['db/seed-300.json', 'db/seed.json']) {
  const data = JSON.parse(readFileSync(path));
  for (const s of data) if (shorts[s.id]) Object.assign(s, shorts[s.id]);
  writeFileSync(path, JSON.stringify(data, null, 2) + '\n');
}
db.close();
run('node', ['scripts/research/report.mjs']);
console.log('PUBLISHED_AND_VERIFIED', group, verified.length);
