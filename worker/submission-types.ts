export interface SubmissionEnv {
  SUBMISSIONS_ENABLED?: string;
  SUBMISSIONS_DAILY_LIMIT?: string;
  SUBMISSIONS_USER_LIMIT?: string;
  SUBMISSIONS_MODEL?: string;
  SUBMISSIONS_EXA_KEY?: string;
  SUBMISSIONS_GEMINI_KEY?: string;
}
export type SubmissionStatus =
  'queued' | 'researching' | 'accepted' | 'duplicate' | 'needs_info' | 'not_found' | 'failed';
export interface SubmissionRow {
  id: string;
  user_id: string;
  request_id: string;
  description: string;
  name_hint: string;
  address_hint: string;
  source_url: string;
  photo_keys: string;
  language: string;
  status: SubmissionStatus;
  reason_code: string;
  result_json: string;
  shop_id: string | null;
  attempts: number;
  lease_token: string | null;
  lease_until: number | null;
  next_attempt_at: number;
  created_at: number;
  updated_at: number;
}
export interface Evidence {
  url: string;
  title: string;
  text: string;
  image?: string;
}
export interface Candidate {
  verdict: 'confirmed' | 'ambiguous' | 'not_found' | 'not_ramen' | 'not_tokyo' | 'closed';
  name_ja: string;
  address: string;
  area: string;
  station: string;
  soup_type: string;
  price_band: number | null;
  intro: Record<string, string>;
  evidence: { source_index: number; name_quote: string; address_quote: string }[];
  image_source_index: number | null;
  official_source_index: number | null;
}
export function submissionEnabled(env: SubmissionEnv) {
  return (
    env.SUBMISSIONS_ENABLED === 'true' &&
    Boolean(env.SUBMISSIONS_EXA_KEY && env.SUBMISSIONS_GEMINI_KEY && env.SUBMISSIONS_MODEL)
  );
}
export function boundedLimit(value: string | undefined, fallback: number, maximum: number) {
  const n = Number(value ?? fallback);
  return Number.isSafeInteger(n) && n >= 0 && n <= maximum ? n : fallback;
}
export const tokyoDay = (now = Date.now()) =>
  new Date(now + 9 * 3600_000).toISOString().slice(0, 10);
export const normalizeName = (value: string) =>
  value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]/gu, '');
export const normalizeAddress = (value: string) =>
  normalizeName(
    value
      .normalize('NFKC')
      .replace(/[一二三四五六七八九十百]+(?=丁目|番|号)/g, (digits) => {
        const numbers: Record<string, number> = {
          一: 1,
          二: 2,
          三: 3,
          四: 4,
          五: 5,
          六: 6,
          七: 7,
          八: 8,
          九: 9,
        };
        let total = 0,
          current = 0;
        for (const digit of digits) {
          if (digit === '十' || digit === '百') {
            total += (current || 1) * (digit === '十' ? 10 : 100);
            current = 0;
          } else current = numbers[digit];
        }
        return String(total + current);
      })
      .replace(/(?:〒\s*|^)\d{3}-?\d{4}\s*/g, '')
      .replace(/東京都|丁目|番地?|号/g, ''),
  );
// Only public HTTPS references. This helper never fetches user-supplied URLs.
export function referenceUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 2048) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
    const host = url.hostname.toLowerCase();
    if (
      !host.includes('.') ||
      /[:\[\]]/.test(host) ||
      /^\d+(\.\d+)*$/.test(host) ||
      /\.(local|localhost|internal|invalid|test|onion)$/.test(host)
    )
      return null;
    for (const k of url.searchParams.keys())
      if (/token|secret|password|api.?key|signature/i.test(k)) return null;
    url.hash = '';
    return url.href;
  } catch {
    return null;
  }
}
export function sourceDomain(value: string) {
  const host = new URL(value).hostname.replace(/^www\./, '');
  return host
    .split('.')
    .slice(/\.(co|ne|or|ac|go)\.jp$/.test(host) ? -3 : -2)
    .join('.');
}
export function establishedShopSource(value: string) {
  const host = new URL(value).hostname;
  return [
    'tabelog.com',
    'ramendb.supleks.jp',
    'retty.me',
    'r.gnavi.co.jp',
    'hotpepper.jp',
    'guide.michelin.com',
    'tokyoramenoftheyear.com',
    'timeout.jp',
    'timeout.com',
    'walkerplus.com',
  ].some((domain) => host === domain || host.endsWith('.' + domain));
}
export function verifiedEvidence(candidate: Candidate, sources: Evidence[]) {
  const name = normalizeName(candidate.name_ja || '');
  const address = normalizeAddress(candidate.address || '');
  if (
    name.length < 2 ||
    name.length > 100 ||
    address.length < 8 ||
    !candidate.address.startsWith('東京都') ||
    !/\d/.test(candidate.address.normalize('NFKC'))
  )
    return [];
  return (Array.isArray(candidate.evidence) ? candidate.evidence : [])
    .filter((e) => {
      const source = sources[e.source_index];
      if (!source || typeof e.name_quote !== 'string' || typeof e.address_quote !== 'string')
        return false;
      const text = normalizeName(source.title + ' ' + source.text);
      return (
        e.name_quote.length <= 180 &&
        e.address_quote.length <= 180 &&
        text.includes(normalizeName(e.name_quote)) &&
        text.includes(normalizeName(e.address_quote)) &&
        normalizeName(e.name_quote).includes(name) &&
        normalizeAddress(e.address_quote).includes(address)
      );
    })
    .filter(
      (e, i, all) =>
        all.findIndex(
          (other) =>
            sourceDomain(sources[other.source_index].url) ===
            sourceDomain(sources[e.source_index].url),
        ) === i,
    );
}
