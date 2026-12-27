import { TrainFront } from 'lucide-react';
import { t, type Lang } from '../i18n';
import { railLineById, railLineName, type RailLine } from '../transit';
import type { Shop } from '../types';
import './shop-access.css';

const walkingLabel = (minutes: number | null, lang: Lang) =>
  minutes === null
    ? t(lang, 'accessPending')
    : t(lang, 'walkMinutes').replace('{minutes}', String(minutes));

export function LineDot({ line }: { line: RailLine }) {
  return <span className="rail-dot" style={{ backgroundColor: line.color }} aria-hidden="true" />;
}

function LineBadges({ ids, lang }: { ids: string[]; lang: Lang }) {
  return (
    <span className="rail-badges">
      {ids.map((id) => {
        const line = railLineById.get(id);
        return (
          line && (
            <span className="rail-badge" key={id} data-line-id={id}>
              <LineDot line={line} />
              {railLineName(line, lang)}
            </span>
          )
        );
      })}
    </span>
  );
}

export function TransitSummary({
  shop,
  lang,
  line = '',
}: {
  shop: Shop;
  lang: Lang;
  line?: string;
}) {
  const station = shop.access?.find((s) => !line || s.line_ids.includes(line));
  if (!station) return null;
  const ids = line ? [line] : station.line_ids.slice(0, 2);
  return (
    <div className="transit-summary">
      <span className="transit-summary-station">
        <TrainFront size={14} aria-hidden="true" />
        {station.station_name} · {walkingLabel(station.walk_minutes, lang)}
      </span>
      <LineBadges ids={ids} lang={lang} />
      {!line && station.line_ids.length > 2 && (
        <span className="rail-extra">+{station.line_ids.length - 2}</span>
      )}
    </div>
  );
}

export function ShopAccessPanel({ shop, lang }: { shop: Shop; lang: Lang }) {
  const stations = shop.access || [];
  return (
    <section className="shop-access panel" aria-labelledby="shop-access-title">
      <h2 id="shop-access-title">
        <TrainFront size={20} aria-hidden="true" />
        {t(lang, 'stationAccess')}
      </h2>
      {stations.length ? (
        <>
          <ul className="station-access-list">
            {stations.map((station) => (
              <li key={station.station_id} data-station-id={station.station_id}>
                <div className="station-access-heading">
                  <h3>{station.station_name}</h3>
                  <span>{walkingLabel(station.walk_minutes, lang)}</span>
                </div>
                <LineBadges ids={station.line_ids} lang={lang} />
              </li>
            ))}
          </ul>
          {stations.some((station) => station.walk_estimate) && (
            <p className="station-access-note">{t(lang, 'walkEstimateNote')}</p>
          )}
        </>
      ) : (
        <p>
          {shop.station} · {t(lang, 'accessPending')}
        </p>
      )}
    </section>
  );
}
