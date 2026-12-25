import {
  StrictMode,
  useEffect,
  createContext,
  useContext,
  useMemo,
  useState,
  useId,
  useRef,
  lazy,
  Suspense,
  type FormEvent,
  type ReactNode,
} from 'react';
import { createRoot } from 'react-dom/client';
import {
  BrowserRouter,
  Link,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
} from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Award,
  Camera,
  CalendarDays,
  Check,
  ChevronRight,
  CircleUserRound,
  Compass,
  Globe2,
  Heart,
  Map,
  MapPin,
  Share2,
  Soup,
  Star,
  TrainFront,
  Trophy,
  X,
} from 'lucide-react';
const LazyMap = lazy(() => import('./Map'));
function RamenMap(props: Parameters<typeof import('./Map').default>[0]) {
  return (
    <Suspense
      fallback={
        <div className="map-shell map-loading">
          <Message loading />
        </div>
      }
    >
      <LazyMap {...props} />
    </Suspense>
  );
}
import {
  languages,
  languageNames,
  t,
  soupTypes,
  soupName,
  areaName,
  errorText,
  type Lang,
} from './i18n';
import { api, ApiError, auth, preparePhoto } from './api';
import { localized, type Shop, type Checkin, type Atlas, type ShopDetail } from './types';
import {
  hasAwards,
  hasBibHistory,
  hasMichelinHistory,
  bibInYear,
  michelinEditions,
} from './awards';
import { OnlineIntroduction, RelatedVideos } from './ShopResources';
import './styles.css';
const SessionContext = createContext<ReturnType<typeof auth.useSession> | null>(null);
function SessionProvider({ children }: { children: ReactNode }) {
  const session = auth.useSession();
  return <SessionContext.Provider value={session}>{children}</SessionContext.Provider>;
}
function useSession() {
  const session = useContext(SessionContext);
  if (!session) throw new Error('SessionProvider is required');
  return session;
}
const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo' }).format(new Date());
function useLang(): Lang {
  const first = useLocation().pathname.split('/')[1];
  return languages.includes(first as Lang) ? (first as Lang) : 'ja';
}
const refreshShops = () => window.dispatchEvent(new Event('atlas:changed'));
function useData<T>(url: string) {
  const { data: session } = useSession();
  const resourceKey = `${url}|${session?.user.id || ''}`;
  const [state, setState] = useState<{ url: string; data?: T; error?: ApiError; loading: boolean }>(
    { url: resourceKey, loading: true },
  );
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const reload = () => setRevision((r) => r + 1);
    window.addEventListener('atlas:changed', reload);
    return () => window.removeEventListener('atlas:changed', reload);
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    setState((prev) => ({
      url: resourceKey,
      data: prev.url === resourceKey ? prev.data : undefined,
      loading: true,
    }));
    api<T>(url, { signal: controller.signal })
      .then((data) => setState({ url: resourceKey, data, loading: false }))
      .catch((error) => {
        if (!controller.signal.aborted) setState({ url: resourceKey, error, loading: false });
      });
    return () => controller.abort();
  }, [url, resourceKey, revision]);
  return {
    ...(state.url === resourceKey ? state : { url, loading: true }),
    reload: () => setRevision((r) => r + 1),
  };
}
function Message({
  loading,
  error,
  retry,
}: {
  loading?: boolean;
  error?: ApiError;
  retry?: () => void;
}) {
  const lang = useLang();
  return (
    <div className="state" role={error ? 'alert' : 'status'}>
      {loading ? (
        <>
          <span className="spinner" />
          {t(lang, 'loading')}
        </>
      ) : (
        <>
          <Soup size={32} />
          <p>{error?.status === 404 ? t(lang, 'notFound') : t(lang, 'error')}</p>
          {retry && (
            <button className="button secondary" onClick={retry}>
              {t(lang, 'retry')}
            </button>
          )}
        </>
      )}
    </div>
  );
}
function HistoryStatus({ shop }: { shop: Shop }) {
  const lang = useLang();
  if (!shop.history_status) return null;
  const key =
    shop.history_status === 'closed'
      ? 'historyClosed'
      : shop.history_status === 'relocated'
        ? 'historyRelocated'
        : 'historyUncertain';
  return <span className="badge history-status">{t(lang, key)}</span>;
}
function BibYearFilter({ value, onChange }: { value: string; onChange: (year: string) => void }) {
  const lang = useLang();
  return (
    <label className="bib-year-filter">
      <CalendarDays size={16} aria-hidden="true" />
      <span>{t(lang, 'guideYear')}</span>
      <select
        aria-label={t(lang, 'guideYear')}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">{t(lang, 'allGuideYears')}</option>
        {michelinEditions.map((year) => (
          <option key={year} value={year}>
            {year}
          </option>
        ))}
      </select>
    </label>
  );
}
function Badge({ shop }: { shop: Shop }) {
  const lang = useLang();
  return !hasAwards(shop) && shop.michelin !== 'bib_gourmand' ? null : (
    <span
      className={`badge ${shop.michelin === 'bib_gourmand' ? 'bib_gourmand' : 'award-history-badge'}`}
    >
      <Trophy size={13} aria-hidden="true" />
      {t(lang, shop.michelin === 'bib_gourmand' ? 'currentBib' : 'awardsBadge')}
    </span>
  );
}
function Rating({ shop }: { shop: Shop }) {
  const lang = useLang();
  if (!shop.rating_count) return <span className="rating unrated">{t(lang, 'noRatings')}</span>;
  return (
    <span className="rating">
      <Star size={13} fill="currentColor" aria-hidden="true" />
      {Number(shop.average_rating).toFixed(1)} ·
      <span>
        {shop.rating_count
          ? t(lang, 'ratingCount').replace('{count}', String(shop.rating_count))
          : t(lang, 'noRatings')}
      </span>
    </span>
  );
}
function ShopCard({ shop, index }: { shop: Shop; index?: number }) {
  const lang = useLang();
  return (
    <article className="shop-card" data-shop-id={shop.id}>
      <Link className="shop-card-link" to={`/${lang}/shops/${shop.id}`}>
        <div className={`bowl-tile soup-${shop.soup_type}`}>
          <ShopPhoto shop={shop} small />
          <span className="tile-number">{String((index || 0) + 1).padStart(2, '0')}</span>
          <Badge shop={shop} />
        </div>
        <div className="card-body">
          <div className="card-meta">
            {areaName(lang, shop.area)}
            <span>{soupName(lang, shop.soup_type)}</span>
          </div>
          <h3 lang="ja">{shop.name_ja}</h3>
          {lang !== 'ja' && <p className="translated-name">{localized(shop, 'name', lang)}</p>}
          <HistoryStatus shop={shop} />
          <div className="card-bottom">
            <Rating shop={shop} />
            <ArrowRight size={17} />
          </div>
        </div>
      </Link>
      <ShopActions shop={shop} />
    </article>
  );
}
function ShopActions({ shop, removable = false }: { shop: Shop; removable?: boolean }) {
  const lang = useLang();
  const navigate = useNavigate();
  const { data: session, isPending } = useSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const target = `/${lang}/shops/${shop.id}#checkin`;
  const login = (next = target) => navigate(`/${lang}/login?next=${encodeURIComponent(next)}`);
  async function toggleWant() {
    if (!session) return login(`/${lang}/shops/${shop.id}`);
    setBusy(true);
    setError('');
    try {
      await api('/api/wants', {
        method: shop.want ? 'DELETE' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ shop_id: shop.id }),
      });
      refreshShops();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) login();
      else setError(errorText(lang, err instanceof ApiError ? err.code : 'SERVER_ERROR'));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="shop-actions">
      <button
        className={`shop-action want-action ${session && shop.want ? 'selected' : ''}`}
        type="button"
        aria-pressed={Boolean(session && shop.want)}
        disabled={busy || isPending}
        onClick={toggleWant}
      >
        <Heart size={17} fill={session && shop.want ? 'currentColor' : 'none'} aria-hidden="true" />
        {t(lang, removable && shop.want ? 'removeWant' : 'want')}
      </button>
      <button
        className={`shop-action eaten-action ${session && shop.eaten ? 'selected' : ''}`}
        type="button"
        disabled={isPending}
        onClick={() => {
          if (!session) return login();
          navigate(target);
        }}
      >
        {session && shop.eaten ? (
          <Check size={17} aria-hidden="true" />
        ) : (
          <Soup size={17} aria-hidden="true" />
        )}
        {t(lang, session && shop.eaten ? 'alreadyEaten' : 'eaten')}
        {session && Boolean(shop.eaten) && shop.my_rating != null && (
          <span className="my-rating" aria-label={`${t(lang, 'myRating')}: ${shop.my_rating} / 5`}>
            ★ {shop.my_rating}
          </span>
        )}
      </button>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
