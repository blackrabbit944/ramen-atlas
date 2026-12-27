import { useCallback, useMemo, useRef, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CalendarDays, MapPin, Soup, Star } from 'lucide-react';
import { type Lang, areaName, soupName, t } from '../i18n';
import { type Checkin, type Shop } from '../types';
import { Button } from './ui/button';
import { CheckinPhotos } from './CheckinPhotos';
import { ShopPhoto } from './ShopPhoto';
import { journalText } from './journal-copy';
import './ramen-journal.css';

export function RamenJournal({
  lang,
  checkins,
  shops,
  map,
  sort,
  onSortChange,
}: {
  lang: Lang;
  checkins: Checkin[];
  shops: Shop[];
  map: (onShopSelect: (shopId: string) => void) => ReactNode;
  sort: 'time' | 'rating';
  onSortChange: (sort: 'time' | 'rating') => void;
}) {
  const links = useRef(new Map<string, HTMLAnchorElement>());
  const selectShop = useCallback((shopId: string) => {
    const link = links.current.get(shopId);
    link?.focus({ preventScroll: true });
    link?.closest('article')?.scrollIntoView({ block: 'start', behavior: 'instant' });
  }, []);
  const text = (key: Parameters<typeof journalText>[1]) => journalText(lang, key);
  const rows = useMemo(() => {
    const latest = new Map<string, Checkin>();
    for (const entry of checkins) {
      const previous = latest.get(entry.shop_id);
      if (
        !previous ||
        entry.created_at > previous.created_at ||
        (entry.created_at === previous.created_at && entry.id > previous.id)
      ) {
        latest.set(entry.shop_id, entry);
      }
    }
    return shops
      .map((shop) => ({ shop, entry: latest.get(shop.id) }))
      .sort(
        (a, b) =>
          (sort === 'rating'
            ? (b.entry?.rating ?? b.shop.my_rating ?? 0) -
              (a.entry?.rating ?? a.shop.my_rating ?? 0)
            : 0) ||
          (b.entry?.visited_at ?? '').localeCompare(a.entry?.visited_at ?? '') ||
          (b.entry?.created_at ?? '').localeCompare(a.entry?.created_at ?? '') ||
          a.shop.id.localeCompare(b.shop.id),
      );
  }, [checkins, shops, sort]);
  const date = (value: string) =>
    new Intl.DateTimeFormat(lang === 'zh-tw' ? 'zh-TW' : lang, {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    }).format(new Date(`${value}T12:00:00`));

  return (
    <section className="ramen-journal" aria-label={text('title')}>
      <section className="visited-map" aria-label={text('map')}>
        {map(selectShop)}
      </section>
      <div className="visited-list-heading">
        <h2>
          {text('visitedTab')} <span>{shops.length}</span>
        </h2>
        <div className="visited-sort" role="group" aria-label={text('sort')}>
          {(['time', 'rating'] as const).map((value) => (
            <Button
              key={value}
              variant={sort === value ? 'default' : 'outline'}
              aria-pressed={sort === value}
              onClick={() => onSortChange(value)}
            >
              {text(value === 'time' ? 'byTime' : 'byRating')}
            </Button>
          ))}
        </div>
      </div>
      {rows.length ? (
        <div className="visited-shop-list">
          {rows.map(({ shop, entry }) => (
            <article className="visited-shop" data-shop-id={shop.id} key={shop.id}>
              <Link
                className="visited-cover"
                to={`/${lang}/shops/${shop.id}`}
                tabIndex={-1}
                aria-hidden="true"
              >
                <ShopPhoto shop={shop} lang={lang} small />
              </Link>
              <div className="visited-shop-content">
                <h3 lang="ja">
                  <Link
                    ref={(node) => {
                      if (node) links.current.set(shop.id, node);
                      else links.current.delete(shop.id);
                    }}
                    to={`/${lang}/shops/${shop.id}`}
                  >
                    {shop.name_ja}
                  </Link>
                </h3>
                <div className="visited-shop-meta">
                  <span>
                    <MapPin size={15} />
                    {areaName(lang, shop.area)} · {soupName(lang, shop.soup_type)}
                  </span>
                  {entry && (
                    <time dateTime={entry.visited_at}>
                      <CalendarDays size={15} />
                      {date(entry.visited_at)}
                    </time>
                  )}
                  {(entry?.rating ?? shop.my_rating) != null && (
                    <span className="journal-rating">
                      <Star size={15} fill="currentColor" />
                      {t(lang, 'myRating')} · {entry?.rating ?? shop.my_rating} / 5
                    </span>
                  )}
                </div>
                {entry?.comment.trim() && <p className="journal-note">{entry.comment}</p>}
                {entry && <CheckinPhotos checkin={entry} alt={t(lang, 'photoAlt')} />}
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="journal-empty">
          <Soup size={32} aria-hidden="true" />
          <h3>{text('empty')}</h3>
          <p>{text('emptyBody')}</p>
          <Button asChild>
            <Link to={`/${lang}/`}>
              {text('browse')}
              <ArrowRight size={16} />
            </Link>
          </Button>
        </div>
      )}
    </section>
  );
}
