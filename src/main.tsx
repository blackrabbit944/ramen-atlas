import { ShopSubmission, SubmissionLink } from './components/ShopSubmission';
import { AccountAvatar } from './components/AccountAvatar';
import { AccountMenu } from './components/AccountMenu';
import { CheckinPhotos } from './components/CheckinPhotos';
import {
  StrictMode,
  useEffect,
  createContext,
  useContext,
  useMemo,
  useState,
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
  tokyoWards,
  errorText,
  type Lang,
} from './i18n';
import { api, ApiError, auth } from './api';
import {
  localized,
  type Shop,
  type Checkin,
  type Atlas,
  type ShopDetail,
  type PopularUser,
} from './types';
import {
  hasAwards,
  hasBibHistory,
  hasMichelinHistory,
  bibInYear,
  michelinEditions,
} from './awards';
import { OnlineIntroduction, RelatedVideos } from './ShopResources';
import { ShopPhoto } from './components/ShopPhoto';
import { LineDot, ShopAccessPanel, TransitSummary } from './components/ShopAccess';
import { ShopGoogleMap, ShopReadingLinks, googleEmbedUrl } from './components/ShopGuide';
import { railLines, railLineName, servesLine } from './transit';
import { languageForTag } from './language-detection';
import { branding } from './branding';
import { mapMarkerIcons } from './map-markers';
import { AtlasSelect } from './components/AtlasSelect';
import { CheckinDialog } from './components/CheckinDialog';
import { RamenJournal } from './components/RamenJournal';
import { Tabs } from 'radix-ui';
import { matchesShopName } from './shop-search';
import { journalText } from './components/journal-copy';
import { Button } from './components/ui/button';
import { Input } from './components/ui/input';
import { Label } from './components/ui/label';
import { Badge as UiBadge } from './components/ui/badge';
import { Progress } from './components/ui/progress';
import { Skeleton } from './components/ui/skeleton';
import { Collapsible, CollapsibleTrigger, CollapsibleContent } from './components/ui/collapsible';
import './theme.css';
import './styles.css';
import './chrome.css';
import './components/popular-users.css';
import './ink.css';
import { googleAuthText, googleAuthError } from './components/google-auth-copy';
import { verificationText } from './components/email-verification-copy';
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
            <Button variant="outline" className="button secondary" onClick={retry}>
              {t(lang, 'retry')}
            </Button>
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
  return (
    <UiBadge
      variant="outline"
      className={`badge history-status status-${shop.history_status} whitespace-normal`}
    >
      {t(lang, key)}
    </UiBadge>
  );
}
function BibYearFilter({ value, onChange }: { value: string; onChange: (year: string) => void }) {
  const lang = useLang();
  return (
    <div className="bib-year-filter">
      <AtlasSelect
        label={t(lang, 'guideYear')}
        className="w-full"
        value={value}
        onValueChange={onChange}
        icon={<CalendarDays size={16} aria-hidden="true" />}
        options={[
          { value: '', label: t(lang, 'allGuideYears') },
          ...michelinEditions.map((year) => ({ value: String(year), label: String(year) })),
        ]}
      />
    </div>
  );
}
function Badge({ shop }: { shop: Shop }) {
  const lang = useLang();
  return !hasAwards(shop) && shop.michelin !== 'bib_gourmand' ? null : (
    <UiBadge
      variant="ghost"
      className={`badge ${shop.michelin === 'bib_gourmand' ? 'bib_gourmand' : 'award-history-badge'}`}
    >
      <Trophy size={13} aria-hidden="true" />
      {t(lang, shop.michelin === 'bib_gourmand' ? 'currentBib' : 'awardsBadge')}
    </UiBadge>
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
          <ShopPhoto shop={shop} lang={lang} small />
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
      <Button
        variant="ghost"
        size="auto"
        className={`shop-action want-action ${session && shop.want ? 'selected' : ''}`}
        type="button"
        aria-pressed={Boolean(session && shop.want)}
        disabled={busy || isPending}
        onClick={toggleWant}
      >
        <Heart size={17} fill={session && shop.want ? 'currentColor' : 'none'} aria-hidden="true" />
        {t(lang, removable && shop.want ? 'removeWant' : 'want')}
      </Button>
      <Button
        variant="ghost"
        size="auto"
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
      </Button>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
function WantList({ shops }: { shops: Shop[] }) {
  const lang = useLang();
  return (
    <section className="want-list" aria-labelledby="want-list-title">
      <h2 className="notes-heading" id="want-list-title">
        {t(lang, 'wantList')}
        <span>{shops.length}</span>
      </h2>
      {shops.length ? (
        <div className="want-grid">
          {shops.map((shop) => (
            <article className="want-item panel" data-shop-id={shop.id} key={shop.id}>
              <Link to={`/${lang}/shops/${shop.id}`}>
                <div className="want-cover">
                  <ShopPhoto shop={shop} lang={lang} small />
                </div>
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
function Layout({ children }: { children: ReactNode }) {
  const lang = useLang();
  const brand = branding[lang];
  const location = useLocation();
  const navigate = useNavigate();
  const { data: session, refetch } = useSession();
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
    document.title = brand.name;
    setError('');
    if (['#checkin', '#new-checkin'].includes(location.hash)) return;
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
        <div className="header-inner">
          <Link className="brand" data-lang={lang} to={`/${lang}/`} aria-label={brand.name}>
            <span className="brand-icon" aria-hidden="true">
              <Soup size={25} />
            </span>
            <span className="brand-name">{brand.name}</span>
          </Link>
          <div className="header-nav-band">
            <nav className="header-nav" ref={navigationRef} aria-label={t(lang, 'explore')}>
              {(
                [
                  { path: '', label: 'homeTab', icon: Compass },
                  { path: 'michelin', label: 'starTab', icon: Trophy },
                  { path: 'bib', label: 'bibNav', icon: Award },
                  { path: 'me', label: 'myRamenMap', icon: Map },
                ] as const
              ).map(({ path, label, icon: Icon }) => {
                const target = `/${lang}/${path}`;
                const active = location.pathname.replace(/\/$/, '') === target.replace(/\/$/, '');
                return (
                  <Button key={path} asChild variant="ghost" size="auto">
                    <Link
                      className={`header-tab${active ? ' active' : ''}`}
                      aria-current={active ? 'page' : undefined}
                      to={target}
                    >
                      <Icon size={17} aria-hidden="true" />
                      <span className="header-tab-label">{t(lang, label)}</span>
                    </Link>
                  </Button>
                );
              })}
            </nav>
          </div>
          <div className="header-actions">
            {session ? (
              <AccountMenu
                user={session.user}
                lang={lang}
                refresh={refetch}
                onLanguageChange={switchLanguage}
                onLogout={async () => {
                  try {
                    const result = await auth.signOut();
                    if (result.error) setError(errorText(lang, result.error.code || ''));
                    else navigate(`/${lang}/`);
                  } catch {
                    setError(t(lang, 'error'));
                  }
                }}
              />
            ) : (
              <>
                <div className="language-picker">
                  <AtlasSelect
                    label={t(lang, 'language')}
                    className="language-trigger"
                    value={lang}
                    onValueChange={switchLanguage}
                    icon={<Globe2 size={15} aria-hidden="true" className="hidden sm:block" />}
                    options={languages.map((locale) => ({
                      value: locale,
                      label: languageNames[locale],
                    }))}
                  />
                </div>
                <Button asChild variant="ghost" size="auto">
                  <Link
                    className="login-button"
                    to={`/${lang}/login`}
                    aria-label={t(lang, 'login')}
                  >
                    <CircleUserRound size={17} />
                    <span>{t(lang, 'login')}</span>
                  </Link>
                </Button>
              </>
            )}
          </div>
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
          <Soup size={20} aria-hidden="true" /> {brand.name}
        </Link>
        <Collapsible className="footer-privacy">
          <CollapsibleTrigger asChild>
            <Button variant="ghost" size="sm">
              {t(lang, 'privacy')}
            </Button>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <p>{t(lang, 'privacyBody')}</p>
          </CollapsibleContent>
        </Collapsible>
        <small>
          © {new Date().getFullYear()} {brand.name}
        </small>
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
  const [query, setQuery] = useState('');
  const [area, setArea] = useState('');
  const [line, setLine] = useState('');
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
  const shops = (
    tier === 'history'
      ? cohort
      : cohort.filter(
          (s) =>
            (!soup || s.soup_type === soup) && (!area || s.area === area) && servesLine(s, line),
        )
  ).filter((shop) => matchesShopName(shop, query));
  const pending = !all.data && all.loading;
  return (
    <>
      <section id="explore" className="explore-section home-explore" aria-labelledby="home-title">
        <div className="section-heading home-heading">
          <div className="home-heading-copy">
            <span className="atlas-edition">TOKYO / RAMEN ATLAS</span>
            <h1 id="home-title">{t(lang, 'mapTitle')}</h1>
            <p>{t(lang, 'mapSub')}</p>
          </div>
          <div className="home-heading-aside">
            <img
              className="editorial-art"
              src="/illustrations/ramen-diner.png"
              width="1280"
              height="1280"
              alt=""
              aria-hidden="true"
            />
          </div>
        </div>
        <div className="home-search" role="search">
          <label className="sr-only" htmlFor="shop-search">
            {journalText(lang, 'search')}
          </label>
          <Input
            id="shop-search"
            type="search"
            value={query}
            placeholder={journalText(lang, 'search')}
            onChange={(event) => {
              const value = event.target.value;
              if (!query.trim() && value.trim()) {
                setTier('all');
                setSoup('');
                setArea('');
                setLine('');
                setYear('');
              }
              setQuery(value);
            }}
          />
          {query && (
            <Button
              variant="ghost"
              aria-label={journalText(lang, 'clearSearch')}
              onClick={() => setQuery('')}
            >
              <X size={18} />
            </Button>
          )}
          <SubmissionLink lang={lang} />
        </div>
        <div className="filter-panel category-panel">
          <div className="map-tiers" role="group" aria-label={t(lang, 'mapCollections')}>
            {(
              [
                {
                  value: 'history',
                  label: 'historyFilter',
                  shortLabel: 'starCategory',
                  icon: Trophy,
                  count: history.length,
                },
                {
                  value: 'bib',
                  label: 'bibNav',
                  shortLabel: 'bibNav',
                  icon: Award,
                  count: awards.length,
                },
                {
                  value: 'all',
                  label: 'allFilter',
                  shortLabel: 'allFilter',
                  icon: Map,
                  count: allShops.length,
                },
              ] as const
            ).map(({ value, label, shortLabel, icon: Icon, count }) => (
              <Button
                variant="ghost"
                size="auto"
                key={value}
                className={`collection-tab header-tab${tier === value ? ' active' : ''}`}
                aria-label={t(lang, label)}
                aria-pressed={tier === value}
                onClick={() => setTier(value)}
              >
                <span className="collection-meta">
                  <Icon size={17} aria-hidden="true" />
                  {pending ? (
                    <Skeleton className="count-skeleton" aria-label={t(lang, 'loading')} />
                  ) : (
                    all.data && <span className="tier-count">{count}</span>
                  )}
                </span>
                <span className="collection-label">{t(lang, shortLabel)}</span>
              </Button>
            ))}
          </div>
        </div>
        {tier !== 'history' && (
          <div
            className="filter-panel refinement-panel"
            role="group"
            aria-label={t(lang, 'filterBy')}
          >
            <div className="filters">
              {tier === 'bib' && <BibYearFilter value={year} onChange={setYear} />}
              <AtlasSelect
                label={t(lang, 'soup')}
                className="filter-trigger"
                value={soup}
                onValueChange={setSoup}
                icon={<Soup size={16} aria-hidden="true" />}
                options={[
                  { value: '', label: t(lang, 'allSoups') },
                  ...soupTypes.map((value) => ({ value, label: soupName(lang, value) })),
                ]}
              />
              <AtlasSelect
                label={t(lang, 'area')}
                className="filter-trigger"
                value={area}
                onValueChange={setArea}
                icon={<MapPin size={16} aria-hidden="true" />}
                options={[
                  { value: '', label: t(lang, 'allAreas') },
                  ...tokyoWards.map((value) => ({ value, label: areaName(lang, value) })),
                ]}
              />
              <AtlasSelect
                label={t(lang, 'railwayLine')}
                className="filter-trigger line-filter"
                value={line}
                onValueChange={setLine}
                icon={!line ? <TrainFront size={16} aria-hidden="true" /> : undefined}
                options={[
                  { value: '', label: t(lang, 'allRailwayLines') },
                  ...railLines.map((route) => ({
                    value: route.id,
                    label: railLineName(route, lang),
                    icon: <LineDot line={route} />,
                  })),
                ]}
              />
              {(soup || area || line || (tier === 'bib' && year)) && (
                <Button
                  variant="ghost"
                  size="auto"
                  className="text-button"
                  onClick={() => {
                    setSoup('');
                    setArea('');
                    setLine('');
                    setYear('');
                  }}
                >
                  <X size={14} />
                  {t(lang, 'reset')}
                </Button>
              )}
            </div>
          </div>
        )}
        <div className="map-layout">
          <RamenMap shops={shops} lang={lang} />
          {pending && (
            <div className="map-loading-overlay" role="status">
              <Message loading />
            </div>
          )}
        </div>
        <HomeMapLegend />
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
                    <TransitSummary shop={s} lang={lang} line={tier === 'history' ? '' : line} />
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
      <PopularUsers />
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
function HomeMapLegend() {
  const lang = useLang();
  return (
    <section className="home-map-legend" aria-labelledby="home-map-legend-title">
      <h2 id="home-map-legend-title">{t(lang, 'mapLegend')}</h2>
      <ul>
        {(['bib_gourmand', 'none'] as const).map((kind) => (
          <li key={kind}>
            <span
              className={`map-marker-symbol ${kind}`}
              aria-hidden="true"
              dangerouslySetInnerHTML={{ __html: mapMarkerIcons[kind] }}
            />
            <span>{t(lang, kind === 'bib_gourmand' ? 'mapMarkerBib' : 'mapMarkerOther')}</span>
          </li>
        ))}
      </ul>
      <p>{t(lang, 'mapLegendNote')}</p>
    </section>
  );
}
function PopularUsers() {
  const lang = useLang();
  const result = useData<{ users: PopularUser[] }>('/api/users/popular');
  return (
    <section
      className="popular-users panel"
      aria-labelledby="popular-users-title"
      aria-busy={result.loading}
    >
      <div className="popular-users-heading">
        <Trophy size={24} aria-hidden="true" />
        <div>
          <h2 id="popular-users-title">{t(lang, 'popularUsers')}</h2>
          <p>{t(lang, 'popularUsersIntro')}</p>
        </div>
      </div>
      {result.error ? (
        <Message error={result.error} retry={result.reload} />
      ) : !result.data ? (
        <div className="popular-users-loading" role="status" aria-label={t(lang, 'loading')}>
          {Array.from({ length: 5 }, (_, index) => (
            <Skeleton key={index} className="popular-user-skeleton" />
          ))}
        </div>
      ) : result.data.users.length ? (
        <ol className="popular-users-list">
          {result.data.users.map((user) => (
            <li key={user.username}>
              <Link className="popular-user" to={`/${lang}/u/${encodeURIComponent(user.username)}`}>
                <span className="popular-user-rank" aria-hidden="true">
                  {String(user.rank).padStart(2, '0')}
                </span>
                <AccountAvatar
                  seed={user.username}
                  image={user.image}
                  className="popular-user-avatar"
                />
                <span className="popular-user-info">
                  <strong>@{user.username}</strong>
                  <span>
                    {t(lang, 'visitedShopCount').replace('{count}', String(user.visited))}
                  </span>
                </span>
                <span className="popular-user-action">{t(lang, 'viewUserMap')}</span>
                <ArrowRight size={18} aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ol>
      ) : (
        <p className="popular-users-empty">{t(lang, 'popularUsersEmpty')}</p>
      )}
    </section>
  );
}
function HomeAtlas() {
  const lang = useLang();
  const { data: session, isPending } = useSession();
  return (
    <section className="home-atlas panel" aria-labelledby="home-atlas-title">
      <div className="section-heading">
        <div>
          <h2 id="home-atlas-title">{t(lang, session ? 'myRamenMap' : 'ownMapTitle')}</h2>
          <p>{t(lang, session ? 'atlasBody' : 'ownMapBody')}</p>
        </div>
        <Map size={28} />
      </div>
      {isPending ? (
        <Message loading />
      ) : session ? (
        <HomeAtlasProgress key={session.user.id} />
      ) : (
        <div className="home-atlas-actions">
          <Button asChild>
            <Link className="button" to={`/${lang}/login?next=/${lang}/me`}>
              {t(lang, 'loginToRecord')} <ArrowRight size={17} />
            </Link>
          </Button>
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
        <Button asChild>
          <Link className="button" to={`/${lang}/me`}>
            {t(lang, 'myMap')} <ArrowRight size={17} />
          </Link>
        </Button>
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
      <Progress
        className="progress"
        value={Math.min(target, visited)}
        max={target || 1}
        aria-label={t(lang, 'visited')}
        getValueLabel={() => `${visited} / ${target}`}
      />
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
      <Button
        variant="outline"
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
      </Button>
      {fallback && (
        <Label className="share-fallback block leading-normal">
          {t(lang, 'copyFallback')}
          <Input readOnly value={shareUrl} onFocus={(e) => e.currentTarget.select()} />
        </Label>
      )}
    </div>
  );
}
function RatingSummary({ detail, actions }: { detail: ShopDetail; actions?: ReactNode }) {
  const lang = useLang();
  const count = detail.count ?? detail.shop.rating_count ?? 0;
  const avg = detail.avg ?? detail.shop.average_rating;
  return (
    <section
      className={`rating-summary panel${actions ? ' rating-summary-main' : ''}`}
      aria-label={t(lang, 'ratingSummary')}
    >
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
        {actions}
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
          <CheckinPhotos checkin={c} alt={t(lang, 'photoAlt')} />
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
      <div className="shop-hero shop-overview">
        <div>
          <div className="eyebrow">
            {areaName(lang, shop.area)} <span /> {soupName(lang, shop.soup_type)}
          </div>
          <h1 lang="ja">{shop.name_ja}</h1>
          {lang !== 'ja' && <p className="shop-translation">{localized(shop, 'name', lang)}</p>}
          <Badge shop={shop} />
          <HistoryStatus shop={shop} />
          <div className="shop-people" aria-live="polite">
            <span>{t(lang, 'wantPeople').replace('{count}', String(shop.want_count ?? 0))}</span>
            <span>
              {t(lang, 'eatenPeople').replace(
                '{count}',
                String(shop.eaten_count ?? shop.rating_count ?? 0),
              )}
            </span>
          </div>
        </div>
      </div>
      <div className="detail-layout shop-detail-overview">
        <div className="shop-editorial">
          {hasAwards(shop) && (
            <section className="shop-awards" aria-labelledby="shop-awards-title">
              <Trophy size={24} aria-hidden="true" />
              <div>
                <h2 id="shop-awards-title">{t(lang, 'awardsTitle')}</h2>
                <p>{localized(shop, 'awards', lang) || shop.awards_ja}</p>
              </div>
            </section>
          )}
          <OnlineIntroduction
            resources={result.data.resources}
            lang={lang}
            summary={localized(shop, 'intro', lang)}
          >
            <ShopPhoto shop={shop} lang={lang} />
          </OnlineIntroduction>
          <div className="shop-facts panel">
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
                <b>
                  {shop.price_band
                    ? ['', '< ¥1,000', '¥1,000–1,999', '≥ ¥2,000'][shop.price_band]
                    : '—'}
                </b>
              </span>
            </div>
          </div>
        </div>
        <aside className="shop-reviews">
          <RatingSummary detail={result.data} actions={<ShopActions shop={shop} />} />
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
            <Button
              variant="outline"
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
            </Button>
          )}
          {moreError && (
            <p className="error" role="alert">
              {t(lang, 'error')}
            </p>
          )}
        </aside>
        <div className="shop-continuation">
          <RelatedVideos
            shop={shop}
            key={`${shop.id}-${lang}`}
            videos={result.data.resources?.videos}
            lang={lang}
          />
          <div className="shop-location-sections">
            {!googleEmbedUrl(result.data.resources?.guide) && (
              <RamenMap shops={[shop]} lang={lang} />
            )}
            <ShopGoogleMap shop={shop} guide={result.data.resources?.guide} lang={lang} />
            <ShopAccessPanel key={shop.id} shop={shop} lang={lang} />
            <ShopReadingLinks guide={result.data.resources?.guide} lang={lang} />
            <DatasetNotice className="sample-note" />
          </div>
        </div>
      </div>
      {session && ['#checkin', '#new-checkin'].includes(location.hash) && !result.loading && (
        <CheckinDialog
          lang={lang}
          key={`${shop.id}-${location.hash}`}
          shop={shop}
          review={location.hash === '#new-checkin' ? null : result.data.my_review}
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
  const match = value?.match(
    /^\/(?:ja|zh|zh-tw|ko|en)\/(me|contribute|link-google|verify-email|shops\/[a-z0-9-]+(?:#(?:new-)?checkin)?)$/,
  );
  return `/${lang}/${match ? match[1] : 'me'}`;
}
function AuthPage() {
  const lang = useLang();
  const location = useLocation();
  const register = location.pathname.endsWith('/register');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const config = useData<{ google: boolean; emailVerification?: boolean }>('/api/config');
  const { data: session } = useSession();
  const authError = new URLSearchParams(location.search).get('error');
  const next = authDestination(new URLSearchParams(location.search).get('next'), lang);
  const needsLink =
    !register && (authError === 'account_not_linked' || next === `/${lang}/link-google`);
  const linkDestination = `/${lang}/verify-email`;
  const registrationBlocked = register && (config.loading || !config.data);
  useEffect(
    () =>
      setError(
        authError && authError !== 'account_not_linked' ? googleAuthError(lang, authError) : '',
      ),
    [register, authError, lang],
  );
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (registrationBlocked) return;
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
      else
        window.location.assign(
          needsLink
            ? linkDestination
            : register && config.data?.emailVerification
              ? `/${lang}/verify-email`
              : next,
        );
    } catch {
      setError(t(lang, 'error'));
    } finally {
      setBusy(false);
    }
  }
  if (needsLink && session && authError !== 'reauthenticate')
    return <Navigate replace to={linkDestination} />;
  return (
    <div className="auth-page">
      <div className="auth-story">
        <span className="eyebrow">{t(lang, 'myMap')}</span>
        <h1>{t(lang, register ? 'joinTitle' : 'welcome')}</h1>
        <p>{t(lang, 'authBody')}</p>
        <img
          className="editorial-art"
          src="/illustrations/ramen-diner.png"
          width="1254"
          height="1254"
          alt=""
          aria-hidden="true"
        />
        <span className="auth-coordinate">TOKYO / 35°40′ N 139°45′ E</span>
      </div>
      <section className="auth-form panel">
        <span className="brand-icon">
          <Soup size={25} />
        </span>
        <h2>{t(lang, register ? 'register' : 'login')}</h2>
        {needsLink && (
          <p className="google-link-notice" role="status">
            {googleAuthText(lang, 'needsLink')}
          </p>
        )}
        {register && config.error && <Message error={config.error} retry={config.reload} />}
        <form onSubmit={submit}>
          <fieldset disabled={busy || registrationBlocked}>
            {register && (
              <Label className="block leading-normal">
                {t(lang, 'username')}
                <Input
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
              </Label>
            )}
            <Label className="block leading-normal">
              {t(lang, 'email')}
              <Input
                type="email"
                name="email"
                autoComplete="email"
                maxLength={254}
                required
                placeholder="you@example.com"
              />
            </Label>
            <Label className="block leading-normal">
              {t(lang, 'password')}
              <Input
                type="password"
                name="password"
                autoComplete={register ? 'new-password' : 'current-password'}
                minLength={8}
                maxLength={128}
                required
                placeholder={t(lang, 'passwordHint')}
              />
            </Label>
            <Button className="button w-full" type="submit">
              {busy ? t(lang, 'working') : t(lang, register ? 'register' : 'login')}
              <ArrowRight size={17} />
            </Button>
          </fieldset>
        </form>
        {config.data?.google && !needsLink && (
          <Button
            variant="outline"
            className="button secondary w-full"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                setError('');
                const result = await auth.signIn.social({
                  provider: 'google',
                  callbackURL: next,
                  errorCallbackURL: `/${lang}/login?next=${encodeURIComponent(next)}`,
                });
                if (result.error) setError(errorText(lang, result.error.code || ''));
              } catch {
                setError(t(lang, 'error'));
              } finally {
                setBusy(false);
              }
            }}
          >
            {t(lang, 'google')}
          </Button>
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
function GoogleLinkGate() {
  const lang = useLang();
  return <Navigate replace to={`/${lang}/verify-email`} />;
}
function VerifyEmailPage() {
  const lang = useLang();
  const location = useLocation();
  const { data: session, isPending, refetch } = useSession();
  const config = useData<{ emailVerification?: boolean }>('/api/config');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const text = (key: Parameters<typeof verificationText>[1]) => verificationText(lang, key);
  const invalid = new URLSearchParams(location.search).has('error');
  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setTimeout(() => setCooldown((value) => value - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [cooldown]);
  useEffect(() => {
    const refresh = () => {
      void refetch();
    };
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [refetch]);
  if (isPending) return <Message loading />;
  return (
    <section className="page google-link-page">
      <div className="panel google-link-panel">
        <h1>{text('title')}</h1>
        {invalid && !session?.user.emailVerified && (
          <p className="error" role="alert">
            {text('invalid')}
          </p>
        )}
        {session ? (
          <>
            <p className="google-link-email">{session.user.email}</p>
            {session.user.emailVerified ? (
              <p role="status">{text('verified')}</p>
            ) : (
              <>
                <p>{text('body')}</p>
                {sent && <p role="status">{text('sent')}</p>}
                {error && (
                  <p className="error" role="alert">
                    {error}
                  </p>
                )}
                {config.loading ? (
                  <Message loading />
                ) : config.error ? (
                  <Message error={config.error} retry={config.reload} />
                ) : config.data?.emailVerification ? (
                  <Button
                    disabled={busy || cooldown > 0}
                    onClick={async () => {
                      setBusy(true);
                      setError('');
                      setSent(false);
                      try {
                        const result = await auth.sendVerificationEmail({
                          email: session.user.email,
                          callbackURL: `/${lang}/verify-email`,
                        });
                        if (result.error) {
                          if (result.error.code === 'EMAIL_ALREADY_VERIFIED') await refetch();
                          else setError(text('failed'));
                          if (result.error.status === 429) setCooldown(60);
                        } else {
                          setSent(true);
                          setCooldown(60);
                        }
                      } catch {
                        setError(text('failed'));
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    {busy
                      ? t(lang, 'working')
                      : `${text('send')}${cooldown > 0 ? ` (${cooldown}s)` : ''}`}
                  </Button>
                ) : (
                  <p>{text('unavailable')}</p>
                )}
              </>
            )}
            <Button asChild variant="outline">
              <Link to={`/${lang}/me`}>{t(lang, 'myMap')}</Link>
            </Button>
          </>
        ) : (
          <>
            <p>{text('signedOut')}</p>
            <Button asChild>
              <Link to={`/${lang}/login?next=/${lang}/verify-email`}>{t(lang, 'login')}</Link>
            </Button>
          </>
        )}
      </div>
    </section>
  );
}
function SubmissionGate() {
  const lang = useLang();
  const { data: session, isPending } = useSession();
  return isPending ? (
    <Message loading />
  ) : (
    <ShopSubmission lang={lang} user={session?.user || null} />
  );
}
function MyMapGate() {
  const lang = useLang();
  const { data: session, isPending } = useSession();
  if (isPending) return <Message loading />;
  if (!session) return <Navigate replace to={`/${lang}/login?next=/${lang}/me`} />;
  return <AtlasPage own />;
}
function PersonalJournal({
  data,
  map,
}: {
  data: Atlas;
  map: (onShopSelect?: (id: string) => void) => ReactNode;
}) {
  const lang = useLang();
  const wants = useData<{ shops: Shop[] }>('/api/me/wants');
  const [tab, setTab] = useState('visited');
  const [sort, setSort] = useState<'time' | 'rating'>('time');
  const text = (key: Parameters<typeof journalText>[1]) => journalText(lang, key);
  const wantedCount = wants.data ? String(wants.data.shops.length) : wants.error ? '—' : '…';
  return (
    <div className="page atlas-page personal-journal">
      <div className="atlas-heading">
        <div>
          <span className="eyebrow">{t(lang, 'myMap')}</span>
          <h1>{text('title')}</h1>
          <p className="journal-summary" role="status">
            {text('summary')
              .replace('{visited}', String(data.visited))
              .replace('{wanted}', wantedCount)}
          </p>
        </div>
        <ShareAtlas username={data.user.username} />
      </div>
      <Tabs.Root value={tab} onValueChange={setTab}>
        <Tabs.List className="map-tiers journal-tabs" aria-label={text('title')}>
          <Tabs.Trigger
            value="visited"
            className={`header-tab${tab === 'visited' ? ' active' : ''}`}
            aria-label={`${text('visitedTab')} ${data.visited}`}
          >
            <span className="collection-meta">
              <Check size={17} aria-hidden="true" />
              <span className="tier-count">{data.visited}</span>
            </span>
            <span className="collection-label">{text('visitedTab')}</span>
          </Tabs.Trigger>
          <Tabs.Trigger
            value="wanted"
            className={`header-tab${tab === 'wanted' ? ' active' : ''}`}
            aria-label={`${text('wantedTab')} ${wantedCount}`}
          >
            <span className="collection-meta">
              <Heart size={17} aria-hidden="true" />
              <span className="tier-count">{wantedCount}</span>
            </span>
            <span className="collection-label">{text('wantedTab')}</span>
          </Tabs.Trigger>
        </Tabs.List>
        <Tabs.Content value="visited" forceMount hidden={tab !== 'visited'}>
          <RamenJournal
            lang={lang}
            checkins={data.checkins || []}
            shops={data.shops}
            map={map}
            sort={sort}
            onSortChange={setSort}
          />
        </Tabs.Content>
        <Tabs.Content value="wanted" forceMount hidden={tab !== 'wanted'}>
          <p className="journal-order wanted-order">{text('wantedOrder')}</p>
          {wants.data ? (
            <WantList shops={wants.data.shops} />
          ) : (
            <Message loading={wants.loading} error={wants.error} retry={wants.reload} />
          )}
        </Tabs.Content>
      </Tabs.Root>
      <DatasetNotice className="sample-note" />
    </div>
  );
}
function AtlasPage({ own = false }: { own?: boolean }) {
  const lang = useLang();
  const { username } = useParams();
  const result = useData<Atlas>(
    own ? '/api/me/checkins' : `/api/users/${encodeURIComponent(username || '')}/map`,
  );
  const visited = useMemo(() => new Set(result.data?.shops.map((s) => s.id) || []), [result.data]);
  if (!result.data)
    return <Message loading={result.loading} error={result.error} retry={result.reload} />;
  const data = result.data;
  const atlasMap = (onShopSelect?: (shopId: string) => void) => (
    <>
      <RamenMap
        shops={data.shops}
        lang={lang}
        visited={visited}
        personal
        onShopSelect={onShopSelect}
      />
      <div className="map-legend">
        <span>
          <i className="legend-dot lit" />
          {t(lang, 'lit')}
        </span>
      </div>
    </>
  );
  if (own) return <PersonalJournal data={data} map={atlasMap} />;
  return (
    <div className="page atlas-page">
      <div className="atlas-heading">
        <div>
          <span className="eyebrow">{t(lang, 'publicMap')}</span>
          <h1>{`@${data.user.username}`} </h1>
          <p>{t(lang, 'atlasBody')}</p>
        </div>
      </div>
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
      {atlasMap()}
      {!own &&
        (data.shops.length ? (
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
            <Button asChild>
              <Link className="button" to={`/${lang}/`}>
                {t(lang, 'start')}
                <ArrowRight size={16} />
              </Link>
            </Button>
          </div>
        ))}
      <DatasetNotice className="sample-note" />
    </div>
  );
}
function BrowserLanguageRedirect() {
  const location = useLocation();
  const lang = languageForTag(navigator.languages?.[0] || navigator.language);
  return <Navigate replace to={`/${lang}${location.pathname}${location.search}${location.hash}`} />;
}
function App() {
  return (
    <BrowserRouter>
      <SessionProvider>
        <Layout>
          <Routes>
            <Route path="/" element={<BrowserLanguageRedirect />} />
            {languages.map((l) => (
              <Route key={l} path={`/${l}`}>
                <Route index element={<Home />} />
                <Route path="michelin" element={<AwardPage kind="michelin" />} />
                <Route path="bib" element={<AwardPage kind="bib" />} />
                <Route path="shops/:id" element={<ShopPage />} />
                <Route path="login" element={<AuthPage />} />
                <Route path="register" element={<AuthPage />} />
                <Route path="link-google" element={<GoogleLinkGate />} />
                <Route path="verify-email" element={<VerifyEmailPage />} />
                <Route path="me" element={<MyMapGate />} />
                <Route path="contribute" element={<SubmissionGate />} />
                <Route path="u/:username" element={<AtlasPage />} />
              </Route>
            ))}
            <Route path="/u/:username" element={<BrowserLanguageRedirect />} />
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