function WantList() {
  const lang = useLang();
  const result = useData<{ shops: Shop[] }>('/api/me/wants');
  return (
    <section className="want-list" aria-labelledby="want-list-title">
      <h2 className="notes-heading" id="want-list-title">
        {t(lang, 'wantList')}
        <span>{result.data?.shops.length ?? 0}</span>
      </h2>
      {!result.data ? (
        <Message loading={result.loading} error={result.error} retry={result.reload} />
      ) : result.data.shops.length ? (
        <div className="want-grid">
          {result.data.shops.map((shop) => (
            <article className="want-item panel" key={shop.id}>
              <Link to={`/${lang}/shops/${shop.id}`}>
                <h3>{localized(shop, 'name', lang)}</h3>
              </Link>
              <p>
                {areaName(lang, shop.area)} · {soupName(lang, shop.soup_type)}
              </p>
              <Rating shop={shop} />
              <ShopActions shop={shop} removable />
            </article>
          ))}
        </div>
      ) : (
        <p className="empty-wants">{t(lang, 'emptyWants')}</p>
      )}
    </section>
  );
}
function ShopPhoto({ shop, small = false }: { shop: Shop; small?: boolean }) {
  const lang = useLang();
  const [failed, setFailed] = useState<string[]>([]);
  const src = [shop.checkin_photo_url, shop.photo_url].find(
    (url): url is string => Boolean(url) && !failed.includes(url!),
  );
  if (!src) return <BowlArt small={small} />;
  const isDefault = src !== shop.checkin_photo_url;
  return (
    <>
      <img
        className="shop-photo"
        src={src}
        alt={`${localized(shop, 'name', lang)} · ${t(lang, isDefault ? 'stockPhoto' : 'photoAlt')}`}
        loading={small ? 'lazy' : 'eager'}
        decoding="async"
        onError={() => setFailed((urls) => [...urls, src])}
      />
      {isDefault && <span className="stock-photo-label">{t(lang, 'stockPhoto')}</span>}
    </>
  );
}
function BowlArt({ small = false }: { small?: boolean }) {
  const gradientId = useId();
  return (
    <svg
      className={small ? 'bowl-art small' : 'bowl-art'}
      viewBox="0 0 440 360"
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient
          id={gradientId}
          x1="80"
          y1="40"
          x2="340"
          y2="310"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#ad713e" />
          <stop offset="1" stopColor="#452e20" />
        </linearGradient>
      </defs>
      <ellipse cx="220" cy="294" rx="150" ry="25" fill="#0b0e0a" opacity=".4" />
      <path d="M65 151c9 113 69 154 155 154s145-41 155-154" fill="#c6bba3" />
      <path d="M82 182c21 67 65 102 138 102s117-35 138-102" stroke="#817860" strokeWidth="3" />
      <ellipse cx="220" cy="148" rx="158" ry="102" fill="#ede1c4" />
      <ellipse cx="220" cy="149" rx="140" ry="85" fill={`url(#${gradientId})`} />
      <g stroke="#d6b477" strokeWidth="5" opacity=".8">
        <path d="M127 145c30-55 158-23 139 10s-135-6-126 32 121 21 140-14M127 167c-14 20 57 65 100 43s-68-32-58-53 101-10 133 18M137 122c26-30 131-32 146-3s-98 37-83 61 99 5 112-12" />
      </g>
      <path d="m104 96 46-24 25 54-47 23Z" fill="#263e2d" />
      <path d="m108 99 38-19m-31 31 36-20m-29 31 33-19" stroke="#486045" strokeWidth="3" />
      <ellipse cx="291" cy="117" rx="37" ry="29" transform="rotate(28 291 117)" fill="#f5e5b9" />
      <ellipse cx="294" cy="119" rx="19" ry="16" transform="rotate(28 294 119)" fill="#e5a13d" />
      <ellipse cx="294" cy="119" rx="11" ry="9" fill="#d98829" />
      <path d="M252 180c14-31 52-29 65-7s-10 45-37 39-37-13-28-32Z" fill="#bb7860" />
      <path d="M266 182c-2-18 39-13 34 4s-33 11-34-4Z" stroke="#dfb79b" strokeWidth="6" />
      <g fill="#789361">
        <rect x="197" y="102" width="20" height="7" rx="2" transform="rotate(22 197 102)" />
        <rect x="211" y="117" width="23" height="7" rx="2" transform="rotate(-20 211 117)" />
        <rect x="185" y="119" width="18" height="6" rx="2" />
        <rect x="228" y="100" width="16" height="6" rx="2" transform="rotate(50 228 100)" />
      </g>
      <path
        d="m283 70 99-53m-91 65 101-50"
        stroke="#c29965"
        strokeWidth="7"
        strokeLinecap="round"
      />
      {!small && (
        <g stroke="#d3c2a0" opacity=".35" strokeWidth="2" strokeLinecap="round">
          <path d="M185 47c-19-23 19-24 2-46M215 39c-20-20 18-27 5-38M247 46c-16-15 6-23 3-33" />
        </g>
      )}
    </svg>
  );
}
function Layout({ children }: { children: ReactNode }) {
  const lang = useLang();
  const location = useLocation();
  const navigate = useNavigate();
  const { data: session } = useSession();
  const [error, setError] = useState('');
  const navigationRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const navigation = navigationRef.current;
    const activeTab = navigation?.querySelector<HTMLElement>('[aria-current="page"]');
    if (navigation && activeTab) {
      navigation.scrollLeft =
        activeTab.offsetLeft - (navigation.clientWidth - activeTab.offsetWidth) / 2;
    }
  }, [location.pathname]);
  useEffect(() => {
    document.documentElement.lang = lang === 'zh-tw' ? 'zh-Hant' : lang === 'zh' ? 'zh-Hans' : lang;
    document.title = `Ramen Atlas · ${t(lang, 'mapTitle')}`;
    setError('');
    if (location.hash)
      requestAnimationFrame(() =>
        document.getElementById(location.hash.slice(1))?.scrollIntoView(),
      );
    else window.scrollTo(0, 0);
  }, [lang, location.pathname, location.hash]);
  const switchLanguage = (next: string) => {
    const parts = location.pathname.split('/');
    if (languages.includes(parts[1] as Lang)) parts[1] = next;
    else parts.splice(1, 0, next);
    const search = new URLSearchParams(location.search);
    if (search.has('next')) search.set('next', authDestination(search.get('next'), next as Lang));
    navigate(parts.join('/') + (search.size ? `?${search}` : '') + location.hash);
  };
  return (
    <>
      <a className="skip" href="#main">
        {t(lang, 'skip')}
      </a>
      <header className="header">
        <Link className="brand" to={`/${lang}/`} aria-label="Ramen Atlas">
          <span className="brand-icon">
            <Soup size={25} />
          </span>
          <span>
            RAMEN <b>ATLAS</b>
            <small>東京ラーメン地図</small>
          </span>
        </Link>
        <nav className="header-nav" ref={navigationRef} aria-label={t(lang, 'explore')}>
          {(
            [
              { path: '', label: 'explore', icon: Compass },
              { path: 'michelin', label: 'michelinTab', icon: Trophy },
              { path: 'bib', label: 'bibTab', icon: Award },
              { path: 'me', label: 'myMap', icon: Map },
            ] as const
          ).map(({ path, label, icon: Icon }) => {
            const target = `/${lang}/${path}`;
            const active = location.pathname.replace(/\/$/, '') === target.replace(/\/$/, '');
            return (
              <Link
                key={path}
                className={`header-tab${active ? ' active' : ''}`}
                aria-current={active ? 'page' : undefined}
                to={target}
              >
                <Icon size={17} aria-hidden="true" />
                <span>{t(lang, label)}</span>
              </Link>
            );
          })}
        </nav>
        <div className="header-actions">
          <label className="language-picker">
            <Globe2 size={15} />
            <select
              aria-label={t(lang, 'language')}
              value={lang}
              onChange={(e) => switchLanguage(e.target.value)}
            >
              {languages.map((l) => (
                <option key={l} value={l}>
                  {languageNames[l]}
                </option>
              ))}
            </select>
          </label>
          {session ? (
            <button
              className="login-button"
              onClick={async () => {
                const result = await auth.signOut();
                if (result.error) setError(errorText(lang, result.error.code || ''));
                else navigate(`/${lang}/`);
              }}
            >
              <CircleUserRound size={17} />
              <span>{t(lang, 'logout')}</span>
            </button>
          ) : (
            <Link className="login-button" to={`/${lang}/login`}>
              <CircleUserRound size={17} />
              <span>{t(lang, 'login')}</span>
            </Link>
          )}
        </div>
      </header>
      {error && (
        <p className="error global-error" role="alert">
          {error}
        </p>
      )}
      <main id="main">{children}</main>
      <footer>
        <Link className="footer-brand" to={`/${lang}/`}>
          <Soup size={20} /> RAMEN ATLAS
        </Link>
        <span>{t(lang, 'footer')}</span>
        <details>
          <summary>{t(lang, 'privacy')}</summary>
          <p>{t(lang, 'privacyBody')}</p>
        </details>
        <small>© {new Date().getFullYear()} Ramen Atlas</small>
      </footer>
    </>
  );
}
function DatasetNotice({ className }: { className?: string }) {
  const lang = useLang();
  const { data } = useData<{ sample: boolean }>('/api/config');
  return <p className={className}>{t(lang, data?.sample === false ? 'verifyInfo' : 'sample')}</p>;
}
function Home() {
  const lang = useLang();
  const [soup, setSoup] = useState('');
  const [area, setArea] = useState('');
  const [tier, setTier] = useState<'history' | 'bib' | 'all'>('history');
  const [year, setYear] = useState('');
  const all = useData<{ shops: Shop[]; areas: string[] }>('/api/shops');
  const allShops = all.data?.shops || [];
  const history = allShops.filter(hasMichelinHistory);
  const awards = allShops.filter(hasBibHistory);
  const cohort =
    tier === 'history'
      ? history
      : tier === 'bib'
        ? awards.filter((s) => bibInYear(s, year))
        : allShops;
  const shops = cohort.filter((s) => (!soup || s.soup_type === soup) && (!area || s.area === area));
  const pending = !all.data && all.loading;
  return (
    <>
      <section id="explore" className="explore-section home-explore" aria-labelledby="home-title">
        <div className="section-heading">
          <h1 id="home-title">{t(lang, 'mapTitle')}</h1>
          <span className="result-count" role="status" aria-live="polite">
            {pending ? (
              <span className="count-skeleton" aria-label={t(lang, 'loading')} />
            ) : all.error ? (
              t(lang, 'error')
            ) : (
              `${shops.length} ${t(lang, 'found')}`
            )}
          </span>
        </div>
        <div className="map-tiers" role="group" aria-label={t(lang, 'mapCollections')}>
          {(
            [
              { value: 'history', label: 'historyFilter', icon: Trophy, count: history.length },
              { value: 'bib', label: 'bibFilter', icon: Award, count: awards.length },
              { value: 'all', label: 'allFilter', icon: Map, count: allShops.length },
            ] as const
          ).map(({ value, label, icon: Icon, count }) => (
            <button
              key={value}
              className={`header-tab${tier === value ? ' active' : ''}`}
              aria-pressed={tier === value}
              onClick={() => setTier(value)}
            >
              <Icon size={17} aria-hidden="true" />
              <span>{t(lang, label)}</span>
              {pending ? (
                <span className="count-skeleton" aria-label={t(lang, 'loading')} />
              ) : (
                all.data && <span className="tier-count">{count}</span>
              )}
            </button>
          ))}
        </div>
        <div className="filters">
          {tier === 'bib' && <BibYearFilter value={year} onChange={setYear} />}
          <label>
            <Soup size={16} />
            <select
              aria-label={t(lang, 'soup')}
              value={soup}
              onChange={(e) => setSoup(e.target.value)}
            >
              <option value="">{t(lang, 'allSoups')}</option>
              {soupTypes.map((s) => (
                <option key={s} value={s}>
                  {soupName(lang, s)}
                </option>
              ))}
            </select>
          </label>
          <label>
            <MapPin size={16} />
            <select
              aria-label={t(lang, 'area')}
              value={area}
              onChange={(e) => setArea(e.target.value)}
            >
              <option value="">{t(lang, 'allAreas')}</option>
              {(all.data?.areas || []).map((a) => (
                <option key={a} value={a}>
                  {areaName(lang, a)}
                </option>
              ))}
            </select>
          </label>
          {(soup || area || (tier === 'bib' && year)) && (
            <button
              className="text-button"
              onClick={() => {
                setSoup('');
                setArea('');
                setYear('');
              }}
            >
              <X size={14} />
              {t(lang, 'reset')}
            </button>
          )}
        </div>
        <div className="map-layout">
          <RamenMap shops={shops} lang={lang} />
          {pending && (
            <div className="map-loading-overlay" role="status">
              <Message loading />
            </div>
          )}
        </div>
        <p className="map-tier-note">
          {t(
            lang,
            tier === 'history' ? 'historyFilterNote' : tier === 'bib' ? 'bibFilterNote' : 'mapSub',
          )}
        </p>
        <div className="map-list" aria-busy={pending}>
          {all.error ? (
            <Message error={all.error} retry={all.reload} />
          ) : pending ? (
            <Message loading />
          ) : !shops.length ? (
            <div className="state">
              <Soup size={32} />
              <p>{t(lang, 'noResults')}</p>
            </div>
          ) : (
            shops.map((s, i) => (
              <div className="map-list-item" key={s.id}>
                <Link className="map-list-row" to={`/${lang}/shops/${s.id}`}>
                  <span className="row-number">{String(i + 1).padStart(2, '0')}</span>
                  <div>
                    <div className="row-meta">
                      {areaName(lang, s.area)} · {soupName(lang, s.soup_type)}
                    </div>
                    <h3 lang="ja">{s.name_ja}</h3>
                    {lang !== 'ja' && <p>{localized(s, 'name', lang)}</p>}
                    <Rating shop={s} />
                    <Badge shop={s} />
                    <HistoryStatus shop={s} />
                  </div>
                  <ChevronRight size={18} />
                </Link>
                <ShopActions shop={s} />
              </div>
            ))
          )}
        </div>
      </section>
      <section className="home-intro">
        <div>
          <h2>
            {t(lang, 'hero1')} <em>{t(lang, 'hero2')}</em>
          </h2>
          <p>{t(lang, 'heroBody')}</p>
          {all.data && (
            <p className="hero-stats">
              {t(lang, 'heroStats')
                .replace('{bib}', String(awards.length))
                .replace('{total}', String(allShops.length))}
            </p>
          )}
          <DatasetNotice />
        </div>
        <Link className="button" to={`/${lang}/register`}>
          {t(lang, 'joinMap')}
          <ArrowRight size={17} />
        </Link>
      </section>
      <HomeAtlas />
    </>
  );
}
function AwardPage({ kind }: { kind: 'michelin' | 'bib' }) {
  const lang = useLang();
  const [year, setYear] = useState('');
  const result = useData<{ shops: Shop[] }>('/api/shops');
  const shops = (result.data?.shops || [])
    .filter(kind === 'michelin' ? hasMichelinHistory : (shop) => bibInYear(shop, year))
    .sort((a, b) => Number(b.michelin === 'bib_gourmand') - Number(a.michelin === 'bib_gourmand'));
  return (
    <div className="page award-page">
      <section className="award-page-intro" aria-labelledby="award-page-title">
        <div className="eyebrow">
          <Trophy size={20} aria-hidden="true" />
          {t(lang, 'historyCollection')}
        </div>
        <h1 id="award-page-title">{t(lang, kind === 'michelin' ? 'michelinTab' : 'bibTab')}</h1>
        <p>{t(lang, kind === 'michelin' ? 'michelinHistoryIntro' : 'bibHistoryIntro')}</p>
      </section>
      {kind === 'bib' && (
        <div className="filters">
          <BibYearFilter value={year} onChange={setYear} />
        </div>
      )}
      {result.loading || result.error ? (
        <Message loading={result.loading} error={result.error} retry={result.reload} />
      ) : (
        <>
          <p className="award-count" role="status">
            {shops.length} {t(lang, 'found')}
          </p>
          {shops.length ? (
            <div className="card-grid">
              {shops.map((shop, index) => (
                <ShopCard key={shop.id} shop={shop} index={index} />
              ))}
            </div>
          ) : (
            <p className="state">{t(lang, 'noResults')}</p>
          )}
        </>
      )}
    </div>
  );
}
function HomeAtlas() {
  const lang = useLang();
  const { data: session, isPending } = useSession();
  return (
    <section className="home-atlas panel" aria-labelledby="home-atlas-title">
      <div className="section-heading">
        <div>
          <span className="section-kicker">04 / {t(lang, 'myMap')}</span>
          <h2 id="home-atlas-title">{t(lang, 'myMap')}</h2>
          <p>{t(lang, session ? 'atlasBody' : 'joinMapBody')}</p>
        </div>
        <Map size={28} />
      </div>
      {isPending ? (
        <Message loading />
      ) : session ? (
        <HomeAtlasProgress key={session.user.id} />
      ) : (
        <div className="home-atlas-actions">
          <Link className="button" to={`/${lang}/register`}>
            {t(lang, 'joinMap')} <ArrowRight size={17} />
          </Link>
          <Link className="text-button" to={`/${lang}/login?next=/${lang}/me`}>
            {t(lang, 'login')}
          </Link>
        </div>
      )}
    </section>
  );
}
function HomeAtlasProgress() {
  const lang = useLang();
  const result = useData<Atlas>('/api/me/checkins');
  if (!result.data)
    return <Message loading={result.loading} error={result.error} retry={result.reload} />;
  const data = result.data;
  return (
    <>
      <div className="atlas-stats">
        <div>
          <strong>
            {data.visited}
            <span> / {data.target}</span>
          </strong>
          <p>{t(lang, 'visited')}</p>
        </div>
        <AtlasProgress visited={data.visited} target={data.target} />
      </div>
      <div className="home-atlas-actions">
        <Link className="button" to={`/${lang}/me`}>
          {t(lang, 'myMap')} <ArrowRight size={17} />
        </Link>
        <ShareAtlas username={data.user.username} />
      </div>
    </>
  );
}
function AtlasProgress({ visited, target }: { visited: number; target: number }) {
  const lang = useLang();
  const percentage = target > 0 ? Math.min(100, (visited / target) * 100) : 0;
  return (
    <div className="progress-block">
      <div
        className="progress"
        role="progressbar"
        aria-label={t(lang, 'visited')}
        aria-valuemin={0}
        aria-valuemax={target}
        aria-valuenow={Math.min(target, visited)}
      >
        <span style={{ width: `${percentage}%` }} />
      </div>
      <span>{percentage.toFixed(1)}%</span>
    </div>
  );
}
function ShareAtlas({ username }: { username: string }) {
  const lang = useLang();
  const [copied, setCopied] = useState(false);
  const [fallback, setFallback] = useState(false);
  const shareUrl = `${location.origin}/${lang}/u/${username}`;
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 3000);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <div className="share-atlas">
      <button
        className="button secondary"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(shareUrl);
            setCopied(true);
            setFallback(false);
          } catch {
            setFallback(true);
          }
        }}
      >
        {copied ? <Check size={17} /> : <Share2 size={17} />}
        {t(lang, copied ? 'copied' : 'share')}
      </button>
      {fallback && (
        <label className="share-fallback">
          {t(lang, 'copyFallback')}
          <input readOnly value={shareUrl} onFocus={(e) => e.currentTarget.select()} />
        </label>
      )}
    </div>
  );
}
function CheckinForm({
  shop,
  review,
  onSaved,
  onClose,
}: {
  shop: Shop;
  review: Checkin | null;
  onSaved: () => void;
  onClose: () => void;
}) {
  const lang = useLang();
  const dialog = useRef<HTMLDialogElement>(null);
  const [rating, setRating] = useState(review?.rating ?? 0);
  useEffect(() => {
    const previousFocus = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    const modal = dialog.current;
    modal?.showModal();
    document.body.style.overflow = 'hidden';
    return () => {
      modal?.close();
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus();
    };
  }, []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState('');
  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview);
    },
    [preview],
  );
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    setBusy(true);
    setError('');
    try {
      const data = new FormData(form);
      data.set('shop_id', shop.id);
      data.set('rating', String(rating));
      if (review) data.set('preserve_photo', 'true');
      const photo = data.get('photo');
      if (photo instanceof File && photo.size) data.set('photo', await preparePhoto(photo));
      else data.delete('photo');
      await api('/api/checkins', { method: 'POST', body: data });
      onSaved();
    } catch (err) {
      setError(errorText(lang, err instanceof ApiError ? err.code : 'SERVER_ERROR'));
    } finally {
      setBusy(false);
    }
  }
  return (
    <dialog
      ref={dialog}
      className="rating-dialog checkin-form panel"
      id="checkin"
      aria-labelledby="rating-dialog-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <div className="panel-heading">
        <h2 id="rating-dialog-title">{t(lang, review ? 'myRating' : 'checkin')}</h2>
        <button
          type="button"
          className="dialog-close"
          aria-label={t(lang, 'close')}
          disabled={busy}
          onClick={onClose}
        >
          <X size={22} />
        </button>
      </div>
      <p className="rating-shop-name">{shop.name_ja}</p>
      <form onSubmit={submit}>
        <fieldset disabled={busy}>
          <legend>{t(lang, 'rating')} · 1–5</legend>
          <p className="rating-hint">{t(lang, 'chooseRating')}</p>
          <div className="star-picker" role="radiogroup" aria-label={t(lang, 'rating')}>
            {[1, 2, 3, 4, 5].map((n) => (
              <label key={n}>
                <input
                  type="radio"
                  required
                  name="rating"
                  value={n}
                  checked={rating === n}
                  onChange={() => setRating(n)}
                  aria-label={`${n} / 5`}
                />
                <Star fill={n <= rating ? 'currentColor' : 'none'} size={32} />
              </label>
            ))}
            <span>{rating || '—'} / 5</span>
          </div>
          <label>
            {t(lang, 'comment')}
            <textarea
              name="comment"
              aria-label={t(lang, 'comment')}
              defaultValue={review?.comment ?? ''}
              maxLength={1000}
              rows={4}
              placeholder={t(lang, 'commentPlaceholder')}
            />
          </label>
          <label>
            {t(lang, 'date')}
            <input
              required
              type="date"
              name="visited_at"
              max={today()}
              defaultValue={review?.visited_at ?? today()}
            />
          </label>
          <label className="photo-input">
            <Camera size={19} />
            {t(lang, 'photo')}
            <input
              type="file"
              name="photo"
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => {
                setError('');
                const file = e.target.files?.[0];
                if (file && file.size > 5 * 1024 * 1024) {
                  setError(t(lang, 'tooLarge'));
                  e.target.value = '';
                  setPreview('');
                } else setPreview(file ? URL.createObjectURL(file) : '');
              }}
            />
          </label>
          <p className="hint">{t(lang, 'photoHint')}</p>
          {(preview || review?.photo_url) && (
            <img
              className="photo-preview"
              src={preview || review!.photo_url!}
              alt={t(lang, 'photoAlt')}
            />
          )}
          <p className="public-notice">{t(lang, 'publicNotice')}</p>
          <button className="button wide" type="submit" disabled={busy}>
            {busy ? t(lang, 'saving') : t(lang, 'save')}
            <Check size={17} />
          </button>
        </fieldset>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </form>
    </dialog>
  );
}
function RatingSummary({ detail }: { detail: ShopDetail }) {
  const lang = useLang();
  const count = detail.count ?? detail.shop.rating_count ?? 0;
  const avg = detail.avg ?? detail.shop.average_rating;
  return (
    <section className="rating-summary panel" aria-label={t(lang, 'ratingSummary')}>
      <h2>{t(lang, 'ratingSummary')}</h2>
      <div className="rating-summary-body">
        <div className="rating-score">
          <strong>{count ? Number(avg).toFixed(1) : '—'}</strong>
          <span className="summary-stars" aria-hidden="true">
            <span>★★★★★</span>
            <span className="filled-stars" style={{ width: `${(avg ?? 0) * 20}%` }}>
              ★★★★★
            </span>
          </span>
          <span>
            {count
              ? t(lang, 'ratingCount').replace('{count}', String(count))
              : t(lang, 'noRatings')}
          </span>
        </div>
        <div className="rating-distribution">
          {[5, 4, 3, 2, 1].map((stars) => {
            const n = detail.rating_distribution?.[stars] ?? 0;
            const percent = count ? (n / count) * 100 : 0;
            return (
              <div className="distribution-row" key={stars} data-stars={stars}>
                <span>{t(lang, 'starLevel').replace('{stars}', String(stars))}</span>
                <meter
                  min={0}
                  max={count || 1}
                  value={n}
                  aria-label={t(lang, 'starLevel').replace('{stars}', String(stars))}
                />
                <span>
                  {n} · {percent.toFixed(1)}%
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

function CheckinList({ checkins }: { checkins: Checkin[] }) {
  const lang = useLang();
  return (
    <div className="checkin-list">
      {checkins.map((c) => (
        <article className="checkin-entry" key={c.id}>
          <div className="entry-top">
            <span className="avatar">
              <Soup size={19} />
            </span>
            <div>
              <b>{c.username}</b>
              <time dateTime={c.created_at || c.visited_at}>
                {new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeStyle: 'short' }).format(
                  new Date(c.created_at || `${c.visited_at}T12:00:00`),
                )}
              </time>
            </div>
            <span className="entry-rating">
              <Star size={14} fill="currentColor" />
              {c.rating}/5
            </span>
          </div>
          {c.comment && <p className="entry-comment">{c.comment}</p>}
          {c.photo_url && (
            <a href={c.photo_url} target="_blank" rel="noopener noreferrer">
              <img src={c.photo_url} loading="lazy" alt={t(lang, 'photoAlt')} />
            </a>
          )}
        </article>
      ))}
    </div>
  );
}
function ShopPage() {
  const { id } = useParams();
  const lang = useLang();
  const location = useLocation();
  const navigate = useNavigate();
  const { data: session } = useSession();
  const [saved, setSaved] = useState(false);
  const closeRating = () => navigate(location.pathname, { replace: true });
  const result = useData<ShopDetail>(`/api/shops/${encodeURIComponent(id || '')}`);
  const [extra, setExtra] = useState<Checkin[]>([]);
  const [offset, setOffset] = useState<number | null>(null);
  const [moreBusy, setMoreBusy] = useState(false);
  const [moreError, setMoreError] = useState(false);
  useEffect(() => {
    setExtra([]);
    setOffset(result.data?.nextOffset ?? null);
  }, [result.data]);
  if (!result.data)
    return <Message loading={result.loading} error={result.error} retry={result.reload} />;
  const { shop, checkins } = result.data;
  return (
    <div className="page">
      <Link className="back-link" to={`/${lang}/#explore`}>
        <ArrowLeft size={16} />
        {t(lang, 'back')}
      </Link>
      <div className="shop-hero">
        <div>
          <div className="eyebrow">
            {areaName(lang, shop.area)} <span /> {soupName(lang, shop.soup_type)}
          </div>
          <h1 lang="ja">{shop.name_ja}</h1>
          {lang !== 'ja' && <p className="shop-translation">{localized(shop, 'name', lang)}</p>}
          <Badge shop={shop} />
          <HistoryStatus shop={shop} />
          <p className="shop-intro">{localized(shop, 'intro', lang)}</p>
          {hasAwards(shop) && (
            <section className="shop-awards" aria-labelledby="shop-awards-title">
              <Trophy size={24} aria-hidden="true" />
              <div>
                <h2 id="shop-awards-title">{t(lang, 'awardsTitle')}</h2>
                <p>{localized(shop, 'awards', lang) || shop.awards_ja}</p>
              </div>
            </section>
          )}
          <Rating shop={shop} />
          <ShopActions shop={shop} />
        </div>
        <div className="detail-art">
          <ShopPhoto shop={shop} />
        </div>
      </div>
      <div className="detail-layout">
        <div>
          <OnlineIntroduction shop={shop} resources={result.data.resources} lang={lang} />
          <div className="shop-facts panel">
            <div>
              <TrainFront size={20} />
              <span>
                {t(lang, 'station')}
                <b>{shop.station}</b>
              </span>
            </div>
            <div>
              <Soup size={20} />
              <span>
                {t(lang, 'soup')}
                <b>{soupName(lang, shop.soup_type)}</b>
              </span>
            </div>
            <div>
              <span className="yen">¥</span>
              <span>
                {t(lang, 'price')}
                <b>{['', '< ¥1,000', '¥1,000–1,999', '≥ ¥2,000'][shop.price_band]}</b>
              </span>
            </div>
          </div>
          <RamenMap shops={[shop]} lang={lang} />
          <a
            className="directions"
            href={`https://www.openstreetmap.org/directions?to=${shop.lat}%2C${shop.lng}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            <MapPin size={16} />
            {t(lang, 'directions')}
            <ArrowRight size={16} />
          </a>
        </div>
        <div className="shop-reviews">
          <RatingSummary detail={result.data} />
          {saved && (
            <p className="success" role="status">
              {t(lang, 'saved')}
            </p>
          )}
          <h2 className="notes-heading">
            {t(lang, 'reviews')}
            <span>{shop.rating_count}</span>
          </h2>
          {checkins.length ? (
            <CheckinList checkins={[...checkins, ...extra]} />
          ) : (
            <div className="empty-notes">
              <Soup size={28} />
              <p>{t(lang, 'emptyCheckins')}</p>
            </div>
          )}
          {offset !== null && (
            <button
              className="button secondary"
              disabled={moreBusy}
              onClick={async () => {
                setMoreBusy(true);
                setMoreError(false);
                try {
                  const next = await api<{ checkins: Checkin[]; nextOffset: number | null }>(
                    `/api/shops/${shop.id}?offset=${offset}`,
                  );
                  setExtra((prev) => [...prev, ...next.checkins]);
                  setOffset(next.nextOffset);
                } catch {
                  setMoreError(true);
                } finally {
                  setMoreBusy(false);
                }
              }}
            >
              {moreBusy ? t(lang, 'loading') : t(lang, 'more')}
            </button>
          )}
          {moreError && (
            <p className="error" role="alert">
              {t(lang, 'error')}
            </p>
          )}
        </div>
        <DatasetNotice className="sample-note" />
      </div>
      <RelatedVideos key={shop.id} videos={result.data.resources?.videos} lang={lang} />
      {session && location.hash === '#checkin' && !result.loading && (
        <CheckinForm
          key={shop.id}
          shop={shop}
          review={result.data.my_review}
          onClose={closeRating}
          onSaved={() => {
            closeRating();
            setSaved(true);
            refreshShops();
          }}
        />
      )}
    </div>
  );
}
function authDestination(value: string | null, lang: Lang) {
  const match = value?.match(/^\/(?:ja|zh|zh-tw|ko|en)\/(me|shops\/[a-z0-9-]+(?:#checkin)?)$/);
  return `/${lang}/${match ? match[1] : 'me'}`;
}
function AuthPage() {
  const lang = useLang();
  const location = useLocation();
  const register = location.pathname.endsWith('/register');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const config = useData<{ google: boolean }>('/api/config');
  const next = authDestination(new URLSearchParams(location.search).get('next'), lang);
  useEffect(() => setError(''), [register]);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError('');
    setBusy(true);
    const data = new FormData(e.currentTarget);
    try {
      const email = String(data.get('email'));
      const password = String(data.get('password'));
      const result = register
        ? await auth.signUp.email({
            email,
            password,
            name: String(data.get('username')),
            username: String(data.get('username')).toLowerCase(),
          })
        : await auth.signIn.email({ email, password });
      if (result.error) setError(errorText(lang, result.error.code || ''));
      else window.location.assign(next);
    } catch {
      setError(t(lang, 'error'));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="auth-page">
      <div className="auth-story">
        <span className="eyebrow">{t(lang, 'myMap')}</span>
        <h1>{t(lang, register ? 'joinTitle' : 'welcome')}</h1>
        <p>{t(lang, 'authBody')}</p>
        <BowlArt />
        <span className="auth-coordinate">TOKYO / 35°40′ N 139°45′ E</span>
      </div>
      <section className="auth-form panel">
        <span className="brand-icon">
          <Soup size={25} />
        </span>
        <h2>{t(lang, register ? 'register' : 'login')}</h2>
        <form onSubmit={submit}>
          <fieldset disabled={busy}>
            {register && (
              <label>
                {t(lang, 'username')}
                <input
                  aria-label={t(lang, 'username')}
                  aria-describedby="username-hint"
                  name="username"
                  autoComplete="username"
                  required
                  minLength={3}
                  maxLength={30}
                  pattern="[A-Za-z0-9_]+"
                  placeholder="ramen_explorer"
                />
                <small id="username-hint" className="hint">
                  {t(lang, 'usernameHint')}
                </small>
              </label>
            )}
            <label>
              {t(lang, 'email')}
              <input
                type="email"
                name="email"
                autoComplete="email"
                maxLength={254}
                required
                placeholder="you@example.com"
              />
            </label>
            <label>
              {t(lang, 'password')}
              <input
                type="password"
                name="password"
                autoComplete={register ? 'new-password' : 'current-password'}
                minLength={8}
                maxLength={128}
                required
                placeholder={t(lang, 'passwordHint')}
              />
            </label>
            <button className="button wide" type="submit">
              {busy ? t(lang, 'working') : t(lang, register ? 'register' : 'login')}
              <ArrowRight size={17} />
            </button>
          </fieldset>
        </form>
        {config.data?.google && (
          <button
            className="button secondary wide"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                const result = await auth.signIn.social({ provider: 'google', callbackURL: next });
                if (result.error) setError(errorText(lang, result.error.code || ''));
              } catch {
                setError(t(lang, 'error'));
              } finally {
                setBusy(false);
              }
            }}
          >
            {t(lang, 'google')}
          </button>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <p className="auth-toggle">
          {t(lang, register ? 'haveAccount' : 'needAccount')}{' '}
          <Link to={`/${lang}/${register ? 'login' : 'register'}?next=${encodeURIComponent(next)}`}>
            {t(lang, register ? 'login' : 'register')}
          </Link>
        </p>
        <p className="hint">{t(lang, 'privacyBody')}</p>
      </section>
    </div>
  );
}
function MyMapGate() {
  const lang = useLang();
  const { data: session, isPending } = useSession();
  if (isPending) return <Message loading />;
  if (!session) return <Navigate replace to={`/${lang}/login?next=/${lang}/me`} />;
  return <AtlasPage own />;
}
function AtlasPage({ own = false }: { own?: boolean }) {
  const lang = useLang();
  const { username } = useParams();
  const result = useData<Atlas>(
    own ? '/api/me/checkins' : `/api/users/${encodeURIComponent(username || '')}/map`,
  );
  const all = useData<{ shops: Shop[] }>('/api/shops');
  const visited = useMemo(() => new Set(result.data?.shops.map((s) => s.id) || []), [result.data]);
  if (!result.data)
    return <Message loading={result.loading} error={result.error} retry={result.reload} />;
  const data = result.data;
  return (
    <div className="page atlas-page">
      <div className="atlas-heading">
        <div>
          <span className="eyebrow">{t(lang, own ? 'myMap' : 'publicMap')}</span>
          <h1>{own ? t(lang, 'atlasTitle') : `@${data.user.username}`}</h1>
          <p>{t(lang, 'atlasBody')}</p>
        </div>
        {own && <ShareAtlas username={data.user.username} />}
      </div>
      <div className="atlas-stats">
        <div>
          <strong>
            {data.visited}
            <span> / {data.target}</span>
          </strong>
          <p>{t(lang, 'visited')}</p>
        </div>
        {own && (
          <div>
            <strong>{data.checkins?.length || 0}</strong>
            <p>{t(lang, 'totalCheckins')}</p>
          </div>
        )}
        <AtlasProgress visited={data.visited} target={data.target} />
      </div>
      <RamenMap
        shops={own ? all.data?.shops || data.shops : data.shops}
        lang={lang}
        visited={visited}
        personal
      />
      <div className="map-legend">
        <span>
          <i className="legend-dot lit" />
          {t(lang, 'lit')}
        </span>
        {own && (
          <span>
            <i className="legend-dot muted" />
            {t(lang, 'unvisited')}
          </span>
        )}
      </div>
      {own && <WantList />}
      {data.shops.length ? (
        <>
          <h2 className="notes-heading">
            {t(lang, 'visited')}
            <span>{data.visited}</span>
          </h2>
          <div className="card-grid">
            {data.shops.map((s, i) => (
              <ShopCard key={s.id} shop={s} index={i} />
            ))}
          </div>
        </>
      ) : (
        <div className="empty-atlas">
          <Soup size={40} />
          <p>{t(lang, 'emptyMap')}</p>
          <Link className="button" to={`/${lang}/`}>
            {t(lang, 'start')}
            <ArrowRight size={16} />
          </Link>
        </div>
      )}
      <DatasetNotice className="sample-note" />
    </div>
  );
}
function App() {
  return (
    <BrowserRouter>
      <SessionProvider>
        <Layout>
          <Routes>
            <Route path="/" element={<Navigate to="/ja/" replace />} />
            {languages.map((l) => (
              <Route key={l} path={`/${l}`}>
                <Route index element={<Home />} />
                <Route path="michelin" element={<AwardPage kind="michelin" />} />
                <Route path="bib" element={<AwardPage kind="bib" />} />
                <Route path="shops/:id" element={<ShopPage />} />
                <Route path="login" element={<AuthPage />} />
                <Route path="register" element={<AuthPage />} />
                <Route path="me" element={<MyMapGate />} />
                <Route path="u/:username" element={<AtlasPage />} />
              </Route>
            ))}
            <Route path="/u/:username" element={<AtlasPage />} />
            <Route path="*" element={<Message error={new ApiError('NOT_FOUND', 404)} />} />
          </Routes>
        </Layout>
      </SessionProvider>
    </BrowserRouter>
  );
}
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
