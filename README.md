# Ramen Atlas · 東京ラーメン地図

免费、无社交的东京拉面地图。浏览精选店铺，登录后记录评分、感受与照片，点亮自己的地图，并分享只读链接。

![Ramen Atlas 预览](public/og-card.png)

## 功能

- 用户可在 `/:lang/contribute` 用一句话或详细资料、图片推荐新店，后台搜索核查后自动收录；每天全站最多核查 20 次，每人最多提交 3 条。首页公开店铺列表使用 2 小时 KV 缓存，个人状态实时叠加。配置、接口与处理规则见 [用户提交与缓存说明](docs/community-submissions.md)。

- `/ja/`、`/zh/`、`/zh-tw/`、`/ko/`、`/en/` 五语界面；日文店名始终保留，配有五语名称与简介字段。
- 首页 MapLibre 地图、汤底/区域/奖项筛选、热门/米其林星级/必比登专区。无打卡时显示未评分，不生成虚假热度。
- 店铺详情、按每人最近一次计算的评分汇总与分布、分页用户评价；点击「吃过」打开评分/感受/照片弹层，日期自动记录，可上传 1–6 张照片。
- Better Auth 邮箱密码与 Google 登录、Cloudflare 邮箱验证、可编辑用户名和头像；D1 持久化用户、凭据、会话和登录限流记录。
- 我的拉面手账：蓝底选中状态的「我去过 / 我想去」标签。我去过上方为到访地图，下方为按时间倒序或个人评分排序的店铺列表；每店展示最近一次记录的评分、感受、照片和日期。按**不同店铺数**统计，重复打卡的原始历史仍保留在数据库。
- 点击手账中的店名进入店铺页。我想去列表沿用店铺封面，按添加时间倒序。公开分享页继续显示地图和已到访店铺列表。
- `/:lang/u/:username` 及 `/u/:username` 匿名只读分享页。Worker 在 HTML 中注入五语 OG 标题、描述、规范链接和 PNG 预览图，爬虫不需要执行 React。
- 白底黑字与深蓝点缀、黑白手绘插图、全直角控件、移动端布局、SVG 图标、键盘焦点、表单标签、错误/空状态、瓦片加载失败提示与可独立使用的店铺列表。

## 技术架构

```text
浏览器 React + Vite + React Router
  ├─ MapLibre GL JS → OpenStreetMap 标准栅格瓦片
  ├─ /api/auth/* → Better Auth → Drizzle D1 adapter
  ├─ /api/* → Cloudflare Worker → D1
  ├─ POST /api/checkins (multipart) → Worker → R2 + D1
  └─ /photos/:key → Worker → R2

Worker ASSETS binding → dist/ SPA
Worker HTMLRewriter → 公开分享页 OG metadata
```

同源应用，无额外 Node 服务器、外部认证数据库或外部图片服务。MapLibre 和其 Web Worker 单独打包，登录页不加载地图包。D1 不使用交互式事务；图片写入后数据库失败会删除对应 R2 对象。

