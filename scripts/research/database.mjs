import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, existsSync, chmodSync } from 'node:fs';
import { publicUrl } from './providers.mjs';

export function openResearch(path = 'db/research.sqlite') {
  const db = new DatabaseSync(path);
  if (path !== ':memory:') chmodSync(path, 0o600);
  db.exec(`PRAGMA foreign_keys=ON; PRAGMA busy_timeout=10000; PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS research_shops (
      id TEXT PRIMARY KEY, name_ja TEXT NOT NULL, priority INTEGER NOT NULL,
      chinese_author TEXT NOT NULL, chinese_status TEXT NOT NULL DEFAULT 'pending',
      translation_model TEXT NOT NULL DEFAULT 'gemini-3.8-flash',
      publication_status TEXT NOT NULL DEFAULT 'unpublished'
    );
    CREATE TABLE IF NOT EXISTS sources (
      url TEXT PRIMARY KEY, title TEXT NOT NULL DEFAULT '',
      first_seen_at TEXT NOT NULL, last_seen_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS shop_sources (
      shop_id TEXT NOT NULL REFERENCES research_shops(id),
      url TEXT NOT NULL REFERENCES sources(url),
      discovery_rank INTEGER NOT NULL DEFAULT 999,
      review_status TEXT NOT NULL DEFAULT 'unreviewed',
      PRIMARY KEY(shop_id,url)
    );
    CREATE TABLE IF NOT EXISTS captures (
      id TEXT PRIMARY KEY, url TEXT NOT NULL REFERENCES sources(url),
      provider TEXT NOT NULL, content_kind TEXT NOT NULL,
      retrieved_at TEXT NOT NULL, published_at TEXT,
      body TEXT NOT NULL, truncated INTEGER NOT NULL DEFAULT 0,
      raw_file TEXT NOT NULL DEFAULT '', metadata_json TEXT NOT NULL DEFAULT '{}'
    );
    CREATE INDEX IF NOT EXISTS captures_url ON captures(url,content_kind);
    CREATE TABLE IF NOT EXISTS fetch_jobs (
      url TEXT PRIMARY KEY REFERENCES sources(url), priority INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending', batch_id TEXT,
      attempts INTEGER NOT NULL DEFAULT 0, error TEXT,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS batches (
      id TEXT PRIMARY KEY, provider TEXT NOT NULL, status TEXT NOT NULL,
      urls_json TEXT NOT NULL, created_at TEXT NOT NULL,
      completed_at TEXT, credits_used REAL, raw_file TEXT
    );
    CREATE TABLE IF NOT EXISTS drafts (
      shop_id TEXT NOT NULL REFERENCES research_shops(id), language TEXT NOT NULL,
      author TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'draft',
      content_json TEXT NOT NULL, source_capture_ids_json TEXT NOT NULL,
      updated_at TEXT NOT NULL, PRIMARY KEY(shop_id,language)
    );`);
  return db;
}

export function seedResearch(db, queue) {
  const put =
    db.prepare(`INSERT INTO research_shops(id,name_ja,priority,chinese_author,publication_status)
    VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name_ja=excluded.name_ja,
    priority=excluded.priority,chinese_author=excluded.chinese_author`);
  for (const s of queue.shops)
    put.run(
      s.id,
      s.name_ja,
      s.priority,
      s.author,
      s.status === 'published' ? 'published' : 'unpublished',
    );
}

export function addCapture(
  db,
  {
    shop_id,
    url,
    title = '',
    provider,
    content_kind,
    retrieved_at,
    published_at = null,
    text = '',
    truncated = false,
    raw_file = '',
    metadata = {},
    rank = 999,
  },
) {
  url = publicUrl(url);
  const now = retrieved_at || new Date().toISOString();
  db.prepare(
    `INSERT INTO sources VALUES(?,?,?,?) ON CONFLICT(url) DO UPDATE SET
    title=CASE WHEN excluded.title<>'' THEN excluded.title ELSE sources.title END,
    last_seen_at=MAX(sources.last_seen_at,excluded.last_seen_at)`,
  ).run(url, title, now, now);
  if (shop_id)
    db.prepare(
      `INSERT INTO shop_sources(shop_id,url,discovery_rank) VALUES(?,?,?)
    ON CONFLICT(shop_id,url) DO UPDATE SET discovery_rank=MIN(shop_sources.discovery_rank,excluded.discovery_rank)`,
    ).run(shop_id, url, rank);
  const id = createHash('sha256')
    .update(JSON.stringify([url, provider, content_kind, now, text]))
    .digest('hex');
  db.prepare(
    `INSERT INTO captures VALUES(?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET metadata_json=json_patch(captures.metadata_json,excluded.metadata_json)`,
  ).run(
    id,
    url,
    provider,
    content_kind,
    now,
    published_at,
    text,
    truncated ? 1 : 0,
    raw_file,
    JSON.stringify(metadata),
  );
  return id;
}

