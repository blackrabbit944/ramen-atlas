# Cloudflare 验证邮件

网站端已实现验证邮件：Better Auth 生成和校验验证链接，1 小时有效；邮件通过 Cloudflare Workers 的 `send_email` 原生绑定发送。现有密码登录不强制验证邮箱；尚未验证的已登录用户可从个人资料提示条右侧打开“验证邮箱”，主动发送邮件。已验证用户不显示提示条和操作入口。注册后进入验证页，用户点击发送。未配置时不开放发送入口。

当前状态：专用邮件管理 token 已由用户存入忽略且权限为 600 的 `.dev.vars`，变量名为 `CF_EMAIL_TOKEN`。已验证令牌有效、发信域名 `xiaofushi.com` 已启用、DNS 状态为 `ready`；账号收件人模式为 `arbitrary`，当前配额为每日 1000 封。现有部署 token 继续用于部署；生产发信使用原生 Worker 绑定，无需把管理 token 上传到 Worker。

`wrangler.toml` 已启用 `EMAIL` 绑定和验证邮件开关，发件地址为 `ramen@xiaofushi.com`。真实邮件送达与用户点击验证链接仍待实际收件确认。

## Cloudflare 需要完成的设置

1. 在 dreamcog@gmail.com 所属账号中打开 Compute → Email Service → Email Sending，使用 Onboard Domain 接入 `xiaofushi.com`（或该域名下独立的发信子域名）。确认界面显示发信 DNS 已就绪。不要替换现有收信 MX 记录。
2. 面向普通注册用户发送验证邮件需要 Workers Paid；Workers Free 只允许发给事先在 Cloudflare 验证过的收件地址。付费开通由账号持有人确认。
3. 预定发件地址为 `ramen@xiaofushi.com`。若使用独立发信子域名，修改下方发件地址保持一致。
4. 专用管理 token 使用 `.dev.vars` 的 `CF_EMAIL_TOKEN`，不要将 token 提交到 Git。

## 当前绑定配置

`wrangler.toml` 顶层绑定与现有 `[vars]` 中的变量：

```toml
[[send_email]]
name = "EMAIL"
allowed_sender_addresses = ["ramen@xiaofushi.com"]
remote = false

# 放到现有 [vars] 中：
# AUTH_EMAIL_FROM = "ramen@xiaofushi.com"
# EMAIL_VERIFICATION_ENABLED = "true"
```

开发时不设置 `remote = true`，避免自动化测试或本地开发发出真实邮件。

部署后 `/api/config` 应返回 `emailVerification: true`。用户登录后访问 `/zh/verify-email` 点击“发送验证邮件”，确认收件、打开链接、验证状态更新。验证通过后，同邮箱 Google 登录可按 Better Auth 默认规则关联原账号。Google 已显式关联过的账号无需再次关联。

配置好绑定不代表邮件一定送达；需检查 Cloudflare Email Sending Activity、邮箱收件箱和垃圾邮件，完成真实收件测试后再宣布启用成功。

参考：[Cloudflare 邮件发送入门](https://developers.cloudflare.com/email-service/get-started/send-emails/)、[套餐限制](https://developers.cloudflare.com/email-service/platform/limits/)、[Workers 发信 API](https://developers.cloudflare.com/email-service/api/send-emails/workers-api/)。
