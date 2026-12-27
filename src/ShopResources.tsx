import { Button } from './components/ui/button';
import { useState, type ReactNode } from 'react';
import { ExternalLink, Play } from 'lucide-react';
import { t, type Lang } from './i18n';
import type { Shop, ShopResources, ShopVideo } from './types';

function safeLink(value?: string) {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password
      ? url.href
      : undefined;
  } catch {
    return undefined;
  }
}

export function OnlineIntroduction({
  resources,
  lang,
  summary,
  children,
}: {
  resources?: ShopResources | null;
  lang: Lang;
  summary?: string;
  children?: ReactNode;
}) {
  const localKey = `long_${lang.replace('-', '_')}` as keyof ShopResources;
  const fallback = ['ja', 'zh', 'en', 'zh_tw', 'ko'].find(
    (locale) => resources?.[`long_${locale}` as keyof ShopResources],
  );
  const textLang = resources?.[localKey] || !fallback ? lang : fallback.replace('_', '-');
  const introduction =
    resources?.[localKey] ||
    (fallback && resources?.[`long_${fallback}` as keyof ShopResources]) ||
    summary;
  const links = (
    resources?.guide?.links?.length
      ? []
      : [
          { label: t(lang, 'officialWebsite'), href: safeLink(resources?.official_url) },
          { label: t(lang, 'michelinWebsite'), href: safeLink(resources?.michelin_url) },
        ]
  ).filter((link) => link.href);
  if (!introduction && !links.length) return null;
  return (
    <section className="online-introduction panel" aria-labelledby="online-introduction-title">
      <h2 id="online-introduction-title">
        {summary || resources?.guide?.checked_at
          ? {
              zh: '店铺与拉面',
              'zh-tw': '店舖與拉麵',
              ja: 'お店とラーメン',
              en: 'The shop & ramen',
              ko: '가게와 라멘',
            }[lang]
          : t(lang, 'onlineIntroduction')}
      </h2>
      <div className="introduction-content">
        {typeof introduction === 'string' && introduction && (
          <p className="long-introduction" lang={textLang}>
            {introduction}
          </p>
        )}
        {children}
      </div>
      {links.length > 0 && (
        <div className="reference-links">
          {links.map((link) => (
            <Button key={link.label} asChild variant="outline">
              <a
                className="button secondary"
                href={link.href}
                target="_blank"
                rel="noopener noreferrer"
              >
                {link.label}
                <ExternalLink size={15} aria-hidden="true" />
              </a>
            </Button>
          ))}
        </div>
      )}
    </section>
  );
}

function LiteVideo({
  video,
  active,
  onPlay,
  lang,
}: {
  video: ShopVideo;
  active: boolean;
  onPlay: () => void;
  lang: Lang;
}) {
  return (
    <article className="video-card">
      <div className="video-media">
        {active ? (
          <iframe
            src={`https://www.youtube.com/embed/${video.video_id}?autoplay=1&playsinline=1&rel=0&hl=${lang}&origin=${encodeURIComponent(window.location.origin)}`}
            title={video.title}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            referrerPolicy="strict-origin-when-cross-origin"
            allowFullScreen
          />
        ) : (
          <Button
            variant="ghost"
            size="auto"
            className="video-preview"
            type="button"
            onClick={onPlay}
            aria-label={`${t(lang, 'playVideo')}: ${video.title}`}
          >
            <img
              src={`https://i.ytimg.com/vi/${video.video_id}/hqdefault.jpg`}
              alt=""
              loading="lazy"
              width="480"
              height="360"
            />
            <span className="video-play">
              <Play size={27} fill="currentColor" aria-hidden="true" />
            </span>
            <span className="video-brand">YouTube</span>
          </Button>
        )}
      </div>
      <h3>{video.title}</h3>
      <a
        className="video-external"
        href={`https://www.youtube.com/watch?v=${video.video_id}`}
        target="_blank"
        rel="noopener noreferrer"
      >
        {t(lang, 'watchOnYoutube')}
        <ExternalLink size={14} aria-hidden="true" />
      </a>
    </article>
  );
}

export function RelatedVideos({
  videos,
  lang,
  shop,
}: {
  videos?: ShopVideo[];
  lang: Lang;
  shop: Shop;
}) {
  const [active, setActive] = useState<string | null>(null);
  const language = lang === 'zh-tw' ? 'zh' : lang;
  const searchTerms = {
    ja: '東京 ラーメン',
    zh: '東京 拉麵 中文 食評',
    ko: '도쿄 라멘 한국어',
    en: 'Tokyo ramen English review',
  };
  const searchUrl = `https://www.youtube.com/results?${new URLSearchParams({ search_query: `${shop.name_ja} ${searchTerms[language]}`, hl: lang === 'zh' ? 'zh-CN' : lang === 'zh-tw' ? 'zh-TW' : lang })}`;
  const valid =
    videos
      ?.filter((video) => video.language === language && /^[A-Za-z0-9_-]{11}$/.test(video.video_id))
      .slice(0, 8) || [];
  return (
    <section className="related-videos" aria-labelledby="related-videos-title">
      <h2 id="related-videos-title">{t(lang, 'relatedVideos')}</h2>
      {!valid.length && <p className="empty-language-videos">{t(lang, 'noLanguageVideos')}</p>}
      <div className="video-grid">
        {valid.map((video) => (
          <LiteVideo
            key={video.video_id}
            video={video}
            active={active === video.video_id}
            onPlay={() => setActive(video.video_id)}
            lang={lang}
          />
        ))}
      </div>
      {valid.length < 8 && (
        <Button asChild variant="outline" className="video-search-link">
          <a href={searchUrl} target="_blank" rel="noopener noreferrer">
            {t(lang, 'searchShopVideos')}
            <ExternalLink size={15} aria-hidden="true" />
          </a>
        </Button>
      )}
    </section>
  );
}
