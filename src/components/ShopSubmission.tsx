import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Plus, X } from 'lucide-react';
import { api, ApiError, preparePhoto } from '../api';
import { t, type Lang } from '../i18n';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { Textarea } from './ui/textarea';
import { submissionText } from './submission-copy';
import './shop-submission.css';

type Status =
  'queued' | 'researching' | 'accepted' | 'duplicate' | 'needs_info' | 'not_found' | 'failed';
type Submitted = {
  id: string;
  description: string;
  name_hint: string;
  address_hint: string;
  source_url: string;
  status: Status;
  reason_code: string;
  shop_id: string | null;
  created_at: number;
  updated_at: number;
  photos: string[];
  result: { name?: string; address?: string; sources?: { url: string; title: string }[] };
};
type Overview = {
  enabled: boolean;
  user_limit: number;
  remaining: number;
  submissions: Submitted[];
};
export function SubmissionLink({ lang }: { lang: Lang }) {
  return (
    <Link className="submission-entry" to={`/${lang}/contribute`}>
      <Plus size={15} />
      {submissionText(lang, 'title')}
      <ArrowRight size={14} />
    </Link>
  );
}
export function ShopSubmission({
  lang,
  user,
}: {
  lang: Lang;
  user: { emailVerified?: boolean } | null;
}) {
  const text = (key: Parameters<typeof submissionText>[1]) => submissionText(lang, key);
  const [mode, setMode] = useState<'quick' | 'detailed'>('quick');
  const [description, setDescription] = useState(''),
    [name, setName] = useState(''),
    [address, setAddress] = useState(''),
    [url, setUrl] = useState('');
  const [files, setFiles] = useState<File[]>([]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [sent, setSent] = useState(false);
  const [overview, setOverview] = useState<Overview | null>(null),
    [loadError, setLoadError] = useState(false);
  const requestId = useRef(crypto.randomUUID());
  const form = useRef<HTMLFormElement>(null);
  const previews = useMemo(() => files.map((file) => URL.createObjectURL(file)), [files]);
  useEffect(() => () => previews.forEach((p) => URL.revokeObjectURL(p)), [previews]);
  async function reload() {
    try {
      setOverview(await api<Overview>('/api/submissions'));
      setLoadError(false);
    } catch {
      setLoadError(true);
    }
  }
  useEffect(() => {
    if (!user) return;
    const controller = new AbortController();
    api<Overview>('/api/submissions', { signal: controller.signal })
      .then(setOverview)
      .catch((e) => {
        if (e.name !== 'AbortError') setLoadError(true);
      });
    return () => controller.abort();
  }, [user]);
  const pending = overview?.submissions.some((s) => ['queued', 'researching'].includes(s.status));
  useEffect(() => {
    if (!pending) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void reload();
    }, 10000);
    return () => window.clearInterval(timer);
  }, [pending]);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError('');
    setSent(false);
    if (![description, name, address, url].some((s) => s.trim()) && !files.length) {
      setError(text('blank'));
      return;
    }
    setBusy(true);
    try {
      const body = new FormData();
      for (const [key, value] of Object.entries({
        request_id: requestId.current,
        description,
        name,
        address,
        url,
        language: lang,
      }))
        body.set(key, value.trim());
      for (const file of files) body.append('photo', await preparePhoto(file));
      await api('/api/submissions', { method: 'POST', body });
      requestId.current = crypto.randomUUID();
      setDescription('');
      setName('');
      setAddress('');
      setUrl('');
      setFiles([]);
      setSent(true);
      await reload();
    } catch (e) {
      const code = e instanceof ApiError ? e.code : '';
      setError(
        text(
          code === 'SUBMISSION_LIMIT'
            ? 'limit'
            : code === 'EMAIL_NOT_VERIFIED'
              ? 'verify'
              : code === 'INVALID_URL'
                ? 'invalidUrl'
                : code === 'EMPTY_SUBMISSION'
                  ? 'blank'
                  : /PHOTO/.test(code)
                    ? 'photoError'
                    : 'unavailable',
        ),
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="submission-page">
      <Link className="back-link" to={`/${lang}/`}>
        <ArrowLeft size={16} />
        {t(lang, 'back')}
      </Link>
      <header className="submission-heading">
        <p className="eyebrow">TOKYO / COMMUNITY</p>
        <h1>{text('title')}</h1>
        <p className="submission-lead">{text('lead')}</p>
        <p>{text('body')}</p>
      </header>
      {!user ? (
        <Button asChild>
          <Link to={`/${lang}/login?next=/${lang}/contribute`}>{text('signIn')}</Link>
        </Button>
      ) : (
        <>
          {!user.emailVerified && (
            <div className="submission-warning">
              <span>{text('verify')}</span>
              <Link to={`/${lang}/verify-email`}>{text('verifyAction')}</Link>
            </div>
          )}
          {loadError && (
            <p role="alert">
              {text('unavailable')}{' '}
              <button onClick={() => void reload()}>{t(lang, 'retry')}</button>
            </p>
          )}
          {overview && !overview.enabled && <p role="status">{text('unavailable')}</p>}
          <div className="submission-tabs" role="tablist" aria-label={text('title')}>
            {(['quick', 'detailed'] as const).map((value) => (
              <button
                key={value}
                role="tab"
                id={`submission-${value}`}
                aria-selected={mode === value}
                aria-controls="submission-form"
                tabIndex={mode === value ? 0 : -1}
                onClick={() => setMode(value)}
                onKeyDown={(e) => {
                  if (['ArrowLeft', 'ArrowRight'].includes(e.key)) {
                    e.preventDefault();
                    const next = mode === 'quick' ? 'detailed' : 'quick';
                    setMode(next);
                    document.getElementById(`submission-${next}`)?.focus();
                  }
                }}
              >
                {text(value)}
              </button>
            ))}
          </div>
          <form
            ref={form}
            id="submission-form"
            role="tabpanel"
            aria-labelledby={`submission-${mode}`}
            className="submission-form"
            onSubmit={submit}
          >
            <fieldset disabled={busy || !overview?.enabled || !user.emailVerified}>
              {mode === 'detailed' && (
                <div className="submission-detail-fields">
                  <Label htmlFor="submission-name">{text('name')}</Label>
                  <Input
                    id="submission-name"
                    maxLength={150}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                  <Label htmlFor="submission-address">{text('address')}</Label>
                  <Input
                    id="submission-address"
                    maxLength={300}
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                  />
                  <Label htmlFor="submission-url">{text('url')}</Label>
                  <Input
                    id="submission-url"
                    type="url"
                    maxLength={2048}
                    placeholder="https://"
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                  />
                </div>
              )}
              <Label htmlFor="submission-description">{text('clue')}</Label>
              <Textarea
                id="submission-description"
                maxLength={2000}
                rows={4}
                placeholder={text('placeholder')}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
              <Label htmlFor="submission-photos">{text('photos')}</Label>
              <Input
                id="submission-photos"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                multiple
                aria-describedby="submission-photo-hint"
                onChange={(e) => {
                  const next = [...files, ...Array.from(e.target.files || [])];
                  e.target.value = '';
                  setError('');
                  if (
                    next.length > 3 ||
                    next.some(
                      (f) =>
                        f.size > 5 * 1024 * 1024 ||
                        !['image/jpeg', 'image/png', 'image/webp'].includes(f.type),
                    )
                  )
                    setError(text('photoError'));
                  else setFiles(next);
                }}
              />
              <p id="submission-photo-hint" className="hint">
                {text('photoHint')}
              </p>
              {!!files.length && (
                <div className="submission-photos">
                  {files.map((file, i) => (
                    <div key={`${file.name}-${i}`}>
                      <img src={previews[i]} alt={file.name} />
                      <button
                        type="button"
                        aria-label={`${t(lang, 'removePhoto')} ${file.name}`}
                        onClick={() => setFiles(files.filter((_, index) => index !== i))}
                      >
                        <X size={15} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <p className="hint">{text('privacy')}</p>
              {overview && (
                <p className="submission-remaining">
                  {text('remaining')}：{overview.remaining} / {overview.user_limit}
                </p>
              )}
              <Button type="submit" disabled={busy || !overview?.remaining}>
                {text(busy ? 'submitting' : 'submit')}
                <ArrowRight size={16} />
              </Button>
            </fieldset>
            {error && (
              <p role="alert" className="error">
                {error}
              </p>
            )}
            {sent && (
              <p role="status" className="submission-success">
                {text('sent')}
              </p>
            )}
          </form>
          <section className="submission-history" aria-labelledby="submission-history-title">
            <h2 id="submission-history-title">{text('history')}</h2>
            {overview?.submissions.length === 0 && <p>{text('empty')}</p>}
            {overview?.submissions.map((item) => (
              <article className="submission-record" key={item.id}>
                <div className="submission-record-heading">
                  <strong>{text(item.status)}</strong>
                  <time dateTime={new Date(item.created_at).toISOString()}>
                    {new Intl.DateTimeFormat(lang, { dateStyle: 'medium' }).format(item.created_at)}
                  </time>
                </div>
                <h3>{item.result.name || item.name_hint || item.description || text('photos')}</h3>
                {item.result.address && <p>{item.result.address}</p>}
                {item.shop_id ? (
                  <Link className="submission-shop-link" to={`/${lang}/shops/${item.shop_id}`}>
                    {item.result.name || t(lang, 'viewShopDetails')}
                    <ArrowRight size={15} />
                  </Link>
                ) : (
                  <p>
                    {text(
                      item.reason_code === 'daily_capacity'
                        ? 'capacity'
                        : item.reason_code === 'closed'
                          ? 'closed'
                          : item.reason_code === 'not_tokyo'
                            ? 'notTokyo'
                            : item.reason_code === 'not_ramen'
                              ? 'notRamen'
                              : item.status === 'failed'
                                ? 'unavailable'
                                : ['queued', 'researching'].includes(item.status)
                                  ? item.status
                                  : 'needMore',
                    )}
                  </p>
                )}
                {!!item.photos.length && (
                  <div className="submission-photos">
                    {item.photos.map((src, i) => (
                      <img key={src} src={src} alt={`${text('photos')} ${i + 1}`} loading="lazy" />
                    ))}
                  </div>
                )}
                {!!item.result.sources?.length && (
                  <details>
                    <summary>{text('source')}</summary>
                    <ul>
                      {item.result.sources.map((source) => (
                        <li key={source.url}>
                          <a href={source.url} target="_blank" rel="noopener noreferrer">
                            {source.title}
                          </a>
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
                {['needs_info', 'not_found', 'failed'].includes(item.status) && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setMode('detailed');
                      setName(item.name_hint);
                      setAddress(item.address_hint);
                      setUrl(item.source_url);
                      setDescription(item.description);
                      setFiles([]);
                      setSent(false);
                      setError('');
                      requestId.current = crypto.randomUUID();
                      form.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    }}
                  >
                    {text('more')}
                  </Button>
                )}
              </article>
            ))}
          </section>
        </>
      )}
    </div>
  );
}
