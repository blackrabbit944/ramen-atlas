import { useState } from 'react';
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
  shop,
  resources,
  lang,
}: {
  shop: Shop;
  resources?: ShopResources | null;
  lang: Lang;
}) {
  const localKey = `long_${lang.replace('-', '_')}` as keyof ShopResources;
  const fallback = ['ja', 'zh', 'en', 'zh_tw', 'ko'].find(
    (locale) => resources?.[`long_${locale}` as keyof ShopResources],
  );
  const textLang = resources?.[localKey] ? lang : fallback?.replace('_', '-');
  const introduction =
    resources?.[localKey] || (fallback && resources?.[`long_${fallback}` as keyof ShopResources]);
  const query = encodeURIComponent(shop.name_ja);
  const links = [
    { label: t(lang, 'officialWebsite'), href: safeLink(resources?.official_url) },
    { label: t(lang, 'michelinWebsite'), href: safeLink(resources?.michelin_url) },
    {
      label: t(lang, 'xiaohongshuSearch'),
      href: `https://www.xiaohongshu.com/search_result?keyword=${query}&source=web_explore_feed`,
    },
    { label: t(lang, 'tabelogSearch'), href: `https://tabelog.com/rstLst/?sk=${query}` },
  ];
  return (
    <section className="online-introduction panel" aria-labelledby="online-introduction-title">
      <h2 id="online-introduction-title">{t(lang, 'onlineIntroduction')}</h2>
      {typeof introduction === 'string' && introduction && (
        <p className="long-introduction" lang={textLang}>
          {introduction}
        </p>
      )}
      <div className="reference-links">
        {links
          .filter((link) => link.href)
          .map((link) => (
            <a
              key={link.label}
              className="button secondary"
              href={link.href}
              target="_blank"
              rel="noopener noreferrer"
            >
              {link.label}
              <ExternalLink size={15} aria-hidden="true" />
            </a>
          ))}
      </div>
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
          <button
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
          </button>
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

export function RelatedVideos({ videos, lang }: { videos?: ShopVideo[]; lang: Lang }) {
  const [active, setActive] = useState<string | null>(null);
  const valid =
    videos?.filter((video) => /^[A-Za-z0-9_-]{11}$/.test(video.video_id)).slice(0, 3) || [];
  if (!valid.length) return null;
  return (
    <section className="related-videos" aria-labelledby="related-videos-title">
      <h2 id="related-videos-title">{t(lang, 'relatedVideos')}</h2>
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
    </section>
  );
}
