import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { DropdownMenu } from 'radix-ui';
import { Link } from 'react-router-dom';
import { verificationText } from './email-verification-copy';
import { Check, ChevronDown, Globe2, KeyRound, LogOut, UserRound, X } from 'lucide-react';
import { api, auth, ApiError } from '../api';
import { errorText, languages, languageNames, t, type Lang } from '../i18n';
import { accountText } from './account-copy';
import { AccountAvatar } from './AccountAvatar';
import { AvatarCropDialog } from './AvatarCropDialog';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './ui/dialog';
import './account-menu.css';

type AccountUser = {
  id: string;
  name: string;
  email: string;
  username?: string | null;
  image?: string | null;
  emailVerified?: boolean;
};
type Mode = 'profile' | 'password' | 'language';
export function AccountMenu({
  user,
  lang,
  onLanguageChange,
  onLogout,
  refresh,
}: {
  user: AccountUser;
  lang: Lang;
  onLanguageChange: (lang: string) => void;
  onLogout: () => Promise<void>;
  refresh: () => Promise<unknown>;
}) {
  const text = (key: Parameters<typeof accountText>[1]) => accountText(lang, key);
  const trigger = useRef<HTMLButtonElement>(null);
  const [mode, setMode] = useState<Mode | null>(null);
  return (
    <>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>
          <Button
            ref={trigger}
            variant="ghost"
            size="auto"
            className="account-trigger"
            aria-label={`${text('menu')}: ${user.name || user.username}`}
          >
            <AccountAvatar seed={user.username || user.id} image={user.image} />
            <span className="account-name">{user.name || user.username}</span>
            <ChevronDown size={15} />
          </Button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            className="account-dropdown"
            align="end"
            sideOffset={10}
            collisionPadding={12}
            onCloseAutoFocus={(e) => {
              if (mode) e.preventDefault();
            }}
          >
            <DropdownMenu.Label className="account-dropdown-label">
              <strong>{user.name}</strong>
              <span>@{user.username}</span>
            </DropdownMenu.Label>
            <DropdownMenu.Separator className="account-menu-separator" />
            <DropdownMenu.Item className="account-menu-item" onSelect={() => setMode('profile')}>
              <UserRound size={17} />
              {text('profile')}
            </DropdownMenu.Item>
            <DropdownMenu.Item className="account-menu-item" onSelect={() => setMode('password')}>
              <KeyRound size={17} />
              {text('password')}
            </DropdownMenu.Item>
            <DropdownMenu.Item className="account-menu-item" onSelect={() => setMode('language')}>
              <Globe2 size={17} />
              {text('language')}
            </DropdownMenu.Item>
            <DropdownMenu.Separator className="account-menu-separator" />
            <DropdownMenu.Item className="account-menu-item" onSelect={() => void onLogout()}>
              <LogOut size={17} />
              {t(lang, 'logout')}
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      {mode && (
        <AccountDialog
          key={mode}
          mode={mode}
          user={user}
          lang={lang}
          refresh={refresh}
          onLanguageChange={onLanguageChange}
          onClose={() => setMode(null)}
          onClosed={() => trigger.current?.focus()}
        />
      )}
    </>
  );
}
function AccountDialog({
  mode,
  user,
  lang,
  refresh,
  onLanguageChange,
  onClose,
  onClosed,
}: {
  mode: Mode;
  user: AccountUser;
  lang: Lang;
  refresh: () => Promise<unknown>;
  onLanguageChange: (lang: string) => void;
  onClose: () => void;
  onClosed: () => void;
}) {
  const text = (key: Parameters<typeof accountText>[1]) => accountText(lang, key);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [crop, setCrop] = useState<File | null>(null);
  const [avatar, setAvatar] = useState<File | null>(null);
  const [remove, setRemove] = useState(false);
  const [verificationEnabled, setVerificationEnabled] = useState(false);
  useEffect(() => {
    if (mode !== 'profile') return;
    const controller = new AbortController();
    api<{ emailVerification?: boolean }>('/api/config', { signal: controller.signal })
      .then((config) => setVerificationEnabled(Boolean(config.emailVerification)))
      .catch(() => {});
    return () => controller.abort();
  }, [mode]);
  const preview = useMemo(() => (avatar ? URL.createObjectURL(avatar) : null), [avatar]);
  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview);
    },
    [preview],
  );
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    setError('');
    setSuccess('');
    setBusy(true);
    try {
      if (mode === 'profile') {
        const name = String(data.get('name') || '').trim();
        if (!name || name.length > 60) throw new ApiError('INVALID_INPUT', 400);
        const username = String(data.get('username') || '')
          .trim()
          .toLowerCase();
        if (!/^[a-z0-9_]{3,30}$/.test(username)) throw new ApiError('INVALID_USERNAME', 400);
        data.set('name', name);
        data.set('username', username);
        data.delete('avatar');
        if (avatar) data.set('avatar', avatar);
        if (remove) data.set('remove_avatar', 'true');
        await api('/api/me/profile', { method: 'POST', body: data });
        await refresh();
        window.dispatchEvent(new Event('atlas:changed'));
        const usernameInput = form.elements.namedItem('username');
        if (usernameInput instanceof HTMLInputElement) usernameInput.value = username;
        setAvatar(null);
        setRemove(false);
        setSuccess(text('savedProfile'));
      } else {
        const currentPassword = String(data.get('currentPassword') || '');
        const newPassword = String(data.get('newPassword') || '');
        if (newPassword !== data.get('confirmPassword')) {
          setError(text('mismatch'));
          return;
        }
        const result = await auth.changePassword({
          currentPassword,
          newPassword,
          revokeOtherSessions: true,
        });
        if (result.error)
          throw new ApiError(result.error.code || 'SERVER_ERROR', result.error.status || 400);
        form.reset();
        await refresh();
        setSuccess(text('savedPassword'));
      }
    } catch (err) {
      const code = err instanceof ApiError ? err.code : 'SERVER_ERROR';
      setError(
        code === 'INVALID_PASSWORD'
          ? text('wrongPassword')
          : code === 'USERNAME_IS_ALREADY_TAKEN'
            ? text('usernameTaken')
            : /USERNAME/.test(code)
              ? t(lang, 'usernameHint')
              : code === 'CREDENTIAL_ACCOUNT_NOT_FOUND'
                ? text('noPassword')
                : errorText(lang, code),
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Dialog
        open
        onOpenChange={(open) => {
          if (!open && !busy && !crop) onClose();
        }}
      >
        <DialogContent
          className="account-dialog"
          showCloseButton={false}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            onClosed();
          }}
          onEscapeKeyDown={(e) => {
            if (busy || crop) e.preventDefault();
          }}
          onInteractOutside={(e) => {
            if (busy || crop) e.preventDefault();
          }}
        >
          <div className="account-dialog-heading">
            <DialogTitle>{text(mode)}</DialogTitle>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t(lang, 'close')}
              disabled={busy}
              onClick={onClose}
            >
              <X size={18} />
            </Button>
          </div>
          <DialogDescription>
            {mode === 'password'
              ? text('passwordBody')
              : mode === 'profile'
                ? text('identityHint')
                : t(lang, 'language')}
          </DialogDescription>
          {mode === 'language' ? (
            <div className="account-language-list">
              {languages.map((locale) => (
                <Button
                  key={locale}
                  variant={locale === lang ? 'default' : 'outline'}
                  aria-pressed={locale === lang}
                  onClick={() => {
                    onLanguageChange(locale);
                    onClose();
                  }}
                >
                  {languageNames[locale]}
                  {locale === lang && <Check size={16} />}
                </Button>
              ))}
            </div>
          ) : (
            <form onSubmit={submit}>
              <fieldset disabled={busy}>
                {mode === 'profile' ? (
                  <>
                    <div className="profile-avatar-editor">
                      <AccountAvatar
                        seed={user.username || user.id}
                        image={preview || (remove ? null : user.image)}
                        className="profile-avatar"
                      />
                      <div>
                        <Label htmlFor="profile-avatar">{text('avatar')}</Label>
                        <Input
                          id="profile-avatar"
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          aria-describedby="avatar-hint"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            e.target.value = '';
                            setError('');
                            setSuccess('');
                            if (!file) return;
                            if (file.size > 5 * 1024 * 1024) setError(t(lang, 'tooLarge'));
                            else if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type))
                              setError(t(lang, 'invalidPhoto'));
                            else setCrop(file);
                          }}
                        />
                      </div>
                    </div>
                    <p id="avatar-hint" className="hint">
                      {text('avatarHint')}
                    </p>
                    {(avatar || (user.image && !remove)) && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setAvatar(null);
                          setRemove(true);
                          setSuccess('');
                        }}
                      >
                        {text('defaultAvatar')}
                      </Button>
                    )}
                    <Label htmlFor="profile-name">{text('name')}</Label>
                    <Input
                      id="profile-name"
                      name="name"
                      defaultValue={user.name}
                      required
                      maxLength={60}
                      autoComplete="nickname"
                    />
                    <Label htmlFor="profile-username">{t(lang, 'username')}</Label>
                    <div className="profile-username-input">
                      <span aria-hidden="true">@</span>
                      <Input
                        id="profile-username"
                        name="username"
                        defaultValue={user.username || ''}
                        autoComplete="username"
                        autoCapitalize="none"
                        spellCheck={false}
                        required
                        minLength={3}
                        maxLength={30}
                        pattern="[A-Za-z0-9_]+"
                        aria-describedby="profile-username-hint"
                      />
                    </div>
                    <p id="profile-username-hint" className="hint">
                      {t(lang, 'usernameHint')}
                    </p>
                    <div className="profile-identity">
                      <span>
                        {t(lang, 'email')}: {user.email}
                      </span>
                    </div>
                    {!user.emailVerified && verificationEnabled && (
                      <div className="profile-email-warning">
                        <span>{text('emailUnverified')}</span>
                        <Link to={`/${lang}/verify-email`} onClick={onClose}>
                          {verificationText(lang, 'title')}
                        </Link>
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    <Label htmlFor="current-password">{text('currentPassword')}</Label>
                    <Input
                      id="current-password"
                      type="password"
                      name="currentPassword"
                      autoComplete="current-password"
                      required
                      maxLength={128}
                    />
                    <Label htmlFor="new-password">{text('newPassword')}</Label>
                    <Input
                      id="new-password"
                      type="password"
                      name="newPassword"
                      autoComplete="new-password"
                      required
                      minLength={8}
                      maxLength={128}
                      aria-describedby="account-password-hint"
                    />
                    <p id="account-password-hint" className="hint">
                      {t(lang, 'passwordHint')}
                    </p>
                    <Label htmlFor="confirm-password">{text('confirmPassword')}</Label>
                    <Input
                      id="confirm-password"
                      type="password"
                      name="confirmPassword"
                      autoComplete="new-password"
                      required
                      minLength={8}
                      maxLength={128}
                    />
                  </>
                )}
                {error && (
                  <p className="error" role="alert">
                    {error}
                  </p>
                )}
                {success && (
                  <p className="success" role="status">
                    {success}
                  </p>
                )}
                <Button className="account-save" type="submit" disabled={busy}>
                  {busy ? t(lang, 'saving') : text('save')}
                </Button>
              </fieldset>
            </form>
          )}
        </DialogContent>
      </Dialog>
      {crop && (
        <AvatarCropDialog
          file={crop}
          lang={lang}
          onCancel={() => setCrop(null)}
          onError={() => {
            setCrop(null);
            setError(t(lang, 'invalidPhoto'));
          }}
          onCrop={(file) => {
            setAvatar(file);
            setRemove(false);
            setCrop(null);
          }}
        />
      )}
    </>
  );
}
