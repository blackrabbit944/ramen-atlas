import { readFileSync, mkdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve, join } from 'node:path';
import { spawnSync } from 'node:child_process';

const [mode, directory] = process.argv.slice(2);
if (!['download', 'upload', 'upload-local', 'verify'].includes(mode) || !directory)
  throw new Error(
    'Usage: node scripts/sync-shop-photos.mjs download|upload|upload-local|verify <directory>',
  );
const manifest = JSON.parse(readFileSync(new URL('../db/photo-sources.json', import.meta.url)));
const root = resolve(directory);
const run = (command, args) => {
  const r = spawnSync(command, args, { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`${command} failed: ${r.stderr || r.stdout}`);
};
let bytes = 0;
for (const photo of manifest.photos) {
  if (!/^shops\/[a-z]+\/[A-Za-z0-9_-]+\.jpg$/.test(photo.key))
    throw new Error('Invalid object key');
  const path = join(root, photo.key);
  if (mode === 'download') {
    const url = new URL(photo.download_url);
    if (
      !['images.unsplash.com', 'images.pexels.com'].includes(url.hostname) ||
      url.protocol !== 'https:'
    )
      throw new Error('Unexpected source host');
    mkdirSync(resolve(path, '..'), { recursive: true });
    run('curl', [
      '--fail',
      '--location',
      '--silent',
      '--show-error',
      '--retry',
      '2',
      '--max-time',
      '60',
      photo.download_url,
      '--output',
      path,
    ]);
  }
  const data = readFileSync(path);
  if (
    createHash('sha256').update(data).digest('hex') !== photo.sha256 ||
    statSync(path).size !== photo.bytes
  )
    throw new Error(`Photo changed; review source before updating manifest: ${photo.id}`);
  if (mode.startsWith('upload')) {
    run('npx', [
      '--no-install',
      'wrangler',
      'r2',
      'object',
      'put',
      `ramen-atlas-photos/${photo.key}`,
      '--file',
      path,
      '--content-type',
      'image/jpeg',
      '--cache-control',
      'public, max-age=31536000, immutable',
      mode === 'upload' ? '--remote' : '--local',
    ]);
  }
  bytes += data.length;
  console.log(`${mode}: ${photo.key} (${data.length} bytes)`);
}
console.log(
  `${manifest.photos.length} photos, ${bytes} bytes (${(bytes / 1024 / 1024).toFixed(2)} MiB).`,
);
