import catalog from '../db/transit/lines.json' with { type: 'json' };
import type { Lang } from './i18n';
import type { Shop } from './types';

export type RailLine = (typeof catalog)[number];
const priority = ['11302', '11312', '11313', '11332', '11321', '11333'];
const groups = ['jr', 'metro', 'toei', 'other'];
export const railLines = [...catalog].sort((a, b) => {
  const rank = (line: RailLine) =>
    priority.includes(line.id) ? priority.indexOf(line.id) : 20 + groups.indexOf(line.group) * 100;
  return rank(a) - rank(b) || a.id.localeCompare(b.id);
});
export const railLineById = new Map(railLines.map((line) => [line.id, line]));
export const railLineName = (line: RailLine, lang: Lang) =>
  lang === 'zh'
    ? line.name_zh
    : lang === 'zh-tw'
      ? line.name_zh_tw
      : lang === 'en' || lang === 'ko'
        ? line.name_en
        : line.name_ja;
export const servesLine = (shop: Pick<Shop, 'access'>, line: string) =>
  !line || Boolean(shop.access?.some((station) => station.line_ids.includes(line)));