export function ingestReport(db, report, file) {
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const r of report.reports || [])
      for (const [i, s] of (r.results || []).entries())
        addCapture(db, {
          ...s,
          shop_id: r.shop_id,
          provider: r.provider,
          retrieved_at: r.retrieved_at,
          raw_file: file,
          rank: i + 1,
          metadata: {
            query: r.query || null,
            requested_url: r.requested_url || null,
            language_hint: r.language_hint || null,
            reported_usage: r.reported_usage || null,
          },
        });
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

export function ingestArchives(db, directory = '.wrangler/research/enrichment') {
  for (const name of readdirSync(directory).filter((n) => /-(search|fetch-\d+)\.json$/.test(n))) {
    const path = `${directory}/${name}`;
    ingestReport(db, JSON.parse(readFileSync(path, 'utf8')), path);
  }
  const pages = `${directory}/pages`;
  if (existsSync(pages))
    for (const name of readdirSync(pages).filter((n) => n.endsWith('.json'))) {
      const file = `${pages}/${name}`;
      const page = JSON.parse(readFileSync(file, 'utf8'));
      const bodyFile = file.replace(/\.json$/, '.txt');
      if (page.http_status !== 200 || !page.shop_id || !existsSync(bodyFile)) continue;
      const body = readFileSync(bodyFile, 'utf8');
      addCapture(db, {
        shop_id: page.shop_id,
        url: page.url,
        title: page.title,
        provider: 'direct-http',
        content_kind: body.length > 200 ? 'page_text' : 'fetch_error',
        retrieved_at: '2026-12-26',
        text: body,
        raw_file: file.replace(/\.json$/, '.html'),
        metadata: page,
      });
    }
  const gokan = 'db/guides/japanese-ramen-gokan-evidence.json';
  if (existsSync(gokan)) {
    const data = JSON.parse(readFileSync(gokan, 'utf8'));
    for (const s of data.sources)
      addCapture(db, {
        ...s,
        shop_id: 'japanese-ramen-gokan',
        provider: 'editorial',
        retrieved_at: s.retrieved_at || data.checked_at,
        raw_file: gokan,
      });
  }
  const decisions = 'db/research-source-decisions.json';
  if (existsSync(decisions)) {
    const data = JSON.parse(readFileSync(decisions, 'utf8'));
    for (const row of data.added || [])
      addCapture(db, {
        shop_id: row.shop_id,
        url: row.url,
        title: row.title,
        text: row.note,
        provider: 'web-search',
        content_kind: 'search_excerpt',
        retrieved_at: row.retrieved_at,
        raw_file: decisions,
        rank: 1,
      });
    for (const row of data.rejected || [])
      db.prepare('UPDATE shop_sources SET review_status=? WHERE shop_id=? AND url=?').run(
        row.review_status,
        row.shop_id,
        row.url,
      );
  }
}

export function researchStats(db) {
  return {
    shops: db.prepare('SELECT COUNT(*) n FROM research_shops').get().n,
    shops_with_sources: db.prepare('SELECT COUNT(DISTINCT shop_id) n FROM shop_sources').get().n,
    sources: db.prepare('SELECT COUNT(*) n FROM sources').get().n,
    captures: db.prepare('SELECT COUNT(*) n FROM captures').get().n,
    shops_with_page_text: db
      .prepare(
        `SELECT COUNT(DISTINCT s.shop_id) n FROM shop_sources s
      JOIN captures c USING(url) WHERE s.review_status NOT LIKE 'rejected%'
      AND c.content_kind IN ('page_text','verified_fact_notes') AND length(c.body)>100`,
      )
      .get().n,
    fetch_jobs: db.prepare('SELECT status,COUNT(*) n FROM fetch_jobs GROUP BY status').all(),
    priorities: db
      .prepare(
        `SELECT priority,COUNT(*) total,
      SUM(EXISTS(SELECT 1 FROM shop_sources s WHERE s.shop_id=r.id)) with_sources
      FROM research_shops r GROUP BY priority`,
      )
      .all(),
  };
}
