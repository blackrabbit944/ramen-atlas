import { spawnSync } from 'node:child_process';

// Reproduce the reviewed site locally without provider keys or remote writes.
const imports = [
  ['youtube', 'db/youtube-localized.json'],
  ...['enriched-important', 'enriched-other', 'japanese-ramen-gokan', 'ginza-hachigou'].flatMap(
    (name) => ['intros', 'guide'].map((kind) => [kind, `db/guides/${name}.json`]),
  ),
];
for (const [kind, file] of imports) {
  const result = spawnSync(
    process.execPath,
    ['scripts/import-resources.mjs', kind, file, '--local'],
    { stdio: 'inherit' },
  );
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
