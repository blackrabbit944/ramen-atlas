import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  openResearch,
  seedResearch,
  ingestReport,
  addCapture,
  researchStats,
} from './database.mjs';
import { planFetches, sourceScore } from './fetch-plan.mjs';

test('archives are idempotent; search excerpts never count as page text or reviewed copy', () => {
  const db = openResearch(':memory:');
  seedResearch(db, {
    shops: [{ id: 'shop', name_ja: '店', priority: 1, author: 'ChatGPT', status: 'pending' }],
  });
  const report = {
    reports: [
      {
        shop_id: 'shop',
        provider: 'tavily',
        retrieved_at: '2026-12-26T10:00:00Z',
        results: [
          {
            url: 'https://example.com/shop',
            title: '店',
            text: 'A'.repeat(400),
            content_kind: 'search_excerpt',
          },
        ],
      },
    ],
  };
  ingestReport(db, report, 'archive.json');
  ingestReport(db, report, 'archive.json');
  assert.equal(researchStats(db).captures, 1);
  assert.equal(researchStats(db).shops_with_page_text, 0);
  assert.equal(
    db.prepare('SELECT review_status FROM shop_sources').get().review_status,
    'unreviewed',
  );
  assert.equal(
    db.prepare('SELECT chinese_status FROM research_shops').get().chinese_status,
    'pending',
  );
  addCapture(db, {
    url: 'https://example.com/shop',
    provider: 'firecrawl',
    content_kind: 'page_text',
    text: 'B'.repeat(400),
    retrieved_at: '2026-12-26T11:00:00Z',
  });
  assert.equal(researchStats(db).shops_with_page_text, 1);
  assert.equal(researchStats(db).captures, 2);
  db.close();
});

test('capture failure rolls back the whole archive import', () => {
  const db = openResearch(':memory:');
  assert.throws(
    () =>
      ingestReport(
        db,
        {
          reports: [
            {
              shop_id: 'missing',
              provider: 'tavily',
              results: [
                {
                  url: 'https://example.com/shop',
                  content_kind: 'search_excerpt',
                  text: 'Test',
                },
              ],
            },
          ],
        },
        'archive.json',
      ),
    /FOREIGN KEY/,
  );
  assert.equal(researchStats(db).sources, 0);
  db.close();
});

test('fetch plan preserves completed work and excludes social media and category pages', () => {
  const db = openResearch(':memory:');
  seedResearch(db, {
    shops: [{ id: 'shop', name_ja: '店', priority: 2, author: 'ChatGPT', status: 'pending' }],
  });
  const urls = [
    'https://example.com/official',
    'https://example.net/review',
    'https://x.com/shop',
    'https://guide.michelin.com/jp/ja/restaurants',
  ];
  for (const [i, url] of urls.entries())
    addCapture(db, {
      shop_id: 'shop',
      url,
      title: i === 0 ? '公式' : 'Review',
      provider: 'tavily',
      content_kind: 'search_excerpt',
      text: 'Excerpt',
      rank: i + 1,
    });
  planFetches(db);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM fetch_jobs').get().n, 2);
  db.prepare("UPDATE fetch_jobs SET status='completed' WHERE url=?").run(urls[0]);
  planFetches(db);
  assert.equal(
    db.prepare('SELECT status FROM fetch_jobs WHERE url=?').get(urls[0]).status,
    'completed',
  );
  assert.equal(db.prepare('SELECT COUNT(*) n FROM fetch_jobs').get().n, 2);
  assert.ok(sourceScore({ url: urls[2], title: '公式', discovery_rank: 1 }) < 0);
  db.close();
});

test('a failed page remains recorded while another source is queued', () => {
  const db = openResearch(':memory:');
  seedResearch(db, {
    shops: [{ id: 'shop', name_ja: '店', priority: 1, author: 'ChatGPT', status: 'pending' }],
  });
  for (let i = 0; i < 5; i++)
    addCapture(db, {
      shop_id: 'shop',
      url: `https://source${i}.com/review`,
      title: 'Review',
      provider: 'tavily',
      content_kind: 'search_excerpt',
      text: 'Excerpt',
      rank: i + 1,
    });
  planFetches(db);
  db.exec("UPDATE fetch_jobs SET status='failed',error='HTTP 403'");
  planFetches(db);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM fetch_jobs WHERE status='failed'").get().n, 4);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM fetch_jobs WHERE status='pending'").get().n, 1);
  db.close();
});

test('rejected search matches stay archived but cannot supply shop evidence or new jobs', () => {
  const db = openResearch(':memory:');
  seedResearch(db, {
    shops: [{ id: 'shop', name_ja: '店', priority: 3, author: 'assisted', status: 'pending' }],
  });
  addCapture(db, {
    shop_id: 'shop',
    url: 'https://example.com/wrong-mall',
    title: '公式',
    provider: 'direct-http',
    content_kind: 'page_text',
    text: 'Unrelated mall information. '.repeat(20),
  });
  db.exec("UPDATE shop_sources SET review_status='rejected_unrelated'");
  planFetches(db);
  assert.equal(researchStats(db).captures, 1);
  assert.equal(researchStats(db).shops_with_page_text, 0);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM fetch_jobs').get().n, 0);
  db.close();
});
