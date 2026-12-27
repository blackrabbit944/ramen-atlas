# Google 登录配置

网站的登录、注册页及 Better Auth Google provider 已接好。生产环境已配置 `GOOGLE_CLIENT_ID` 和 `GOOGLE_CLIENT_SECRET` 两项 Cloudflare Worker secret，`GET /api/config` 已返回 `google: true`，登录按钮已显示。已验证按钮跳转到 Google 登录页，客户端 ID 和回调地址正确；用户完成 Google 授权并返回网站的完整流程尚待实际账号验证。凭据没有写入仓库。

生产环境已切换到独立项目的新客户端 `987453205012-mgkl6ucav6kl8rlmaa73h976f0amhlbq.apps.googleusercontent.com`，并验证授权请求的客户端 ID 和回调地址正确。Google 登录页目前展示 `xiaofushi.com`，不再显示 `100QA`。应用名称和徽章需在新项目的 Google Auth platform → Branding 中配置；若为 External / Production，应按控制台要求验证并发布品牌后再检查展示。

已准备上传用徽章：`docs/assets/ramen-oauth-badge-120.png`，以及同目录的 512×512 版本。

## 原密码账号关联 Google

如果同邮箱的原密码账号尚未验证邮箱，Better Auth 默认阻止自动关联并返回 `account_not_linked`。先用原密码登录，从个人资料的“邮箱尚未验证”提示条右侧进入验证页，发送并完成邮箱验证，再使用同邮箱 Google 登录。此流程沿用现有用户 ID，不覆盖昵称、头像或手账。已验证邮箱不再显示提示条；个人资料不提供单独的 Google 关联按钮。旧 `/zh/link-google` 地址兼容跳转到验证邮箱页。

OAuth 错误会返回本站登录/验证页面，显示可操作提示；旧的 `/api/auth/error` 链接会跳转到本地语言登录页。邮箱验证另见 [Cloudflare 邮件配置](cloudflare-email-setup.md)，发信域名与权限已就绪，已配置原生绑定；实际送达仍待收件确认。

1. 使用自己的 Google 账号打开 <https://console.cloud.google.com/auth/overview>，创建或选择一个项目。
2. 在 Google Auth platform 配置 Branding（应用名“东京拉面地图”、支持邮箱与联系邮箱）；Audience 选 External。测试阶段添加自己的 Google 账号为测试用户。
3. Clients → Create client → Web application。配置：
   - Authorized JavaScript origins: `https://ramen.xiaofushi.com`
   - Authorized redirect URIs: `https://ramen.xiaofushi.com/api/auth/callback/google`
4. 下载 OAuth 客户端 JSON。它包含 `client_id` 与 `client_secret`，不要提交到 Git 仓库或复制到日志。可通过文件交付给维护者，或者在 Cloudflare 的 `ramen-atlas` Worker 的 Variables and Secrets 中分别添加加密 Secret：`GOOGLE_CLIENT_ID`、`GOOGLE_CLIENT_SECRET`。
5. 部署后，检查 `/api/config` 的 `google: true`；用测试账号完成真实登录，确认返回最初的店铺或手账、用户名自动生成、会话正常。对所有访客开放前，在 Google Auth platform 按实际页面要求完成发布。

只需基本身份信息（openid、email、profile），不用申请 Gmail 或 Drive 权限。

参考：[Google 官方配置说明](https://developers.google.com/identity/oauth2/web/guides/get-google-api-clientid)、[Better Auth Google provider](https://better-auth.com/docs/authentication/google)。

## iOS 系统浏览器登录

iOS 与网页共用原有 Google Web 客户端、Google HTTPS 回调和账号关联规则。配置有效时，`/api/config` 同时返回 `google` 和 `iosGoogle`。发布网站时请保留 `worker/ios-google.ts` 和 `worker/index.ts` 中的 iOS 路由。

1. iOS 生成独立的 32 字节随机 state 与 verifier，编码为小写十六进制，计算 verifier 字符串的 SHA-256 十六进制摘要作为 challenge。
2. 系统认证会话打开 `GET /api/ios/google/start?state=…&challenge=…`，由 Better Auth 发起 Google OAuth。Google 回调仍为 `/api/auth/callback/google`。
3. `/api/ios/google/finish` 检查浏览器的临时 Cookie 和 nonce，向固定的 `com.xiaofushi.ramenatlas://oauth/google` 返回 state 和一次性 code。浏览器回调不携带登录 Cookie。
4. 应用检查 state 后向 `POST /api/ios/google/exchange` 发送 JSON 格式的 code 与 verifier，并设置站点 Origin。授权码 60 秒内有效，成功兑换一次后失效。应用通过响应的 Set-Cookie 建立会话。

本地验证可在启动 Wrangler 时用 `--var` 设置仅供测试的 Google 客户端 ID 和密钥。运行 `node scripts/test-ios-handoff.mjs` 验证重定向、一次性兑换、错误校验值和重放。脚本仅访问 127.0.0.1，使用本地注册会话代替 Google 实际授权后的会话。真实 Google 账号需另行验证。
