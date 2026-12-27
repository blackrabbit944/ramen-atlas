import { submissionText } from './submission-copy';
import { ExternalLink, MapPin } from 'lucide-react';
import { useState } from 'react';
import type { Lang } from '../i18n';
import type { Shop, ShopGuide } from '../types';
import { normalizeShopGuide } from '../shop-guide';
import { Button } from './ui/button';
import './shop-guide.css';

const copy = {
  zh: {
    map: '地图与位置',
    open: '在 Google Maps 查看',
    links: '值得阅读',
    checked: '资料核对',
    official: '官方',
    booking: '预约',
    guide: '指南',
    review: '测评',
  },
  'zh-tw': {
    map: '地圖與位置',
    open: '在 Google Maps 查看',
    links: '值得閱讀',
    checked: '資料核對',
    official: '官方',
    booking: '預約',
    guide: '指南',
    review: '食評',
  },
  ja: {
    map: '地図・所在地',
    open: 'Google マップで見る',
    links: '参考リンク',
    checked: '情報確認',
    official: '公式',
    booking: '予約',
    guide: 'ガイド',
    review: 'レビュー',
  },
  en: {
    map: 'Map & location',
    open: 'View on Google Maps',
    links: 'Worth reading',
    checked: 'Sources checked',
    official: 'Official',
    booking: 'Booking',
    guide: 'Guide',
    review: 'Review',
  },
  ko: {
    map: '지도 · 위치',
    open: 'Google 지도에서 보기',
    links: '참고 링크',
    checked: '자료 확인',
    official: '공식',
    booking: '예약',
    guide: '가이드',
    review: '리뷰',
  },
};

function safeUrl(value?: string) {
  try {
    const url = new URL(value || '');
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password
      ? url
      : null;
  } catch {
    return null;
  }
}

export function googleEmbedUrl(guide?: ShopGuide) {
  const url = safeUrl(guide?.google_embed_url);
  return url?.origin === 'https://www.google.com' &&
    url.pathname === '/maps/embed' &&
    url.searchParams.has('pb') &&
    !url.searchParams.has('key')
    ? url.href
    : undefined;
}

export function ShopGoogleMap({
  shop,
  guide,
  lang,
}: {
  shop: Shop;
  guide?: ShopGuide;
  lang: Lang;
}) {
  const c = copy[lang];
  const embed = googleEmbedUrl(guide);
  const params = new URLSearchParams({
    api: '1',
    query: `${shop.name_ja} ${guide?.address || shop.area + ' 東京'}`,
  });
  if (guide?.google_place_id) params.set('query_place_id', guide.google_place_id);
  return (
    <section className="shop-google-map panel" aria-labelledby="shop-map-title">
      <div className="shop-map-heading">
        <h2 id="shop-map-title">
          <MapPin size={20} aria-hidden="true" />
          {c.map}
        </h2>
      </div>
      {guide?.address && (
        <p className="shop-address" lang="ja">
          {guide.address}
        </p>
      )}
      {guide?.location_precision === 'address_area' && (
        <p className="hint">{submissionText(lang, 'approximate')}</p>
      )}
      {embed && (
        <iframe
          className="google-map-frame"
          title={`${shop.name_ja} · Google Maps`}
          src={embed}
          loading="lazy"
          referrerPolicy="strict-origin-when-cross-origin"
          allowFullScreen
        />
      )}
      <Button asChild className="google-map-open">
        <a
          href={`https://www.google.com/maps/search/?${params}`}
          target="_blank"
          rel="noopener noreferrer"
        >
          <MapPin size={18} aria-hidden="true" />
          {c.open}
          <ExternalLink size={16} aria-hidden="true" />
        </a>
      </Button>
    </section>
  );
}

function ReadingImage({ image }: { image?: NonNullable<ShopGuide['links']>[number]['image'] }) {
  const [failed, setFailed] = useState(false);
  if (!image || failed || !/^\/images\/reading\/[a-z0-9-]+\.(?:jpg|jpeg|png|webp)$/.test(image.url))
    return null;
  return (
    <span className="reading-image">
      <img
        src={image.url}
        width={image.width}
        height={image.height}
        style={{ maxWidth: image.width }}
        alt=""
        loading="lazy"
        decoding="async"
        onError={() => setFailed(true)}
      />
    </span>
  );
}

export function ShopReadingLinks({ guide, lang }: { guide?: ShopGuide; lang: Lang }) {
  const links = normalizeShopGuide(guide || {}).links?.filter((link) => safeUrl(link.url)) || [];
  if (!links.length) return null;
  const c = copy[lang];
  return (
    <section className="shop-reading panel" aria-labelledby="shop-reading-title">
      <h2 id="shop-reading-title">{c.links}</h2>
      <ul>
        {links.map((link) => (
          <li key={link.url}>
            <a href={link.url} target="_blank" rel="noopener noreferrer">
              <span className="reading-copy">
                <span className="reading-meta">
                  <span>{c[link.kind]}</span>
                  {link.publisher}
                  {link.language && ` · ${link.language.toUpperCase()}`}
                </span>
                <span className="reading-title">{link.title[lang] || link.title.en}</span>
                <span className="reading-description">
                  {link.description[lang] || link.description.en}
                </span>
              </span>
              <ReadingImage key={link.image?.url} image={link.image} />
            </a>
          </li>
        ))}
      </ul>
      {guide?.checked_at && (
        <p className="reading-checked">
          {c.checked} <time dateTime={guide.checked_at}>{guide.checked_at}</time>
        </p>
      )}
    </section>
  );
}
