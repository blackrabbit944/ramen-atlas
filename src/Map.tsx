import { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
maplibregl.setWorkerUrl(workerUrl);
import { useNavigate } from 'react-router-dom';
import { type Lang, t } from './i18n';
import type { Shop } from './types';
export default function RamenMap({
  shops,
  lang,
  visited,
  personal = false,
}: {
  shops: Shop[];
  lang: Lang;
  visited?: Set<string>;
  personal?: boolean;
}) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const [failed, setFailed] = useState(false);
  const navigate = useNavigate();
  useEffect(() => {
    if (!container.current) return;
    let map: maplibregl.Map;
    try {
      map = new maplibregl.Map({
        container: container.current,
        center: [139.728, 35.681],
        zoom: 11,
        attributionControl: { compact: false },
        locale: {
          'NavigationControl.ZoomIn': t(lang, 'zoomIn'),
          'NavigationControl.ZoomOut': t(lang, 'zoomOut'),
          'NavigationControl.ResetBearing': t(lang, 'compass'),
        },
        style: {
          version: 8,
          sources: {
            osm: {
              type: 'raster',
              tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
              tileSize: 256,
              maxzoom: 19,
              attribution:
                '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors',
            },
          },
          layers: [{ id: 'osm', type: 'raster', source: 'osm' }],
        },
      });
      mapRef.current = map;
      map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
      map.on('error', () => setFailed(true));
      map.on('sourcedata', (event) => {
        if (event.sourceId === 'osm' && event.sourceDataType === 'content') setFailed(false);
      });
      const resize = new ResizeObserver(() => map.resize());
      resize.observe(container.current);
      return () => {
        resize.disconnect();
        map.remove();
        mapRef.current = null;
      };
    } catch {
      setFailed(true);
    }
  }, [lang]);
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const markers = shops.map((shop) => {
      const lit = visited?.has(shop.id);
      const button = document.createElement('button');
      button.className = `map-pin ${shop.michelin} ${personal ? (lit ? 'lit' : 'unvisited') : ''}`;
      button.title = shop.name_ja;
      button.setAttribute('aria-label', `${shop.name_ja}${lit ? ` · ${t(lang, 'lit')}` : ''}`);
      button.innerHTML =
        shop.michelin === 'star'
          ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3l-5.6 2.9 1.1-6.2L3 9.6l6.2-.9Z"/></svg>'
          : shop.michelin === 'bib_gourmand'
            ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="12" cy="10" r="6"/><path d="m8 15-1 6 5-3 5 3-1-6M9 10l2 2 4-4"/></svg>'
            : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M3 10h18c-1 7-5 10-9 10S4 17 3 10ZM8 6V3m4 3V2m4 4V3"/></svg>';
      button.addEventListener('click', () => navigate(`/${lang}/shops/${shop.id}`));
      return new maplibregl.Marker({ element: button }).setLngLat([shop.lng, shop.lat]).addTo(map);
    });
    if (shops.length) {
      const bounds = new maplibregl.LngLatBounds();
      shops.forEach((s) => bounds.extend([s.lng, s.lat]));
      map.fitBounds(bounds, { padding: 55, maxZoom: 14, duration: 0 });
    }
    return () => markers.forEach((m) => m.remove());
  }, [shops, lang, navigate, visited, personal]);
  return (
    <div className="map-shell">
      <div ref={container} role="region" aria-label={t(lang, 'mapLabel')} className="map" />
      {failed && (
        <div className="map-warning" role="status">
          {t(lang, 'mapUnavailable')}
        </div>
      )}
      <div className="map-stamp">
        TOKYO <span>35.68° N / 139.76° E</span>
      </div>
    </div>
  );
}
