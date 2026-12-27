import type { Lang } from './i18n';
import type { ShopGuide } from './types';

type ReadingLink = NonNullable<ShopGuide['links']>[number];
type LegacyLink = Omit<ReadingLink, 'title' | 'language'> & {
  title: ReadingLink['title'] | string;
  language?: string;
};

// Preserve the source's original headline; do not invent a translation or language.
export function sourceTitle(title: string): Record<Lang, string> {
  return { ja: title, zh: title, 'zh-tw': title, ko: title, en: title };
}

export function normalizeShopGuide(
  guide: Omit<ShopGuide, 'links'> & { links?: LegacyLink[] },
): ShopGuide {
  const { links, ...fields } = guide;
  return {
    ...fields,
    ...(links && {
      links: links.map((link) => ({
        ...link,
        title: typeof link.title === 'string' ? sourceTitle(link.title) : link.title,
        language: typeof link.language === 'string' ? link.language : '',
      })),
    }),
  };
}
