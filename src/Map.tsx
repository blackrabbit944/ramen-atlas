import { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
maplibregl.setWorkerUrl(workerUrl);
import { useNavigate } from 'react-router-dom';
import { type Lang, t, areaName, soupName } from './i18n';
import { localized, type Shop } from './types';
import { mapMarkerKind, mapMarkerIcons } from './map-markers';
import './components/map-preview.css';
export default function RamenMap({
  shops,
  lang,
  visited,
  personal = false,
  onShopSelect,
}: {
  shops: Shop[];
  lang: Lang;
  visited?: Set<string>;
  personal?: boolean;
  onShopSelect?: (shopId: string) => void;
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
          layers: [
            {
              id: 'osm',
              type: 'raster',
              source: 'osm',
            },
          ],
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
    let activePopup: maplibregl.Popup | null = null;
    let activePin: HTMLButtonElement | null = null;
    const closePreview = (restoreFocus = false) => {
      const pin = activePin;
      activePopup?.remove();
      activePopup = null;
      activePin = null;
      if (restoreFocus) pin?.focus({ preventScroll: true });
    };
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && activePopup) {
        event.preventDefault();
        event.stopPropagation();
        closePreview(true);
      }
    };
    map.getContainer().addEventListener('keydown', onEscape);
    const markers = shops.map((shop) => {
      const lit = visited?.has(shop.id);
      const kind = mapMarkerKind(shop);
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `map-pin map-marker-symbol ${kind} ${personal ? (lit ? 'lit' : 'unvisited') : ''}`;
      button.title = shop.name_ja;
      button.setAttribute(
        'aria-label',
        `${shop.name_ja} · ${t(lang, kind === 'bib_gourmand' ? 'mapMarkerBib' : 'mapMarkerOther')}${lit ? ` · ${t(lang, 'lit')}` : ''}`,
      );
      button.innerHTML = mapMarkerIcons[kind];
      if (!onShopSelect) {
        button.setAttribute('aria-haspopup', 'dialog');
        button.setAttribute('aria-expanded', 'false');
      }
      button.addEventListener('click', (event) => {
        event.stopPropagation();
        if (onShopSelect) {
          onShopSelect(shop.id);
          return;
        }
        if (activePin === button && activePopup?.isOpen()) {
          closePreview(true);
          return;
        }
        closePreview();
        const card = document.createElement('section');
        card.className = 'map-shop-card';
        card.setAttribute('role', 'dialog');
        card.setAttribute('aria-label', shop.name_ja);
        const close = document.createElement('button');
        close.type = 'button';
        close.className = 'map-shop-close';
        close.textContent = '×';
        close.setAttribute('aria-label', t(lang, 'close'));
        close.addEventListener('click', () => closePreview(true));
        const title = document.createElement('h3');
        title.textContent = shop.name_ja;
        const meta = document.createElement('p');
        meta.className = 'map-shop-meta';
        meta.textContent = `${areaName(lang, shop.area)} · ${soupName(lang, shop.soup_type)}`;
        const intro = document.createElement('p');
        intro.className = 'map-shop-intro';
        intro.textContent = localized(shop, 'intro', lang);
        const details = document.createElement('a');
        details.className = 'map-shop-details';
        details.href = `/${lang}/shops/${encodeURIComponent(shop.id)}`;
        details.textContent = t(lang, 'viewShopDetails');
        details.addEventListener('click', (event) => {
          if (
            event.button === 0 &&
            !event.metaKey &&
            !event.ctrlKey &&
            !event.shiftKey &&
            !event.altKey
          ) {
            event.preventDefault();
            navigate(details.getAttribute('href')!);
          }
        });
        for (const child of [close, title, meta, intro, details]) card.appendChild(child);
        if (shop.history_status) {
          const status = document.createElement('span');
          status.className = `badge history-status status-${shop.history_status}`;
          status.textContent = t(
            lang,
            shop.history_status === 'closed'
              ? 'historyClosed'
              : shop.history_status === 'relocated'
                ? 'historyRelocated'
                : 'historyUncertain',
          );
          card.insertBefore(status, meta);
        }
        const popup = new maplibregl.Popup({
          closeButton: false,
          closeOnClick: true,
          focusAfterOpen: false,
          className: 'shop-map-popup',
          maxWidth: 'min(300px, calc(100% - 24px))',
          offset: 22,
        })
          .setLngLat([shop.lng, shop.lat])
          .setDOMContent(card);
        activePopup = popup;
        activePin = button;
        button.setAttribute('aria-expanded', 'true');
        popup.on('close', () => {
          button.setAttribute('aria-expanded', 'false');
          if (activePopup === popup) {
            activePopup = null;
            activePin = null;
          }
        });
        popup.addTo(map);
        map.easeTo({
          center: [shop.lng, shop.lat],
          offset: [0, Math.min(90, map.getContainer().clientHeight / 4)],
          duration: 200,
        });
        close.focus({ preventScroll: true });
      });
      return new maplibregl.Marker({ element: button }).setLngLat([shop.lng, shop.lat]).addTo(map);
    });
    if (shops.length) {
      const bounds = new maplibregl.LngLatBounds();
      shops.forEach((s) => bounds.extend([s.lng, s.lat]));
      map.fitBounds(bounds, { padding: 55, maxZoom: 14, duration: 0 });
    }
    return () => {
      closePreview();
      map.getContainer().removeEventListener('keydown', onEscape);
      markers.forEach((m) => m.remove());
    };
  }, [shops, lang, navigate, visited, personal, onShopSelect]);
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
