import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
const [file] = process.argv.slice(2);
if (!file || process.argv.length !== 3)
  throw new Error(
    'Usage: node scripts/research/prepare-translation.mjs REVIEWED_CHINESE_DRAFT.json',
  );
const draft = JSON.parse(readFileSync(file, 'utf8'));
const known = new Set(
  JSON.parse(readFileSync(new URL('../../db/seed-300.json', import.meta.url), 'utf8')).map(
    (s) => s.id,
  ),
);
if (!known.has(draft.shop_id)) throw new Error('Unknown shop ID');
if (
  draft.status !== 'reviewed' ||
  !draft.shop_id ||
  !draft.intro?.zh?.trim() ||
  !draft.long?.zh?.trim()
)
  throw new Error('A fact-checked Chinese draft is required before translation');
if (!Array.isArray(draft.links) || !draft.links.length)
  throw new Error('Chinese source links are required');
const ids = new Set();
for (const l of draft.links) {
  if (!l.source_id || ids.has(l.source_id) || !l.title?.zh?.trim() || !l.description?.zh?.trim())
    throw new Error('Every Chinese link needs a unique source_id, title and description');
  ids.add(l.source_id);
}
const payload = {
  shop_id: draft.shop_id,
  intro: draft.intro.zh,
  long: draft.long.zh,
  names: draft.names || {},
  links: draft.links.map((l) => ({
    source_id: l.source_id,
    title: l.title.zh,
    description: l.description.zh,
  })),
};
const template = readFileSync(
  new URL('../../docs/prompts/shop-translation.md', import.meta.url),
  'utf8',
);
const request = {
  model: 'gemini-3.8-flash',
  store: false,
  input: template.replace('{{CHINESE_DRAFT_JSON}}', () => JSON.stringify(payload, null, 2)),
  generation_config: { thinking_level: 'low', max_output_tokens: 12000 },
};
const target = resolve('.wrangler/research/translations');
mkdirSync(target, { recursive: true, mode: 0o700 });
writeFileSync(`${target}/${draft.shop_id}.request.json`, JSON.stringify(request, null, 2) + '\n', {
  mode: 0o600,
});
console.log(
  `Prepared Gemini 3.8 Flash translation request for ${draft.shop_id}. No API call made.`,
);