界面控件使用 [shadcn/ui](https://ui.shadcn.com/docs/installation/vite)（Radix）与 Tailwind CSS 4。
`src/components/ui/` 保存可直接修改的组件源码，`components.json` 配置组件生成路径，
`src/theme.css` 管理白底深蓝主题 token，`src/ink.css` 管理正式字体与黑白插图排版，`src/styles.css` 保留地图、店铺卡片及响应式布局；`src/chrome.css` 统一页头与首页的内容边界、按钮尺寸和筛选排列。
按钮、下拉框、输入框、文本域、标签、评分弹窗、星级单选、徽章、进度条、骨架屏和隐私折叠区共用这些组件。
`AtlasSelect` 统一语言／汤底／区域／年份选择；`CheckinDialog` 封装打卡表单、照片上传及弹窗焦点恢复。
文件字段使用 shadcn Input，头像上传支持正方形裁剪。

新增基础组件可运行 `npx shadcn@latest add <component>`；项目使用 `@/lib/utils` 的 `cn` 合并样式。
下拉框测试通过可见的 `combobox`／`option` 操作，不能再对旧原生 select 调用 `selectOption()`。

主要代码：

| 路径                                    | 内容                                     |
| --------------------------------------- | ---------------------------------------- |
| `src/main.tsx`                          | 路由、页面、表单及展示组件               |
| `src/Map.tsx`                           | 地图、奖项标记、已到访状态、外部瓦片容错 |
| `src/i18n.ts`                           | 五语文案、汤底及区域标签                 |
| `src/api.ts`                            | Better Auth 客户端、API 封装、照片重编码 |
| `worker/index.ts`                       | REST API、上传、照片读取、OG HTML        |
| `worker/auth.ts` / `worker/schema.ts`   | 认证配置和 Drizzle schema                |
| `db/migrations/0001_initial.sql`        | D1 建表与索引                            |
| `db/seed.json` / `db/seed-sources.json` | 20 家样例及来源说明                      |
| `scripts/import-shops.mjs`              | 校验、幂等 UPSERT 导入                   |
| `tests/flows.spec.ts`                   | 浏览器与 API 端到端测试                  |

## 本地运行

公开网页搜索与正文抓取已准备为独立本地工具，支持 Exa、Tavily、Firecrawl、Jina 和 Gemini Grounding。
运行 `npm run research -- init` 初始化配置，`npm run research -- status` 查看配置状态；
完整命令、缓存和用量说明见 [采集方法](docs/research-sources.md)。默认预览计划，结果先进入待核验缓存。

推荐 Node.js 24（`.nvmrc`），至少 22.12。无需 Cloudflare 登录或远程资源。

```sh
npm ci
npm run setup:production
npm run dev
```

打开 **http://127.0.0.1:8787/zh/**。统一使用 `127.0.0.1`，不要混用 `localhost`；认证 Origin 必须与 `BETTER_AUTH_URL` 一致。

`npm run setup:production` 会：

1. 如果没有 `.dev.vars`，生成随机的本地 `BETTER_AUTH_SECRET`，文件权限为 `0600`，不覆盖已有 secret。
2. 运行本地 D1 migrations。
3. 将 327 家店铺、米其林历史、五语介绍、参考链接与视频导入本地 D1。

`npm run setup` 仍可用于只导入 20 家样例的轻量开发；完整回归测试使用上述完整数据环境。

`npm run dev` 先构建 React，再启动真实 `wrangler dev --ip 127.0.0.1 --port 8787`。D1/R2 数据保存在 `.wrangler/state/`，重启仍保留。Worker 文件自动重载；修改前端后另开终端运行 `npm run build` 即可更新 `dist/`。

`.dev.vars`、`.wrangler`、测试产物和 `dist` 均不会提交。环境参考 `.dev.vars.example`。本项目已使用真实 Wrangler、本地 D1 和本地 R2 验证，不依赖替代 mock 后端。

### 手动验收

1. 注册邮箱与用户名（3–30 位英文字母/数字/下划线），密码 8–128 字符。
2. 退出后用邮箱和密码登录。
3. 打开任意店铺，点击「吃过」打开弹层，选择 1–5 星、填写感受，日期自动记录，可选上传 1–6 张 JPEG/PNG/WebP（每张最大 5 MB）。
4. 保存后查看店铺打卡列表与平均分；进入“我的地图”，确认店铺被点亮、统计为 `1 / 327`。
5. 点击“分享地图”，在无痕窗口打开链接。只能浏览，不需要账号。
6. 再次打卡同一家，店铺统计仍为 `1 / 327`。

### 自动验收

```sh
npx playwright install chromium
npm run check
```

自动化测试覆盖完整注册/退出/登录/照片上传/R2 读取/我的地图/匿名分享/OG、重复到访去重、API 鉴权和跨用户隔离、Origin 校验、评分/日期/文本/图片边界、店铺筛选、404、五语页面、390px 手机无横向溢出和空星级状态。测试会在**本地** D1 留下随机测试账号与打卡，可重复运行。

测试仅替换外部瓦片和字体请求以保证 CI 稳定；应用 API、Better Auth、D1 和 R2 均是真实本地实现。实际 OSM 瓦片另做浏览器目视验证。CI 使用同样流程，不包含部署步骤。

```sh
npm run format:check
node scripts/import-shops.mjs db/seed.json --validate
```

## API

店铺对象新增 `editorial_photo`（可为 `null`），包含 `url`、`source_url`、`publisher`、`width`、`height`，供客户端展示经筛选的店铺拉面照片及出处。选择规则见 [店铺介绍配图](docs/shop-editorial-photos.md)。

成功返回 JSON，业务错误返回 `{ "error": "CODE" }`，前端按五语翻译。Better Auth 使用其自身错误格式。

| 方法与路径                                                         | 说明                                                                                              |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| `GET /api/shops`                                                   | `{ shops, areas }`，按打卡数、平均分、日文名称排序                                                |
| `GET /api/shops?soup_type=shio&area=Shibuya&michelin=bib_gourmand` | 三项筛选可单独或组合使用                                                                          |
| `GET /api/shops/:id`                                               | `{ shop, checkins, nextOffset }`，平均分来自真实打卡；列表每页 30 条                              |
| `GET /api/shops/:id?offset=30`                                     | 后续打卡页                                                                                        |
| `POST /api/checkins`                                               | 登录必需；同源 `Origin` 必需；推荐 multipart，字段见下                                            |
| `GET /api/me/checkins`                                             | 登录必需，返回当前用户自己的 `{ user, shops, checkins, visited, target }`                         |
| `GET /api/users/:username/map`                                     | 公开，只返回 `{ user: { username }, shops, visited, target }`，不包含邮箱、用户 ID 或原始打卡记录 |
| `GET /api/config`                                                  | 返回 Google 按钮是否启用、是否显示样例提示；不返回凭据                                            |
| `/api/auth/*`                                                      | Better Auth handler                                                                               |
| `GET /photos/:key`                                                 | 读取公开的 R2 图片                                                                                |

账号菜单：登录后显示头像与昵称，资料、密码、语言和退出入口位于下拉菜单。未登录时保留顶部语言选择器。

- `POST /api/me/profile`：登录与同源 Origin 必需；multipart 字段 `name`（1–60 字符）、`username`（可选，3–30 位英文字母、数字或下划线，保存为小写）、`avatar`（可选 JPEG/PNG/WebP，≤5 MB）、`remove_avatar=true`（可选）。只更新当前用户的昵称、用户名和头像，邮箱保持原值。用户名由 Better Auth 检查唯一性，修改后公开地图链接随之变化；用户 ID、手账和想去记录保持不变。省略 `username` 时兼容旧客户端。网页上传先弹出正方形裁剪，缩放或拖动后输出 512×512 WebP，再保存资料；响应沿用 Better Auth 的状态与会话 Cookie。
- `POST /api/auth/change-password`：沿用 Better Auth，传入 `currentPassword`、`newPassword`、`revokeOtherSessions=true`。修改后当前设备保持登录，其他会话失效。
- 默认头像采用 [DiceBear Jonna Kids](https://www.dicebear.com/styles/jonna-kids/)（CC0），通过本地 `@dicebear/core` 和 `@dicebear/styles` 生成；用户名作为种子，修改用户名时默认头像会相应变化，不发送给外部头像服务。自定义头像优先，可恢复默认头像。

打卡字段：`shop_id`、`rating`（整数 1–5）、`comment`（最多 1000 字符，可空）、`visited_at`（可选，省略时自动记录东京当天；兼容旧客户端传入有效 `YYYY-MM-DD`，不晚于东京当天）、`photo`（可选，重复同名 multipart 字段上传最多 6 张，每张最大 5 MB）。也支持无照片的 JSON 请求；不接受外部 `photo_url`，照片 URL 只能由服务器生成。

店铺对象的 `want_count` 是当前想吃人数，`eaten_count` 是去重后的吃过人数，多次打卡不重复计人。打卡接口返回 `photo_urls` 数组，同时保留 `photo_url`（第一张）兼容旧客户端。编辑时可传 `retained_photos`（已有照片 URL 的 JSON 数组），只能保留当前用户在该店最近记录里的照片；已有照片加新照片合计最多 6 张。

数据库保存规格中的 shops/checkins 字段。Better Auth 使用 `users`、`sessions`、`accounts`、`verifications`、`rate_limits` 表；`users.username` 唯一、不区分大小写。用户名创建后固定，避免分享链接因改名失效。注册无 username 的 OAuth 用户自动分配 `ramen_<随机值>`。

## 导入正式 300 家数据

**用 `db/seed.json` 作为格式模板**，输出 JSON 数组，每项包含全部 18 个字段：

```json
{
  "id": "afuri-ebisu",
  "name_ja": "AFURI 恵比寿",
  "name_zh": "阿夫利 惠比寿",
  "name_zh_tw": "阿夫利 惠比壽",
  "name_ko": "아후리 에비스",
  "name_en": "Afuri Ebisu",
  "lat": 35.6491,
  "lng": 139.7108,
  "area": "Shibuya",
  "station": "恵比寿 / Ebisu",
  "soup_type": "shio",
  "price_band": 2,
  "michelin": "none",
  "intro_ja": "恵比寿の柚子塩ラーメン。",
  "intro_zh": "惠比寿的柚子盐味拉面。",
  "intro_zh_tw": "惠比壽的柚子鹽味拉麵。",
  "intro_ko": "에비스의 유자 시오 라멘.",
  "intro_en": "Yuzu shio ramen in Ebisu."
}
```

```sh
# 先校验，再导入本地进行检查
node scripts/import-shops.mjs path/to/tokyo-300.json --validate
node scripts/import-shops.mjs path/to/tokyo-300.json --local

# 队长配置真实 D1 后，显式导入远程（不会由本地 setup 自动触发）
node scripts/import-shops.mjs path/to/tokyo-300.json --remote
```

- `id` 必须稳定、唯一，为小写字母/数字/连字符 slug；不要因店名翻译变化重新生成 ID。
- 脚本验证必填五语字段、枚举、价格档位、东京坐标范围（35.4–35.95 N，138.9–140 E）、重复 ID，并安全转义 SQL。
- UPSERT 更新现有店铺，**不删除**不在文件中的旧店铺，也不会破坏已有打卡外键。若输入是完整 300 家，需包含原样例的稳定 ID；否则原样例仍会保留。
- `soup_type`：`shoyu/miso/tonkotsu/shio/gyokai/iekei/jiro/tsukemen/tantan/vegan/other`。
- `price_band`：1 `< ¥1,000`，2 `¥1,000–1,999`，3 `≥ ¥2,000`，按普通一碗的参考价格分类。
- `michelin`：`none/bib_gourmand/star`；使用当期资料，不把历史星级当作现状。
- `area` 使用东京 23 区日文全名（如 `渋谷区`）；区外为 `outside-23`。界面通过 `areaRows` 提供五语标签，下拉框按行政区代码顺序固定列出 23 区。车站字段单独保留。
- 正式数据导入与核验完成后，将 `wrangler.toml` 的 `DATASET_STAGE` 改为 `production`，界面就不再显示“20 家样例/准备 300 家”的提示。

### 样例来源与准确度

20 家均为真实东京店铺，简介为自行编写的简短介绍，未收集或复制用户评论及店铺照片；卡片上的拉面是原创 SVG 示意图，不代表实际出品。来源记录在 `db/seed-sources.json`。

必比登样例参考 [MICHELIN 东京拉面列表](https://guide.michelin.com/en/jp/tokyo-region/restaurants/ramen)（检查日期 2026-12-25）。该列表当前没有拉面星级店，样例因此不人为填充星级专区，但代码、筛选与标记支持 `star`。其他店铺参考 [一兰](https://ichiran.com/shop/tokyo/shibuya/)、[AFURI](https://afuri.com/findus/)、[风云儿](https://www.fu-unji.com/)、[面屋武藏](https://menya634.co.jp/storelist/) 和 [东京站六厘舍](https://www.tokyoeki-1bangai.co.jp/shop/detail/index_cd-000044.html)。

**样例坐标是近似位置、价格为参考档位，不是已逐店核实的正式导航数据。** 正式导入前，队长需按门店地址核准经纬度、价格、营业状态、预约方式和当期奖项。当前完整数据位于 `db/seed-300.json`（327 家），历史说明仅描述初始样例。

## 当前生产发布

线上地址为 https://ramen.xiaofushi.com/，使用 `dreamcog@gmail.com` 的 Cloudflare 账户。
本项目的 `.env.deploy` 保存 `CLOUDFLARE_API_TOKEN` 和 `CLOUDFLARE_ACCOUNT_ID`，
文件已由 `.gitignore` 排除，仅允许本机当前用户读写，不要提交或放入前端资源。

运行 `npm run deploy` 会先构建，再使用这份 Token 发布现有 Worker；
发布脚本会核对账号与 `wrangler.toml` 一致，不依赖 Wrangler 的默认 OAuth 登录。
数据库导入与迁移仍是独立步骤。

### 首次部署配置参考

`wrangler.toml` 已配置 Worker、静态资源、`nodejs_compat`、D1 和 R2；生产资源由队长创建/绑定。

| Binding / 环境变量                          | 用途与配置                                                                               |
| ------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `ASSETS`                                    | Wrangler 上传 `dist/` 产生的静态资源 binding                                             |
| `DB`                                        | D1，`database_name = ramen-atlas`；将全零 `database_id` 换成真实 UUID                    |
| `PHOTOS`                                    | R2；创建 `ramen-atlas-photos` 或修改 `bucket_name`。无需启用 R2 公共域名                 |
| `BETTER_AUTH_URL`                           | 改成唯一的生产 HTTPS origin，例如 `https://ramen.example.com`，不要带路径                |
| `BETTER_AUTH_SECRET`                        | 用 `wrangler secret put BETTER_AUTH_SECRET` 写入至少 32 字符的高熵随机值；不要提交到 git |
| `DATASET_STAGE`                             | 默认 `sample`；正式数据准备好后改 `production`                                           |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | 可选，配置两者后 Google 登录按钮自动出现；建议均存为 Worker secret                       |

队长部署时的步骤参考（本次未执行）：

```sh
# 由队长在自己的 Cloudflare 账户创建资源
npx wrangler d1 create ramen-atlas
npx wrangler r2 bucket create ramen-atlas-photos
# 修改 wrangler.toml 中的 D1 ID、域名与需要的 bucket 名
npx wrangler secret put BETTER_AUTH_SECRET
npx wrangler d1 migrations apply ramen-atlas --remote
node scripts/import-shops.mjs db/seed.json --remote
npm run build
npx wrangler deploy
```

`run_worker_first = true` 是有意配置：API、照片和分享页必须先进入 Worker；其余页面通过 ASSETS 返回 SPA。Worker 使用资产根路径读取 index shell，避免 `/index.html` 的自动规范化重定向形成循环。

Google OAuth 的代码已预留。Google Console 需要配置回调：

```text
https://ramen.xiaofushi.com/api/auth/callback/google
```

本地回调为 `http://127.0.0.1:8787/api/auth/callback/google`。OAuth 需要队长提供实际客户端凭据并完成 Google Console 设置后才能线上验收；没有凭据时按钮隐藏，不影响邮箱登录。

## 数据与运行边界

- 邮箱、密码凭据与会话不公开。店铺页展示打卡人的用户名、评分、感受和照片；分享地图展示用户名及到访店铺。界面保存前会明确说明公开范围。
- 浏览器上传先重编码到 WebP 并缩至最长边 2048，去掉 EXIF/GPS；API 检查 5 MB 上限、文件签名及 MIME，限制整个请求到 31 MB，拒绝 SVG/HTML 与外部图片 URL。直接调用 API 的上传者应自行移除元数据。
- 自有写接口要求同源 Origin 和有效会话；用户身份从会话提取。认证使用 D1 限流；打卡还有每用户每分钟 5 条的基础限制（非强原子并发配额），正式高流量可再接 Cloudflare 限流规则。
- OSM 归属信息保持可见，浏览器发送来源、按 HTTP 缓存头使用瓦片，无离线下载/批量预取功能。社区瓦片没有 SLA；上线和流量增长时请按 [OSM 瓦片政策](https://operations.osmfoundation.org/policies/tiles/) 选择合适的供应方式。瓦片 URL 在 `src/Map.tsx`。
- 目前字体从 Google Fonts 加载，失败使用系统字体；地图从 OSM 加载。Cookie 为 Better Auth 同源登录会话。
- 本期不含邮件验证/找回密码的发信服务、后台编辑、打卡删除与审核、账号删除面板或社交功能。前两类发信能力需要后续邮件服务配置；账号与内容管理可作为下一期产品能力。规格中的注册/登录/打卡/地图/分享已完整实现。

依赖接入参考：[Better Auth Drizzle](https://better-auth.com/docs/adapters/drizzle)、[用户名插件](https://better-auth.com/docs/plugins/username)、[Cloudflare 静态资源绑定](https://developers.cloudflare.com/workers/static-assets/binding/)。

### Award history and top navigation

The header links to `/:lang/michelin` and `/:lang/bib` in all five languages. All four navigation links share the same rounded tab style, with a gold active state and consistent hover/focus states. On narrow screens, the navigation stays on one horizontally scrollable row; the current tab is brought into view automatically. The Michelin collection includes exactly the four former one-star shops; the Bib collection includes all historical Bib recipients. Membership comes from structured `tier` and `michelin_years` fields, with separate star and Bib edition years. The existing `michelin` field represents the current reviewed edition and controls the **2026 current Bib Gourmand** badge.

`db/awards.json` is the supplied multilingual award-history dataset (139 shops). Both history collections currently contain 48 shops, including 15 current Bib Gourmand recipients; the counts match because all four former one-star shops also have Bib Gourmand history in this dataset.

Apply migration `0002_shop_awards.sql` before importing. Load the full production shop dataset first: sample seed IDs are intentionally different. The importer validates all five translations, checks every shop ID against the target database, updates only award fields, and reads the values back to verify the import. It is safe to rerun and preserves check-ins and current-edition status.

```sh
node scripts/import-awards.mjs db/awards.json --validate
npx wrangler d1 migrations apply ramen-atlas --remote
node scripts/import-awards.mjs db/awards.json --remote
npm run build
npx wrangler deploy
```

Replace `--remote` with `--local` to use a local production-data database. The regular shop importer leaves award fields unchanged on subsequent imports.

Current-edition reference: [MICHELIN Tokyo ramen Bib Gourmand list](https://guide.michelin.com/jp/en/tokyo-region/restaurants/bib-gourmand/ramen). Definition and name: [The MICHELIN Guide 101](https://guide.michelin.com/en/article/features/the-michelin-guide-101).

### Shop reference photos

`db/photo-sources.json` records each stock photograph's source page, photographer,
license URL, classification basis, download URL, dimensions, byte size and SHA-256.
These are broth illustrations, **not photographs of the assigned shops**. Some
categories use visual broth characteristics; they do not verify ingredients or
allergens. The UI labels stock photos in all five languages. Check-in photos take
priority on cards, detail pages and public atlases. Failed images fall back to the
next source, then to the existing SVG.

The initial reviewed set contains 44 distinct files: shoyu 6, miso 4, tonkotsu 6,
shio 4, gyokai 4, tsukemen 2, tantan 4, vegan 6, other 8. Iekei and Jiro currently
have no sufficiently verified sources in the reviewed Unsplash/Pexels set and
retain SVGs; tsukemen still needs two more sources to reach four per category.
These gaps are explicit in the manifest. No Google Maps or Tabelog images are used.
Total object payload: 4,487,758 bytes (4.28 MiB); all images are JPEG, width 800,
quality 80. Images live in R2, not Git.

```sh
# Download with curl and verify checksums; credentials are not needed here.
node scripts/sync-shop-photos.mjs download /tmp/ramen-photo-library
# Use configured Cloudflare credentials, never print them.
node scripts/sync-shop-photos.mjs upload /tmp/ramen-photo-library
npx wrangler d1 migrations apply ramen-atlas --remote
node scripts/assign-shop-photos.mjs --remote
npm run build
npx wrangler deploy
```

For local development use `upload-local`, local migrations and `--local` assignment.
Re-run assignment after importing or adding shops. Within each broth, shops are
sorted by SHA-256 of `soup_type:id` and photos are distributed round robin in stable
key order, giving deterministic, balanced usage (counts differ by at most one).
Changing the shop cohort may rebalance stock defaults. Assignment never changes
user check-ins. Missing categories are not substituted with unrelated broth images.
The photo route accepts both existing check-in UUID keys and scoped `shops/` keys.

Source licenses: [Unsplash](https://unsplash.com/license) and
[Pexels](https://www.pexels.com/license/). Individual source URLs are in the manifest.

### 想吃 / 吃过与用户评分

新增 `0004_wants.sql`，部署前先执行 D1 迁移。`wants` 使用 `(user_id, shop_id)` 联合主键防止重复保存。

- `POST /api/wants`、`DELETE /api/wants`：同源登录请求，JSON `{ "shop_id": "afuri-ebisu" }`。重复操作幂等，身份始终来自会话。
- `GET /api/me/wants`：返回当前用户私有的 `{ shops }` 想吃清单。
- 店铺列表、详情和地图的 shop 对象增加 `rating_count`、`want`、`eaten`、`my_rating`。匿名请求的个人状态为空；公开地图不暴露地图主人的想吃清单。
- `average_rating` 和 `rating_count` 按每位用户最近提交的评分计算；`checkin_count` 保留全部到访次数。重复打卡保留感受、照片和日期历史。
- 打卡成功与移除该用户对应想吃条目在同一个 D1 batch 事务内完成。打卡失败保留想吃状态。
- 五语卡片、详情页提供想吃与吃过入口；我的地图可移除想吃或进入原有照片打卡流程。匿名用户跳登录，吃过入口登录后返回评分弹层。

`tests/wants.spec.ts` 覆盖增删幂等、鉴权、用户隔离、重复评分去重、五语登录入口、移动布局，以及想吃到照片打卡的完整流程。

线上复验可显式设置 `ATLAS_TEST_URL=https://ramen.xiaofushi.com`，只运行 `tests/wants.spec.ts`；本地仍是默认目标。设置 `ATLAS_CLEANUP_FILE` 可将本次创建的测试用户名和照片地址记录为 JSONL，验收后应仅清理这些测试账号及其 R2 照片。

### 豆瓣式评分体验

- 页面只显示汇总和评价，点击卡片/详情/想吃列表的「吃过」才进入评分弹层；登录跳转保留入口意图。关闭按钮、Esc 或背景关闭不保存，保存成功关闭并刷新数据。
- 已吃过再次打开会预填最近评分、感受、日期和照片。不上传新照片时保留自己的上次照片。首次评价不默认选星，必须点选 1–5 星。
- `GET /api/shops/:id` 返回 `avg`、`count`、`rating_distribution`（键 `5/4/3/2/1`，含零档）及当前登录用户的 `my_review`（匿名为 `null`）。原 `shop.average_rating`、`shop.rating_count` 字段兼容保留。
- 平均分、人数、分布和分页 `checkins` 评价列表均按每人最近一次计算，先按 `created_at`，再以 `id` 打破同时间的平局。原始打卡历史仍保留供个人地图使用。
- `POST /api/checkins` 支持 `preserve_photo=true`，只从当前会话用户在该店的最近记录取照片；不接受客户端指定外部照片地址。
- 详情显示大数字平均分、星星、评价人数、5→1 星人数/百分比分布和用户评价时间。卡片显示平均分与人数，零评价时显示五语「暂无评分」。
- 本次不需要数据库迁移。`tests/wants.spec.ts` 覆盖分布去重、无常驻表单、取消不保存、改分预填及保留照片、五语弹层和移动布局。

### 网上介绍与 YouTube 视频

`0005_shop_resources.sql` 将长介绍、外链与视频放在独立表中，只由
`GET /api/shops/:id` 返回 `resources`；列表/地图接口不会携带这些长内容。
网上介绍在五种语言下提供官网、米其林按钮，链接只在数据存在时显示。
没有介绍文字或可用链接时，不显示空的介绍区块。
长介绍优先当前语言，缺译文时回退到已有语言并标注 HTML `lang`。

详情页顺序为：店铺介绍、评分汇总与“想吃／吃过”、YouTube 视频、照片与获奖历史、实用信息及用户评价。
视频保存 `video_id`、`title` 和明确的 `language`（`ja` / `zh` / `ko` / `en`）。
只展示当前语言的视频，每店每种语言最多 8 条；简繁中文共用中文视频池。
语言未确认的旧记录不展示，也不使用其他语言补足数量；空状态说明尚未收录对应语言视频。
页面使用官方缩略图，点击后才创建 iframe；同一区块只播放一个视频，切换店铺或语言后销毁播放器。
播放器最小高度为 200px；提供 YouTube 原链接，不下载或托管视频和音频。

`db/youtube-localized.json` 是审核后可发布的数据；`db/youtube-language-review.json` 记录覆盖率和待核验状态。
本轮补录的来源、语言依据与店铺匹配记录保存在 `db/youtube-review-evidence.json`；已确认错店的视频列入 `db/youtube-exclusions.json`，导入时会拒绝这些记录，避免以后重复误收录。
当前版本属于部分覆盖，不能宣称全部 327 店已各有 8 条视频。批量元数据读取遇到 HTTP 429 后立即停止；未满 8 条的页面另提供带店名和当前语言关键词的 YouTube 搜索入口。
`db/youtube.json` / `db/youtube-coverage.json` 保留之前未区分语言的采集快照，不能作为新的语言核验结果。

`scripts/collect-youtube-metadata.py` 可直接回查已有候选，逐店轮流核验第一条，再核验第二条，避免只填满少数热门店。请求串行限速，有每轮预算、逐条缓存和断点续跑；默认只写入忽略目录下的待审核报告。
语言证据优先使用原始自动字幕语言，其次使用发布者明确标注的口语语言。少数经过审核的固定系列记录在 `db/youtube-language-sources.json`，必须同时匹配系列和作者提供的字幕语言才能补充判定；仅有中文标题或翻译字幕不会自动归为中文。不下载字幕正文、视频或音频。发布前仍需核对具体分店，排除泡面、异地分店、复刻食谱和无关视频。

对于缺少语言元数据的原创中文探店内容，`db/youtube-language-editorial.json` 保存逐视频的编辑判定：结合原作者、原创系列、作者文案与章节信息推断，明确区分于 ASR 或听音核验。必须同时匹配视频 ID、频道 ID 与审核时的标题；不会覆盖已有的原始语言信息，也不会将整个频道自动归为中文。转载访谈、日语配中文字幕和无法确定分店的内容不据此收录。

中文补搜同时使用简体、繁体关键词，统一归入 `zh`，简繁体页面共用同一池。搜索语言只用于发现候选，不作为原始语言证明。补录优先考虑该语言尚无视频的店，中文和英文独立统计覆盖；同一视频按店铺与视频 ID 去重，合集仅关联作者明确列出或标记章节的店铺。

```sh
# 仅搜集元数据，不下载视频、音频或字幕；遇到 429 停止，可稍后续跑。
python3 scripts/collect-localized-videos.py
# 按店重试，复用本地缓存：
python3 scripts/collect-localized-videos.py --shop nakiryu --retry
# 回查历史候选，最多发出 150 次新请求；缓存命中不消耗预算：
python3 scripts/collect-youtube-metadata.py --max-requests 150 --delay 2
# 未识别语言可补采字幕轨道元数据；旧提取器语言结果可重新核验：
python3 scripts/collect-youtube-metadata.py --refresh-unknown --refresh-legacy --max-requests 150
# 定向补搜中文和英文；搜索结果仍需语言与分店审核，不自动发布：
python3 scripts/discover-youtube-languages.py --language zh --language en --max-searches 60
# 聚焦某家店（简繁中文合并去重）：
python3 scripts/discover-youtube-languages.py --language zh --shop nakiryu --max-searches 2
# 候选保存在 .wrangler/video-language-cache/candidates.json。
# 必须审核实际语言、店名与分店；排除泡面、复刻、外国分店和无关推荐，
# 再将确认结果更新到 db/youtube-localized.json（采集脚本不自动发布）。
node scripts/import-resources.mjs youtube db/youtube-localized.json --validate
node scripts/import-resources.mjs youtube db/youtube-localized.json --local
node scripts/import-resources.mjs youtube db/youtube-localized.json --remote
# 长介绍数据独立导入：
node scripts/import-resources.mjs intros ../ramen-atlas-seed/intros.json --remote
```

`intros.json` 接受 `long_ja` / `long_zh` / `long_zh_tw` / `long_ko` / `long_en`、
`official_url` 和 `michelin_url`，也支持多语 `long` 对象。视频与介绍分别 UPSERT，互不覆盖，
导入后逐字段回读，保留评分、照片与用户记录。
`tests/resources.spec.ts` 验证语言隔离、最多 8 条、空状态、按点击加载和切换、外链及手机布局。
测试使用本地假播放器，不自动播放外部视频。

### 东京 23 区筛选与单一登录入口

首页三档分类保持原顺序；必比登／全部店铺的分类与汤底／地区／线路筛选分别放在两个边框容器里。
历史一星仅展示四家店，隐藏整个筛选框且不应用其他分类留下的筛选条件；切回其他分类恢复原筛选值。
地图下方提供与地图标记共用 SVG 和样式的图例：白色奖章为 2026 必比登，橙色拉面碗为其他店铺
（包括历史获奖店）。图例明确说明这是 2026 必比登入选情况，不代表历史星级。
底部只保留“拥有属于自己的拉面地图”介绍和“登录，开始记录”按钮，支持地图、打卡与店铺卡片，未承诺尚未实现的个人徽章。
顶栏为“首页”“米其林一星”“必比登（米其林推荐）”“我的拉面地图”，括号说明使用较小字号。

`db/shop-wards.json` 保存各店坐标、原地区、行政区代码及查询来源。
通过[国土地理院逆地理编码](https://github.com/gsi-cyberjapan/gsimaps/issues/29)按现有店铺坐标确定行政区：301 店在 23 区内，26 店在区外。
这次核对的是坐标所属行政区，不代表重新核验了全部店铺地址；历史店按已保存的历史位置标注。
区外店继续出现在“全部店铺”，卡片标为“东京 23 区外”，地区选项仅列 23 区。

```sh
node scripts/import-wards.mjs --validate
node scripts/import-wards.mjs --local
node scripts/import-wards.mjs --remote
```

导入只更新 `area`，执行前核对目标数据库坐标与已审核来源一致，执行后回读校验。
日后调整店铺坐标需要重新查区；种子与历史补录文件也已经同步行政区名称。

### 2026-12-25 首页地图优先改版

首页在顶栏下直接显示地图与三档 SVG 筛选按钮，默认选择「米其林一星（历史）」4 家。
必比登档为 2015–2026 历届去重并集 69 家；全部档补齐 23 家后为 327 家。
按钮数字来自实际 API 数据，加载时显示骨架屏。
地图 pin 与下方列表使用同一个客户端筛选结果，汤底、区域可叠加，清除筛选保留当前档。
地图列表下方只有一个个人拉面地图登录入口，顶栏 Tab 样式保持统一，五语文案齐全。

登录及注册切换语言时同步改写安全的 `next` 目标，保留店铺与 `#checkin` 意图；
邮箱登录、注册和 Google callback 使用当前语言路径。外部或无效目标回退到当前语言的我的地图。

`tests/home.spec.ts` 覆盖五语、320/390/1440px 首屏地图、4/69/327 档位、逐店 pin/列表一致、
组合筛选、慢加载与语言切换。可用 `ATLAS_TEST_URL=https://ramen.xiaofushi.com`
运行线上只读验收；`tests/flows.spec.ts` 另覆盖本地实际注册／登录后的语言与评分弹层跳转。

### 历史米其林数据与年份筛选（2026-12-25）

`db/michelin-history.json` 保存 2015–2026 各版逐家星级／必比登年份、最高荣誉、
原种子缺失标记和来源。`db/michelin-additions.json` 保存 23 家补充店，五语言名称／介绍、
坐标、区域、车站、汤底均完整；主种子 `db/seed-300.json` 因保留文件兼容性而未改名，现为 327 家。
坐标来自逐店食べログ GeoCoordinates，闭店、迁出东京与营业状态未确认的历史位置会明确标示。
原种子已有店的其他字段、用户、打卡、照片与资源不受历史导入影响。

- `tier`: `star` / `bib_gourmand` / `none`，表示历史最高荣誉。
- `michelin_years`: `{ "star": [2022, 2023], "bib_gourmand": [2020, 2021, 2024, 2025, 2026] }`。
  D1 存 JSON 文本；列表、详情、个人地图与想吃 API 统一返回对象。
- `michelin` 继续表示 2026-12-25 官网仍列出的当期状态。五稜郭已迁回函馆，故仍为 `none`，
  但必须计入 2025、2026 年版历史必比登。2026 年版共 16 家，当前东京官网为 15 家。
- 四家历史一星都曾获必比登；两档有交集。年份筛选只匹配该年的必比登资格，不混入一星年份。
- 年份仅在必比登档显示，切档保留年份选择但不会限制一星／全部档；清除筛选恢复全部年份。
  顶栏必比登集合页也支持相同年份筛选。

| 年版       | 2015 | 2016 | 2017 | 2018 | 2019 | 2020 | 2021 | 2022 | 2023 | 2024 | 2025 | 2026 |
| ---------- | ---- | ---- | ---- | ---- | ---- | ---- | ---- | ---- | ---- | ---- | ---- | ---- |
| 必比登家数 | 22   | 27   | 27   | 24   | 21   | 20   | 18   | 18   | 18   | 19   | 17   | 16   |

本地完整数据环境与验收：

```sh
npm run setup:production
npm run check
```

现有生产数据库升级（先应用迁移，再导入、部署）：

```sh
node scripts/import-michelin-history.mjs --validate
npx wrangler d1 migrations apply ramen-atlas --remote
node scripts/import-michelin-history.mjs --remote
npm run build
npx wrangler deploy
ATLAS_TEST_URL=https://ramen.xiaofushi.com npx playwright test tests/home.spec.ts tests/michelin.spec.ts tests/resources.spec.ts
```

导入器先核验四家星级身份、每家年份、种子与缺失名单一致性，确认目标数据库存在基础店铺；
采用 UPSERT／UPDATE 保留外键，逐字段回读验证。新安装的生产数据库须先导入主种子。
`tests/michelin.spec.ts` 验证实际 API 的完整字段，以及五语、320/390/1440px 下全部 12 年的
逐店 pin／列表一致性、档位隔离、年份与汤底组合、重置和状态提示。

名单起点：[麺好い逐年名单](https://ikemen3.blog.jp/archives/1083040678.html)。
交叉参考包括[2015 年名单](https://wpb.shueisha.co.jp/news/lifestyle/20150114-41897/)、
[2016 年名单](https://www.takumen.com/magazines/michelintokyo-2016)、
[2021 年名单](https://www.danshihack.com/2020/12/09/junp/ramen-michelin-2021.html)、
[2024 年名单](https://www.xn--e-3e2b.com/tokyo/michelin2024_tokyo_ramen_b/)、
[2026 年名单](https://www.xn--e-3e2b.com/tokyo/michelin2026_tokyo_ramen/)、
[米其林 2026 新入选店公告](https://guide.michelin.com/jp/ja/article/michelin-guide-ceremony/michelin-guide-tokyo-2026-bib-gourmand)。

### 线路、车站与步行信息（2026-12-26）

首页新增 shadcn 线路下拉框，线路名前显示颜色圆点，可与分类、年份、汤底、23 区组合筛选。
同店支持多个车站，同站支持多条线路；列表显示与所选线路匹配的车站，详情按车站分组展示，
超过三个车站可展开。筛选只匹配实际停靠线路，不把整条直通运营线路视作本站线路。
`GET /api/shops?line=11302` 可按山手线筛选；无效线路返回 400。

数据文件及更新：

- `db/transit/lines.json`：70 条当前店铺周边线路的名称、展示色与参考链接。
  地铁采用线路识别色，JR／私铁采用常用路线图配色；展示 RGB 不作为官方印刷色规范。
- `db/transit/access.json`：327 店、338 个合并站点，其中 258 店关联多个车站。
  站名、站组、所属线路、站点经纬度来自 [TERAREN 铁道 API](https://train.teraren.com/doc)
  公开的东京分页数据（底层为 [駅データ.jp](https://www.ekidata.jp/agreement.php)）。
  同名换乘站合并；不同名的连接车站分别保留。车站标签沿用当地日文，方便现场辨识。
- `python3 scripts/build-transit.py --download` 分页下载到忽略的 `.wrangler/transit-cache/` 后重建；
  后续 `python3 scripts/build-transit.py` 使用缓存重建。数据只打包进 Worker，浏览器只加载线路目录和 API 返回值。
- 默认纳入直线距离 900 米内的站点，无站点时保留最近站。步行分钟数为
  `ceil(直线距离 × 1.35 / 80)`，是基于现有店铺坐标的估算，**没有逐店调用步行路线 API 或实测**。
  UI 明确说明估算与出口差异，提供 Google Maps 步行导航；车站代表点也不代表具体出口。
- `db/transit/pending.json` 保留已发现的坐标问题及证据；目前 Ramen FeeL 的原坐标不可靠，
  仅保留原记录的日向和田／青梅线，不发布步行分钟数或坐标导航。地点／营业状态需进一步复核。
  Worker 会核对快照与数据库店铺坐标，坐标改变后隐藏旧交通数据，直到重新生成快照。

无需 D1 迁移；构建并部署 Worker 即可同步线路与站点。
`tests/transit.spec.ts` 覆盖全量关联、同店多线路筛选、同站换乘合并、地区与汤底交集、
地图／列表同步、圆点颜色、移动端展开、五语文案和待确认时间。

### 首页热门用户（2026-12-26）

店铺列表下方展示累计打卡**不同店铺数**最多的前 5 位用户，同店重复打卡只计一家；
同分按最近提交打卡时间降序，再按用户名排序。只展示有打卡且有有效公开地图用户名的真实用户，
不足 5 位时按实际人数展示，无打卡时显示空状态。榜单每行都链接到当前语言的 `/u/:username`，
沿用公开地图，只展示已到访店铺，不扩展个人手账的公开范围；首页仍只保留一个登录引导区。

`GET /api/users/popular` 无需登录，返回 `{ users: [{ rank, username, image, visited }] }`，不返回邮箱、
用户 ID 或其他账户字段。`worker/leaderboard.ts` 聚合现有 users/checkins 数据，无需数据库迁移；
打卡后通过现有 `atlas:changed` 刷新机制同步更新。头像优先展示用户上传的图片，未上传或图片加载失败时，使用与账户入口一致的 Jonna Kids 默认头像。排行榜目前没有点赞或浏览热度计分。

`tests/popular-users.spec.ts` 覆盖真实 SQL 的去重、排序、前五上限、无效／空地图排除，
五语移动端／桌面端公开地图跳转、长用户名、加载／错误重试／空状态，以及公开 API 与地图数量一致性。

### 浏览器语言默认入口（2026-12-26）

访问 `/` 或不带语言的 `/u/:username` 时，Worker 按 `Accept-Language` 中优先级最高、
权重大于零的首选语言跳转。客户端静态预览使用 `navigator.languages[0]`／`navigator.language`。
识别逻辑共用 `src/language-detection.ts`：英语、日语、韩语按主语言匹配；中文优先看
Hans／Hant 文字系统标记，否则 TW／HK／MO 对应繁体，其余中文对应简体。
首选语言不支持、缺失或无法识别时均回退到日语，不改选第二偏好语言。

已有 `/zh/`、`/en/` 等语言前缀的 URL 保持原语言，因此手动切换、刷新和站内导航不会被浏览器语言覆盖。
自动入口保留查询参数与浏览器片段；重定向使用 `Vary: Accept-Language` 及 `private, no-store`，
避免不同访客共用语言跳转缓存。再次访问不带语言的根地址会重新按浏览器语言判断。
`tests/language-detection.spec.ts` 覆盖中英文／日韩与不支持语言、简繁地区和文字系统优先级、
请求权重、默认回退、静态客户端入口以及手动切换后的导航／刷新。

页头品牌采用单行“图标＋东京拉面地图”，无副标题；五语名称统一在 `src/branding.ts`，
页脚及浏览器标题同步使用该名称。窄屏字号按语言调整，以保持与语言选择器、登录入口对齐。
