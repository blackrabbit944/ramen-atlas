import { readFileSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { openResearch } from './database.mjs';

const args = process.argv.slice(2);
const shopIndex = args.indexOf('--shop');
const evidenceIndex = args.indexOf('--evidence');
if (shopIndex < 0 || (evidenceIndex >= 0 ? args.length !== 4 : args.length !== 2))
  throw new Error(
    'Usage: npm run research:draft -- --shop SHOP_ID [--evidence RUN_OR_EVIDENCE.json]; default: project research database',
  );
const id = args[shopIndex + 1];
const shop = JSON.parse(readFileSync(new URL('../../db/seed-300.json', import.meta.url))).find(
  (shop) => shop.id === id,
);
if (!shop) throw new Error('Unknown shop ID');
let data;
if (evidenceIndex >= 0) {
  data = JSON.parse(readFileSync(resolve(args[evidenceIndex + 1]), 'utf8'));
} else {
  const db = openResearch();
  const rows = db
    .prepare(
      `SELECT s.url,s.title,c.id capture_id,c.body text,c.provider,
    c.published_at,c.retrieved_at,c.content_kind,c.truncated
    FROM shop_sources ss JOIN sources s USING(url) JOIN captures c USING(url)
    WHERE ss.shop_id=? AND ss.review_status NOT LIKE 'rejected%'
    AND c.content_kind IN ('page_text','verified_fact_notes')
    ORDER BY CASE WHEN c.content_kind='verified_fact_notes' THEN 0 ELSE 1 END,
    c.retrieved_at DESC,ss.discovery_rank`,
    )
    .all(id);
  const byUrl = new Map();
  for (const row of rows) {
    if (!byUrl.has(row.url)) byUrl.set(row.url, { url: row.url, evidence: [] });
    byUrl.get(row.url).evidence.push(row);
  }
  data = { sources: [...byUrl.values()] };
  db.close();
}
if (!Array.isArray(data.sources) || !data.sources.length)
  throw new Error('Evidence requires a non-empty sources array');
const sources = data.sources.slice(0, 15).map((source, index) => {
  const url = new URL(source.url);
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password)
    throw new Error('Unsafe evidence URL');
  const evidence = source.evidence || [source];
  return {
    source_id: `S${index + 1}`,
    url: url.href,
    evidence: evidence.map((item) => ({
      title: item.title,
      capture_id: item.capture_id || null,
      text: String(item.text || '').slice(0, 8000),
      truncated_for_prompt: String(item.text || '').length > 8000 || Boolean(item.truncated),
      published_at: item.published_at || null,
      retrieved_at: item.retrieved_at || null,
      content_kind: item.content_kind || 'unclassified',
    })),
  };
});
const evidence = {
  shop: { id: shop.id, name_ja: shop.name_ja, area: shop.area },
  checked_at: data.checked_at || new Date().toISOString().slice(0, 10),
  sources,
  known_issues: existsSync('db/research-review-notes.json')
    ? JSON.parse(readFileSync('db/research-review-notes.json', 'utf8')).notes.filter(
        (n) => n.shop_id === id,
      )
    : [],
};
const template = readFileSync(
  new URL('../../docs/prompts/shop-introduction.md', import.meta.url),
  'utf8',
);
const target = resolve('.wrangler/research/drafts', `${id}.prompt.md`);
mkdirSync(dirname(target), { recursive: true });
writeFileSync(
  target,
  template.replace('{{EVIDENCE_JSON}}', () => JSON.stringify(evidence, null, 2)),
  { mode: 0o600 },
);
console.log(
  `Prepared ${sources.length} sources: ${target}\nNo model request made; no content published.`,
);
