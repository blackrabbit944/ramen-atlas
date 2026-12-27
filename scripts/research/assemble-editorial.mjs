import {
  readFileSync,
  writeFileSync,
  existsSync,
  mkdirSync,
  copyFileSync,
  statSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import { openResearch } from './database.mjs';
import { validateGuide } from './guide-validation.mjs';
const group = process.argv[2] || 'important';
const root = '.wrangler/research/editorial';
const db = openResearch();
const shops = JSON.parse(readFileSync('db/seed-300.json'));
const previous = new Map(
  JSON.parse(readFileSync('.wrangler/research/backups/resources-before-full-editorial.json')).map(
    (s) => [s.shop_id, s],
  ),
);
const decisions = existsSync('db/research-image-decisions.json')
  ? JSON.parse(readFileSync('db/research-image-decisions.json'))
  : {};
const reused = new Set(
  db
    .prepare(
      "SELECT local_path FROM image_candidates WHERE status='downloaded' GROUP BY local_path HAVING COUNT(DISTINCT source_url)>4",
    )
    .all()
    .map((r) => r.local_path),
);
const historicalPhotos = JSON.parse(readFileSync('db/guides/historical-stars-images.json')).images;
const resources = {},
  shorts = {},
  provenance = {},
  images = [],
  blocked = [];
const q = (v) => "'" + v.replaceAll("'", "''") + "'";
mkdirSync('public/images/reading', { recursive: true });
for (const shop of shops) {
  const record = db.prepare('SELECT * FROM research_shops WHERE id=?').get(shop.id);
  if (
    record.publication_status === 'published' ||
    (group === 'important'
      ? record.priority > 2
      : group === 'other'
        ? record.priority !== 3
        : false)
  )
    continue;
  const id = shop.id;
  if (record.publication_status === 'identity_notice') {
    blocked.push({ id, reason: 'Identity verification pending; notice already published.' });
    continue;
  }
  try {
    const d = JSON.parse(readFileSync(`${root}/${id}.draft.json`)),
      audit = JSON.parse(readFileSync(`${root}/${id}.audit.json`)),
      tr = JSON.parse(readFileSync(`${root}/${id}.translations.json`)),
      evidence = JSON.parse(readFileSync(`${root}/${id}.evidence.json`));
    if (audit.verdict !== 'pass') throw Error('Audit not passed');
    if (!d.address?.trim()) throw Error('Missing verified address');
    if (tr.issues?.length)
      throw Error('Translation reports ambiguity: ' + JSON.stringify(tr.issues));
    const old = previous.get(id) || {};
    const row = {
      official_url: old.official_url || '',
      michelin_url: old.michelin_url || '',
      long_zh: d.long.zh,
    };
    const intro = { intro_zh: d.intro.zh };
    for (const lang of ['ja', 'zh-tw', 'ko', 'en']) {
      const text = tr.translations[lang];
      if (!text?.intro || !text.long) throw Error('Missing locale');
      row['long_' + lang.replace('-', '_')] = text.long;
      intro['intro_' + lang.replace('-', '_')] = text.intro;
    }
    const seen = new Set(),
      captureIds = [];
    const links = d.links.flatMap((l) => {
      const source = evidence.sources.find((s) => s.source_id === l.source_id);
      if (!source) throw Error('Untraceable link');
      if (seen.has(source.url)) return [];
      seen.add(source.url);
      captureIds.push(source.capture_id);
      const link = {
        url: source.url,
        kind: l.kind,
        publisher: l.publisher,
        language: l.language,
        title: { zh: l.title.zh },
        description: { zh: l.description.zh },
      };
      // A directory, retailer or syndicated release is useful reading, not the shop's website.
      if (
        link.kind === 'official' &&
        /(^|\.)(tabelog\.com|prtimes\.jp|infomart\.co\.jp|demae-can\.com|ubereats\.com|atpress\.ne\.jp|kouenji\.or\.jp|e-kamata\.jp|city\.tokyo-nakano\.lg\.jp|otemachi-financialcity\.jp|takumen\.com|tokyo-np\.co\.jp)$/.test(
          new URL(source.url).hostname,
        )
      )
        link.kind = 'guide';
      for (const lang of ['ja', 'zh-tw', 'ko', 'en']) {
        const item = tr.translations[lang].links.find((x) => x.source_id === l.source_id);
        if (!item) throw Error('Missing link translation');
        link.title[lang] = item.title;
        link.description[lang] = item.description;
      }
      let chosen = historicalPhotos.find(
        (p) => p.id === id && p.page_url === source.url && p.image,
      );
      if (chosen && !decisions[chosen.image.url]) link.image = chosen.image;
      if (!link.image) {
        const genericCoverHost = /(^|\.)(rtrp\.jp|sarah30\.com|x\.com|twitter\.com)$/.test(
          new URL(source.url).hostname,
        );
        const candidates = genericCoverHost
          ? []
          : db
              .prepare(
                "SELECT * FROM image_candidates WHERE source_url=? AND status='downloaded' ORDER BY width*height DESC",
              )
              .all(source.url);
        for (const img of candidates) {
          if (
            img.width < 240 ||
            img.height < 160 ||
            img.width / img.height > 3.5 ||
            img.height / img.width > 3.5 ||
            reused.has(img.local_path) ||
            /logo|favicon|avatar|icon|noimage|no-image|ogp_default|default-og/i.test(
              img.image_url,
            ) ||
            decisions[img.image_url] ||
            !existsSync(img.local_path)
          )
            continue;
          if (statSync(img.local_path).size > 10 * 1024 * 1024) continue;
          const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[
            img.mime_type
          ];
          if (!ext) continue;
          const filename =
            'research-' +
            createHash('sha256').update(img.image_url).digest('hex').slice(0, 20) +
            '.' +
            ext;
          const url = '/images/reading/' + filename;
          if (decisions[url]) continue;
          copyFileSync(img.local_path, 'public' + url);
          link.image = { url, source_url: source.url, width: img.width, height: img.height };
          images.push({
            shop_id: id,
            source_id: l.source_id,
            publisher: l.publisher,
            source_url: source.url,
            image_url: img.image_url,
            asset: url,
          });
          break;
        }
      } else
        images.push({
          shop_id: id,
          source_id: l.source_id,
          publisher: l.publisher,
          source_url: source.url,
          asset: link.image.url,
        });
      if (link.kind === 'official' && !row.official_url) row.official_url = link.url;
      if (new URL(link.url).hostname === 'guide.michelin.com') row.michelin_url = link.url;
      return [link];
    });
    const oldGuide = old.guide_json ? JSON.parse(old.guide_json) : {};
    row.guide = validateGuide({
      ...oldGuide,
      checked_at: d.checked_at || '2026-12-26',
      address: d.address,
      links,
    });
    const factsPath = `${root}/${id}.facts.json`;
    const operation = existsSync(factsPath) ? JSON.parse(readFileSync(factsPath)).operation : null;
    let status = shop.history_status || '';
    if (
      operation?.status === 'closed' ||
      /已闭店|已经闭店|已于.{0,40}(闭店|结束营业)|已结束营业|已永久关闭/.test(
        d.intro.zh + '\n' + d.long.zh.slice(0, 160),
      )
    )
      status = 'closed';
    if (['hakodate-shio-ramen-goryokaku', 'ramen-sugimoto'].includes(id)) status = 'relocated';
    if (id === 'bum-bun-blau-cafe') status = 'closed';
    if (id === 'neiroya') status = 'relocated';
    if (['closed', 'relocated', 'uncertain'].includes(d.operation_status))
      status = d.operation_status;
    shorts[id] = { ...intro, history_status: status };
    resources[id] = row;
    provenance[id] = {
      author: d.author,
      checked_at: row.guide.checked_at,
      address_source_id: d.address_source_id,
      capture_ids: captureIds,
      audit,
      translation_model: 'Gemini 3.8 Flash',
      history_status: status,
    };
    const now = new Date().toISOString();
    for (const lang of ['zh', 'ja', 'zh-tw', 'ko', 'en']) {
      const content = lang === 'zh' ? d : tr.translations[lang];
      db.prepare(
        'INSERT INTO drafts VALUES(?,?,?,?,?,?,?) ON CONFLICT(shop_id,language) DO UPDATE SET author=excluded.author,status=excluded.status,content_json=excluded.content_json,source_capture_ids_json=excluded.source_capture_ids_json,updated_at=excluded.updated_at',
      ).run(
        id,
        lang,
        lang === 'zh' ? d.author : 'Gemini 3.8 Flash',
        'reviewed',
        JSON.stringify(content),
        JSON.stringify(captureIds),
        now,
      );
    }
    db.prepare("UPDATE research_shops SET chinese_status='reviewed' WHERE id=?").run(id);
  } catch (e) {
    blocked.push({ id, reason: String(e.message) });
  }
}
for (const [suffix, data] of [
  ['', resources],
  ['-shorts', shorts],
  ['-provenance', provenance],
  ['-images', images],
  ['-blocked', blocked],
])
  writeFileSync(`db/guides/enriched-${group}${suffix}.json`, JSON.stringify(data, null, 2) + '\n');
const sql = Object.entries(shorts)
  .map(
    ([id, row]) =>
      'UPDATE shops SET ' +
      Object.entries(row)
        .map(([k, v]) => k + '=' + q(v))
        .join(',') +
      ' WHERE id=' +
      q(id) +
      ';',
  )
  .join('\n');
writeFileSync(`${root}/enriched-${group}-shorts.sql`, sql + '\n', { mode: 0o600 });
console.log(
  JSON.stringify({ group, ready: Object.keys(resources).length, images: images.length, blocked }),
);
db.close();
