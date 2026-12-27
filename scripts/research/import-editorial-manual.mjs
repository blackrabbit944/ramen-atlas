import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
const root = '.wrangler/research/editorial';
for (const file of readdirSync(root + '/manual').filter((x) => x.endsWith('.json'))) {
  for (const [id, intro, long] of JSON.parse(readFileSync(root + '/manual/' + file))) {
    const path = root + '/' + id + '.draft.json';
    if (existsSync(path)) continue;
    const facts = JSON.parse(readFileSync(root + '/' + id + '.facts.json')),
      evidence = JSON.parse(readFileSync(root + '/' + id + '.evidence.json'));
    let links = facts.links;
    if (id === 'japanese-soba-noodles-tsuta')
      links = [
        ...links.filter((x) => x.source_id !== 'S6'),
        {
          source_id: 'S1',
          kind: 'review',
          publisher: '代々木上原グルメ',
          language: 'ja',
          title: '代代木上原本地探访：蔦的料理与空间',
          description:
            '2021—2022 年的本地介绍，了解当时的拉面搭配与店内设计；旧菜单不代表当前供应。',
        },
      ];
    if (id === 'bum-bun-blau-cafe')
      links = links.map((x) =>
        x.source_id === 'S2'
          ? {
              ...x,
              kind: 'guide',
              title: '供应商专访与旗之台店闭店注记',
              description:
                '了解料理与刨冰背后的用料思路；页面注明旗之台店于 2025 年 4 月 25 日闭店。',
            }
          : x,
      );
    links = links.map((l) => ({
      ...l,
      url: evidence.sources.find((s) => s.source_id === l.source_id).url,
      title: {
        zh: typeof l.title === 'string' ? l.title.replaceAll('中华荞麦', '中华拉面') : l.title.zh,
      },
      description: {
        zh:
          typeof l.description === 'string'
            ? l.description.replaceAll('中华荞麦', '中华拉面').replaceAll('中野本天', '中野本店')
            : l.description.zh,
      },
    }));
    const d = {
      shop_id: id,
      status: 'draft',
      author: 'ChatGPT',
      checked_at: evidence.checked_at,
      address: facts.address.replace(/[\u200b-\u200d\ufeff]/g, ''),
      address_source_id: facts.address_source_id,
      intro: { zh: intro },
      long: { zh: long },
      links,
      claims: [],
      needs_review: [],
    };
    writeFileSync(path, JSON.stringify(d, null, 2) + '\n', { mode: 0o600 });
    console.log('Saved ChatGPT Chinese:', id);
  }
}
