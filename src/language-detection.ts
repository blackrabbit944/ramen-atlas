import type { Lang } from './i18n';

// Honor the primary browser language. An unsupported primary language falls
// back to Japanese, even when a supported secondary language is also listed.
export function languageForTag(tag: string | null | undefined): Lang {
  if (!tag) return 'ja';
  try {
    const locale = new Intl.Locale(tag.trim());
    if (locale.language === 'zh') {
      if (locale.script === 'Hant') return 'zh-tw';
      if (locale.script === 'Hans') return 'zh';
      return ['TW', 'HK', 'MO'].includes(locale.region || '') ? 'zh-tw' : 'zh';
    }
    if (locale.language === 'en' || locale.language === 'ja' || locale.language === 'ko')
      return locale.language;
  } catch {
    // Missing, wildcard or malformed language tags use the same fallback.
  }
  return 'ja';
}

export function languageFromAcceptLanguage(header: string | null): Lang {
  const preferences = (header || '')
    .split(',')
    .map((entry) => {
      const match = entry.trim().match(/^([^;]+?)(?:;\s*q=(0(?:\.\d{0,3})?|1(?:\.0{0,3})?))?$/i);
      return match
        ? { tag: match[1].trim(), quality: match[2] === undefined ? 1 : Number(match[2]) }
        : null;
    })
    .filter(
      (entry): entry is { tag: string; quality: number } => entry !== null && entry.quality > 0,
    )
    .sort((a, b) => b.quality - a.quality);
  return languageForTag(preferences[0]?.tag);
}
