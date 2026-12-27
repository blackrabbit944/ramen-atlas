import { writeFileSync } from 'node:fs';
import { openResearch, researchStats } from './database.mjs';
const db = openResearch();
const stats = researchStats(db);
const rows = db
  .prepare(
    `SELECT r.id,r.name_ja,r.priority,
  (SELECT COUNT(*) FROM shop_sources s WHERE s.shop_id=r.id) source_count,
  (SELECT COUNT(DISTINCT s.url) FROM shop_sources s JOIN captures c USING(url)
    WHERE s.shop_id=r.id AND s.review_status NOT LIKE 'rejected%' AND c.content_kind='page_text' AND length(c.body)>200) page_count,
  (SELECT COUNT(DISTINCT s.url) FROM shop_sources s JOIN fetch_jobs j USING(url)
    WHERE s.shop_id=r.id AND j.status='failed') failed_pages
  FROM research_shops r ORDER BY priority,r.id`,
  )
  .all();
const images = db.prepare("SELECT 1 FROM sqlite_master WHERE name='image_candidates'").get()
  ? db.prepare('SELECT status,COUNT(*) n FROM image_candidates GROUP BY status').all()
  : [];
const now = new Date().toISOString();
const pageCount = db
  .prepare("SELECT COUNT(DISTINCT url) n FROM captures WHERE content_kind='page_text'")
  .get().n;
const imageFiles = images.length
  ? db
      .prepare(
        "SELECT COUNT(DISTINCT local_path) n FROM image_candidates WHERE status='downloaded'",
      )
      .get().n
  : 0;
const phase =
  stats.shops_with_sources === stats.shops &&
  !stats.fetch_jobs.some((j) => ['pending', 'scraping'].includes(j.status))
    ? 'first_pass_complete'
    : 'collection';
writeFileSync(
  'db/research-coverage.json',
  JSON.stringify(
    {
      generated_at: now,
      phase,
      stats,
      page_count: pageCount,
      image_files: imageFiles,
      images,
      shops: rows,
    },
    null,
    2,
  ) + '\n',
);
const noPages = rows.filter((r) => r.page_count === 0);
const published = db
  .prepare(
    "SELECT id,name_ja FROM research_shops WHERE publication_status='published' ORDER BY priority,id",
  )
  .all();
const identityPending = db
  .prepare(
    "SELECT id,name_ja FROM research_shops WHERE publication_status='identity_notice' ORDER BY id",
  )
  .all();
const unpublishedCount = stats.shops - published.length - identityPending.length;
const identitySection = identityPending.length
  ? `\n\n## 店铺身份待核实\n\n以下 ${identityPending.length} 条已上线待核实说明，未用同名异店补写，不计入完成介绍的数量：\n\n` +
    identityPending
      .map((s) => `- [${s.name_ja}](https://ramen.xiaofushi.com/zh/shops/${s.id})`)
      .join('\n')
  : '';
const report =
  `# 店铺资料采集进度\n\n更新于 ${now}。此报告统计采集覆盖，不代表内容已人工核实或已发布。\n\n` +
  `## 已发布内容\n\n完成介绍和阅读链接并上线：${published.length} 家（含早先的五感试点）。\n\n` +
  published
    .map((s) => `- [${s.name_ja}](https://ramen.xiaofushi.com/zh/shops/${s.id})`)
    .join('\n') +
  identitySection +
  `\n\n尚未发布介绍或待核实说明：${unpublishedCount} 条。采集完成与线上更新分别统计。\n\n## 采集覆盖\n\n` +
  `- 店铺总数：${stats.shops}\n- 已有来源链接：${stats.shops_with_sources} 家\n- 去重来源页面：${stats.sources}\n- 证据记录（含摘要与正文）：${stats.captures}\n- 已抓取正文页面：${pageCount}\n- 已有网页正文：${rows.filter((r) => r.page_count > 0).length} 家\n- 已归档图片文件（去重）：${imageFiles}\n- 封面候选图与来源页面的关联记录：${images.find((r) => r.status === 'downloaded')?.n || 0}\n\n` +
  `| 分组 | 总数 | 已有来源 | 已有正文 |\n| --- | ---: | ---: | ---: |\n` +
  stats.priorities
    .map(
      (p) =>
        `| ${['', '历史一星', '米其林推荐历史', '其他'][p.priority]} | ${p.total} | ${p.with_sources} | ${rows.filter((r) => r.priority === p.priority && r.page_count > 0).length} |`,
    )
    .join('\n') +
  '\n\n正文抓取状态：' +
  stats.fetch_jobs.map((j) => `${j.status} ${j.n}`).join('；') +
  '。\n\n' +
  '尚无正文的店铺：' +
  (noPages.length ? noPages.map((r) => r.name_ja + '（' + r.id + '）').join('、') : '无') +
  '。\n\n' +
  (unpublishedCount
    ? '下一步：继续核对分店、营业状态与菜单冲突，完成中文、翻译及上线验证。'
    : '本轮批量发布已完成。身份待核实记录须先确认具体店铺，再补充介绍与阅读链接。') +
  ' 已闭店店铺保留介绍、获奖历史与阅读链接，并显示已闭店标记。搜索摘要、网页正文、候选图与中文稿分别保存。\n';
writeFileSync('docs/research-progress.md', report);
console.log(JSON.stringify({ stats, images, shops_without_page_text: noPages.length }));
db.close();
