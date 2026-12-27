import { languages, type Lang } from '../i18n';

const copy = {
  needsLink: [
    'このメールアドレスのアカウントはすでにあります。元のパスワードでログインしてメールアドレスを確認すると、Google でログインできます。訪問記録はそのまま残ります。',
    '这个邮箱已有账号。请先用原密码登录并验证邮箱，验证后即可使用同邮箱的 Google 账号登录。原来的手账记录会保留。',
    '這個電子郵件已有帳號。請先用原密碼登入並驗證電子郵件，驗證後即可使用同電子郵件的 Google 帳號登入。原本的手帳紀錄會保留。',
    '이 이메일로 만든 계정이 있어요. 기존 비밀번호로 로그인하고 이메일을 인증하면 같은 이메일의 Google 계정으로 로그인할 수 있어요. 방문 기록은 유지돼요.',
    'An account already exists for this email. Sign in with your original password and verify your email, then use Google with the same email. Your journal is kept.',
  ],
  mismatch: [
    'メールアドレスが一致しません。下記と同じメールアドレスの Google アカウントを選んでください。',
    '邮箱不一致，请选择与下方邮箱相同的 Google 账号。',
    '電子郵件不一致，請選擇與下方電子郵件相同的 Google 帳號。',
    '이메일이 일치하지 않아요. 아래 이메일과 같은 Google 계정을 선택해 주세요.',
    'The emails do not match. Choose the Google account with the email shown below.',
  ],
  failed: [
    'Google の認証を完了できませんでした。もう一度お試しください。',
    '未能完成 Google 授权，请重试。',
    '未能完成 Google 授權，請重試。',
    'Google 인증을 완료하지 못했어요. 다시 시도해 주세요.',
    'Google authorization could not be completed. Please try again.',
  ],
  expired: [
    'もう一度ログインしてお試しください。',
    '请重新登录后再试。',
    '請重新登入後再試。',
    '다시 로그인한 뒤 시도해 주세요.',
    'Please sign in again and retry.',
  ],
} as const;

export const googleAuthText = (lang: Lang, key: keyof typeof copy): string =>
  copy[key][languages.indexOf(lang)];
export function googleAuthError(lang: Lang, code: string) {
  if (
    [
      "email_doesn't_match",
      'email_does_not_match',
      'LINKING_DIFFERENT_EMAILS_NOT_ALLOWED',
    ].includes(code)
  )
    return googleAuthText(lang, 'mismatch');
  if (
    ['SESSION_EXPIRED', 'UNAUTHORIZED', 'FRESH_SESSION_REQUIRED', 'reauthenticate'].includes(code)
  )
    return googleAuthText(lang, 'expired');
  return googleAuthText(lang, 'failed');
}
