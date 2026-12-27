import { useState } from 'react';
import { referenceUrl } from '../../worker/submission-types';
import { type Lang } from '../i18n';
import { localized, type Shop } from '../types';

// Selection priority: a reviewed bowl photo, then a related shop image.
// Missing or failed images use the neutral illustration, never a soup-type stock photo.
export function ShopPhoto({
  shop,
  lang,
  small = false,
}: {
  shop: Shop;
  lang: Lang;
  small?: boolean;
}) {
  const photo = shop.editorial_photo;
  const [failedUrl, setFailedUrl] = useState<string>();
  const copy = {
    ja: [
      'ラーメン',
      '写真出典',
      'お店の関連画像',
      'ラーメンのイラスト（店舗の実写ではありません）',
    ],
    zh: ['拉面', '图片来源', '店铺相关配图', '拉面插画（非店铺实拍）'],
    'zh-tw': ['拉麵', '圖片來源', '店舖相關配圖', '拉麵插畫（非店舖實拍）'],
    en: ['Ramen', 'Photo source', 'Related shop image', 'Ramen illustration (not a shop photo)'],
    ko: ['라멘', '사진 출처', '가게 관련 이미지', '라멘 일러스트 (매장 실사진 아님)'],
  }[lang];
  let source: URL | undefined;
  try {
    const url = new URL(photo?.source_url || '');
    if (url.protocol === 'https:' && !url.username && !url.password) source = url;
  } catch {
    /* Fall back to the illustration if source metadata is missing or invalid. */
  }
  if (
    !photo ||
    !source ||
    failedUrl === photo.url ||
    (!/^\/images\/reading\/[a-z0-9-]+\.(?:jpg|jpeg|png|webp)$/.test(photo.url) &&
      !referenceUrl(photo.url))
  ) {
    const illustration = (
      <img
        className="shop-photo shop-photo-placeholder"
        src="/illustrations/ramen-ink.png"
        width="1536"
        height="1024"
        alt={copy[3]}
        loading={small ? 'lazy' : 'eager'}
        decoding="async"
      />
    );
    if (small) return illustration;
    return (
      <figure className="shop-editorial-photo" data-photo-kind="illustration">
        {illustration}
        <figcaption>{copy[3]}</figcaption>
      </figure>
    );
  }
  const image = (
    <img
      className="shop-photo"
      src={photo.url}
      style={small ? undefined : { maxWidth: photo.width }}
      width={photo.width}
      height={photo.height}
      alt={`${localized(shop, 'name', lang) || shop.name_ja} · ${copy[photo.subject === 'shop' ? 2 : 0]}`}
      loading={small ? 'lazy' : 'eager'}
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailedUrl(photo.url)}
    />
  );
  if (small) return image;
  return (
    <figure className="shop-editorial-photo" data-photo-kind={photo.subject || 'ramen'}>
      {image}
      <figcaption>
        <a href={source.href} target="_blank" rel="noopener noreferrer">
          {copy[1]} · {photo.publisher}
        </a>
      </figcaption>
    </figure>
  );
}
