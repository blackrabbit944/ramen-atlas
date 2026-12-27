import { verificationText } from '../src/components/email-verification-copy';
import { type Lang, languages } from '../src/i18n';
import { languageFromAcceptLanguage } from '../src/language-detection';

export interface EmailEnv {
  EMAIL?: SendEmail;
  AUTH_EMAIL_FROM?: string;
  EMAIL_VERIFICATION_ENABLED?: string;
}
export const emailVerificationEnabled = (env: EmailEnv) =>
  env.EMAIL_VERIFICATION_ENABLED === 'true' && Boolean(env.EMAIL && env.AUTH_EMAIL_FROM);

const escapeHTML = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!,
  );
export function verificationMessage(
  to: string,
  url: string,
  from: string,
  request?: Request,
): EmailMessageBuilder {
  const callback = new URL(url).searchParams.get('callbackURL');
  const locale = callback ? (new URL(callback, url).pathname.split('/')[1] as Lang) : undefined;
  const lang =
    locale && languages.includes(locale)
      ? locale
      : languageFromAcceptLanguage(request?.headers.get('Accept-Language') ?? null);
  const text = (key: Parameters<typeof verificationText>[1]) => verificationText(lang, key);
  return {
    from: { name: 'Tokyo Ramen Atlas', email: from },
    to,
    subject: text('subject'),
    text: `${text('mailBody')}\n\n${url}\n\n${text('ignore')}`,
    html: `<!doctype html><html lang="${lang}"><body style="margin:0;background:#fff;color:#111;font-family:Arial,sans-serif"><main style="max-width:520px;margin:32px auto;padding:24px;border-top:4px solid #1238a0"><h1 style="font-size:24px">${escapeHTML(text('subject'))}</h1><p style="line-height:1.7">${escapeHTML(text('mailBody'))}</p><p style="margin:32px 0"><a href="${escapeHTML(url)}" style="display:inline-block;padding:14px 24px;background:#1238a0;color:#fff;text-decoration:none">${escapeHTML(text('title'))}</a></p><p style="font-size:13px;line-height:1.7;color:#555">${escapeHTML(text('ignore'))}</p></main></body></html>`,
  };
}
export async function sendVerification(
  env: EmailEnv,
  user: { email: string },
  url: string,
  request?: Request,
) {
  if (!emailVerificationEnabled(env)) throw new Error('Email verification is not configured');
  try {
    const result = await env.EMAIL!.send(
      verificationMessage(user.email, url, env.AUTH_EMAIL_FROM!, request),
    );
    if (!result.messageId) throw new Error('Email was not accepted');
  } catch {
    // Never put the verification URL/token or provider response in logs.
    throw new Error('Verification email could not be sent');
  }
}
