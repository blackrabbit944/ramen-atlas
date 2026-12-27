import { languages, type Lang } from '../i18n';
const copy = {
  title: ['メールアドレスを確認', '验证邮箱', '驗證電子郵件', '이메일 인증', 'Verify email'],
  body: [
    '登録したメールアドレスに確認リンクを送ります。',
    '我们会向你的账号邮箱发送一封验证邮件。',
    '我們會向你的帳號電子郵件寄送驗證信。',
    '계정 이메일로 인증 링크를 보내드려요.',
    'We will send a verification link to your account email.',
  ],
  send: [
    '確認メールを送信',
    '发送验证邮件',
    '寄送驗證信',
    '인증 이메일 보내기',
    'Send verification email',
  ],
  sent: [
    '確認メールを送信しました。受信箱と迷惑メールをご確認ください。リンクは1時間有効です。',
    '验证邮件已发送，请检查收件箱和垃圾邮件。链接有效期为 1 小时。',
    '驗證信已寄出，請檢查收件匣與垃圾郵件。連結有效期為 1 小時。',
    '인증 이메일을 보냈어요. 받은편지함과 스팸함을 확인해 주세요. 링크는 1시간 동안 유효해요.',
    'Verification email sent. Check your inbox and spam folder. The link expires in one hour.',
  ],
  verified: [
    'メールアドレスを確認しました。同じメールアドレスで Google にログインできます。',
    '邮箱已验证。现在可以使用同邮箱的 Google 账号登录。',
    '電子郵件已驗證。現在可以使用同電子郵件的 Google 帳號登入。',
    '이메일이 인증됐어요. 이제 같은 이메일의 Google 계정으로 로그인할 수 있어요.',
    'Email verified. You can now sign in with the Google account using the same email.',
  ],
  unavailable: [
    '確認メールは現在利用できません。',
    '验证邮件暂未启用。',
    '驗證信暫未啟用。',
    '현재 이메일 인증을 사용할 수 없어요.',
    'Email verification is not enabled yet.',
  ],
  failed: [
    'メールを送信できませんでした。しばらくしてから再度お試しください。',
    '邮件暂时发送失败，请稍后重试。',
    '郵件暫時寄送失敗，請稍後重試。',
    '이메일을 보내지 못했어요. 잠시 후 다시 시도해 주세요.',
    'The email could not be sent. Please try again later.',
  ],
  invalid: [
    '確認リンクが無効か期限切れです。ログインして新しいリンクを送信してください。',
    '验证链接无效或已过期，请登录后重新发送。',
    '驗證連結無效或已過期，請登入後重新寄送。',
    '인증 링크가 유효하지 않거나 만료됐어요. 로그인한 뒤 다시 보내 주세요.',
    'The verification link is invalid or expired. Sign in to request a new one.',
  ],
  signedOut: [
    'アカウントにログインしてメールの確認状況をご確認ください。',
    '请登录账号查看邮箱验证状态。',
    '請登入帳號查看電子郵件驗證狀態。',
    '로그인해 이메일 인증 상태를 확인해 주세요.',
    'Sign in to check your email verification status.',
  ],
  subject: [
    '東京ラーメン地図：メールアドレスの確認',
    '东京拉面地图：验证你的邮箱',
    '東京拉麵地圖：驗證你的電子郵件',
    '도쿄 라멘 지도: 이메일 인증',
    'Tokyo Ramen Atlas: verify your email',
  ],
  mailBody: [
    '下のリンクからメールアドレスを確認してください。リンクは1時間有効です。',
    '请点击下方按钮确认你的邮箱，链接有效期为 1 小时。',
    '請點擊下方按鈕確認你的電子郵件，連結有效期為 1 小時。',
    '아래 링크를 눌러 이메일을 인증해 주세요. 링크는 1시간 동안 유효해요.',
    'Confirm your email using the link below. It expires in one hour.',
  ],
  ignore: [
    '心当たりがない場合、このメールは無視してください。',
    '如果不是你本人操作，请忽略这封邮件。',
    '如果不是你本人操作，請忽略這封郵件。',
    '요청하지 않았다면 이 이메일을 무시해 주세요.',
    'If you did not request this, you can ignore this email.',
  ],
} as const;
export const verificationText = (lang: Lang, key: keyof typeof copy): string =>
  copy[key][languages.indexOf(lang)];
