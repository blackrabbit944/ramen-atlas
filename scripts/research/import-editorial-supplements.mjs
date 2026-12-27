import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { openResearch, addCapture } from './database.mjs';
const root = '.wrangler/research/editorial',
  db = openResearch();
for (const f of readdirSync(root + '/supplements').filter((f) => f.endsWith('.json'))) {
  const s = JSON.parse(readFileSync(root + '/supplements/' + f));
  const cid = addCapture(db, {
    ...s,
    provider: 'direct-http-editorial',
    content_kind: 'page_text',
    rank: 0,
    raw_file: root + '/supplements/' + f,
  });
  const path = root + '/' + s.shop_id + '.evidence.json';
  const ev = JSON.parse(readFileSync(path));
  let old = ev.sources.find((x) => x.url === s.url);
  if (old) Object.assign(old, { text: s.text, capture_id: cid });
  else
    ev.sources.push({
      source_id: 'S' + (ev.sources.length + 1),
      url: s.url,
      title: s.title,
      text: s.text.slice(0, 30000),
      capture_id: cid,
      retrieved_at: s.retrieved_at,
    });
  writeFileSync(path, JSON.stringify(ev, null, 2) + '\n', { mode: 0o600 });
}
db.close();
console.log('Supplemental source archives imported.');
