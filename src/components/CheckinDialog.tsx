import { useEffect, useId, useMemo, useState, type FormEvent } from 'react';
import { Camera, Check, Star, X } from 'lucide-react';
import { api, ApiError, preparePhoto } from '../api';
import { t, errorText, type Lang } from '../i18n';
import type { Shop, Checkin } from '../types';
import { checkinPhotos } from './CheckinPhotos';
import { Button } from './ui/button';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from './ui/dialog';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { RadioGroup, RadioGroupItem } from './ui/radio-group';
import { Textarea } from './ui/textarea';

export function CheckinDialog({
  shop,
  review,
  lang,
  onSaved,
  onClose,
}: {
  shop: Shop;
  review: Checkin | null;
  lang: Lang;
  onSaved: () => void;
  onClose: () => void;
}) {
  const id = useId();
  const [previousFocus] = useState(() => document.activeElement as HTMLElement | null);
  const [rating, setRating] = useState(review?.rating ?? 0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [retained, setRetained] = useState(() => checkinPhotos(review));
  const previews = useMemo(() => files.map((file) => URL.createObjectURL(file)), [files]);
  useEffect(() => () => previews.forEach((url) => URL.revokeObjectURL(url)), [previews]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !rating) return;
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      data.set('shop_id', shop.id);
      data.set('rating', String(rating));
      if (review) data.set('retained_photos', JSON.stringify(retained));
      data.delete('photo');
      for (const file of files) data.append('photo', await preparePhoto(file));
      await api('/api/checkins', { method: 'POST', body: data });
      onSaved();
    } catch (err) {
      setError(errorText(lang, err instanceof ApiError ? err.code : 'SERVER_ERROR'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent
        id="checkin"
        className="rating-dialog checkin-form panel block w-[calc(100%-1.5rem)] max-w-[540px] gap-0 bg-card p-[18px] sm:max-w-[540px] sm:p-6"
        showCloseButton={false}
        onEscapeKeyDown={(event) => {
          if (busy) event.preventDefault();
        }}
        onInteractOutside={(event) => {
          if (busy) event.preventDefault();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          const target =
            previousFocus?.isConnected && previousFocus !== document.body
              ? previousFocus
              : document.querySelector<HTMLElement>('.shop-hero .eaten-action');
          target?.focus({ preventScroll: true });
        }}
      >
        <div className="panel-heading">
          <DialogTitle>{t(lang, review ? 'myRating' : 'checkin')}</DialogTitle>
          <DialogClose asChild>
            <Button variant="ghost" size="icon-lg" aria-label={t(lang, 'close')} disabled={busy}>
              <X className="size-5" />
            </Button>
          </DialogClose>
        </div>
        <DialogDescription className="rating-shop-name">{shop.name_ja}</DialogDescription>
        <form onSubmit={submit}>
          <fieldset disabled={busy}>
            <legend>{t(lang, 'rating')} · 1–5</legend>
            <p className="rating-hint">{t(lang, 'chooseRating')}</p>
            <div className="star-picker">
              <RadioGroup
                name="rating"
                required
                disabled={busy}
                value={rating ? String(rating) : ''}
                onValueChange={(value) => setRating(Number(value))}
                aria-label={t(lang, 'rating')}
                orientation="horizontal"
                className="flex gap-0"
              >
                {[1, 2, 3, 4, 5].map((n) => (
                  <RadioGroupItem
                    key={n}
                    value={String(n)}
                    aria-label={`${n} / 5`}
                    className="flex size-11 items-center justify-center rounded-md border-0 bg-transparent shadow-none hover:bg-accent max-[360px]:size-10"
                  >
                    <Star
                      aria-hidden="true"
                      fill={n <= rating ? 'currentColor' : 'none'}
                      className="size-8"
                    />
                  </RadioGroupItem>
                ))}
              </RadioGroup>
              <span>{rating || '—'} / 5</span>
            </div>
            <div className="form-field">
              <Label htmlFor={`${id}-comment`}>{t(lang, 'comment')}</Label>
              <Textarea
                id={`${id}-comment`}
                name="comment"
                defaultValue={review?.comment ?? ''}
                maxLength={1000}
                rows={4}
                placeholder={t(lang, 'commentPlaceholder')}
              />
            </div>
            <div className="form-field photo-input">
              <Label htmlFor={`${id}-photo`}>
                <Camera size={19} />
                {t(lang, 'photo')}
              </Label>
              <Input
                id={`${id}-photo`}
                type="file"
                multiple
                name="photo"
                accept="image/jpeg,image/png,image/webp"
                aria-describedby={`${id}-photo-hint`}
                onChange={(event) => {
                  setError('');
                  const added = Array.from(event.target.files || []);
                  event.target.value = '';
                  if (retained.length + files.length + added.length > 6) {
                    setError(t(lang, 'photoLimit'));
                  } else if (added.some((file) => file.size > 5 * 1024 * 1024)) {
                    setError(t(lang, 'tooLarge'));
                  } else if (
                    added.some(
                      (file) => !['image/jpeg', 'image/png', 'image/webp'].includes(file.type),
                    )
                  ) {
                    setError(t(lang, 'invalidPhoto'));
                  } else setFiles((current) => [...current, ...added]);
                }}
              />
            </div>
            <p id={`${id}-photo-hint`} className="hint">
              {t(lang, 'photoHint')}
            </p>
            {retained.length + files.length > 0 && (
              <div className="photo-selection">
                <p className="hint">{retained.length + files.length} / 6</p>
                <div className="photo-preview-grid">
                  {[...retained, ...previews].map((url, index) => (
                    <div className="photo-preview-item" key={url}>
                      <img
                        className="photo-preview"
                        src={url}
                        alt={`${t(lang, 'photoAlt')} ${index + 1}`}
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        aria-label={`${t(lang, 'removePhoto')} ${index + 1}`}
                        onClick={() => {
                          setError('');
                          if (index < retained.length)
                            setRetained((items) => items.filter((_, i) => i !== index));
                          else
                            setFiles((items) =>
                              items.filter((_, i) => i !== index - retained.length),
                            );
                        }}
                      >
                        <X size={16} />
                      </Button>
                    </div>
                  ))}
                </div>
              </div>
            )}
            <p className="public-notice">{t(lang, 'publicNotice')}</p>
            <Button className="button w-full" type="submit" disabled={busy || !rating}>
              {busy ? t(lang, 'saving') : t(lang, 'save')}
              <Check size={17} />
            </Button>
          </fieldset>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
        </form>
      </DialogContent>
    </Dialog>
  );
}
