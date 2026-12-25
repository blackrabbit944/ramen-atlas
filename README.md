# Ramen Atlas · 東京ラーメン地図

免费、无社交的东京拉面地图。浏览精选店铺，登录后记录评分、感受与照片，点亮自己的地图，并分享只读链接。

![Ramen Atlas 预览](public/og-card.png)

## 功能

- `/ja/`、`/zh/`、`/zh-tw/`、`/ko/`、`/en/` 五语界面；日文店名始终保留，配有五语名称与简介字段。
- 首页 MapLibre 地图、汤底/区域/奖项筛选、热门/米其林星级/必比登专区。无打卡时显示未评分，不生成虚假热度。
- 店铺详情、按每人最近一次计算的评分汇总与分布、分页用户评价；点击「吃过」打开评分/日期/感受/照片弹层。
- Better Auth 邮箱密码注册、登录、退出；D1 持久化用户、凭据、会话和登录限流记录。
- 我的地图：已到访点亮、未到访灰显，按**不同店铺数**统计 `X / 300`；重复到访只增加打卡次数。
- `/:lang/u/:username` 及 `/u/:username` 匿名只读分享页。Worker 在 HTML 中注入五语 OG 标题、描述、规范链接和 PNG 预览图，爬虫不需要执行 React。
- 深色暖调、移动端布局、SVG 图标、键盘焦点、表单标签、错误/空状态、瓦片加载失败提示与可独立使用的店铺列表。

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

推荐 Node.js 24（`.nvmrc`），至少 22.12。无需 Cloudflare 登录或远程资源。

```sh
npm ci
npm run setup
npm run dev
```

打开 **http://127.0.0.1:8787/zh/**。统一使用 `127.0.0.1`，不要混用 `localhost`；认证 Origin 必须与 `BETTER_AUTH_URL` 一致。

`npm run setup` 会：

1. 如果没有 `.dev.vars`，生成随机的本地 `BETTER_AUTH_SECRET`，文件权限为 `0600`，不覆盖已有 secret。
2. 运行本地 D1 migrations。
3. 将 20 家样例 UPSERT 到本地 D1。

`npm run dev` 先构建 React，再启动真实 `wrangler dev --ip 127.0.0.1 --port 8787`。D1/R2 数据保存在 `.wrangler/state/`，重启仍保留。Worker 文件自动重载；修改前端后另开终端运行 `npm run build` 即可更新 `dist/`。

`.dev.vars`、`.wrangler`、测试产物和 `dist` 均不会提交。环境参考 `.dev.vars.example`。本项目已使用真实 Wrangler、本地 D1 和本地 R2 验证，不依赖替代 mock 后端。

### 手动验收

1. 注册邮箱与用户名（3–30 位英文字母/数字/下划线），密码 8–128 字符。
2. 退出后用邮箱和密码登录。
3. 打开任意店铺，点击「吃过」打开弹层，选择 1–5 星、到访日期、填写感受，可选上传 JPEG/PNG/WebP（最大 5 MB）。
4. 保存后查看店铺打卡列表与平均分；进入“我的地图”，确认店铺被点亮、统计为 `1 / 300`。
5. 点击“分享地图”，在无痕窗口打开链接。只能浏览，不需要账号。
6. 再次打卡同一家，店铺统计仍为 `1 / 300`。

### 自动验收

```sh
npx playwright install chromium
npm run check
```

三组测试覆盖完整注册/退出/登录/照片上传/R2 读取/我的地图/匿名分享/OG、重复到访去重、API 鉴权和跨用户隔离、Origin 校验、评分/日期/文本/图片边界、店铺筛选、404、五语页面、390px 手机无横向溢出和空星级状态。测试会在**本地** D1 留下随机测试账号与打卡，可重复运行。

测试仅替换外部瓦片和字体请求以保证 CI 稳定；应用 API、Better Auth、D1 和 R2 均是真实本地实现。实际 OSM 瓦片另做浏览器目视验证。CI 使用同样流程，不包含部署步骤。

```sh
npm run format:check
node scripts/import-shops.mjs db/seed.json --validate
```

## API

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

打卡字段：`shop_id`、`rating`（整数 1–5）、`comment`（最多 1000 字符，可空）、`visited_at`（有效 `YYYY-MM-DD`，不晚于东京当天）、`photo`（可选文件）。也支持无照片的 JSON 请求；不接受外部 `photo_url`，照片 URL 只能由服务器生成。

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
- `area` 当前使用英文行政区键；新增区域后在 `src/i18n.ts` 的 `areaRows` 补五语标签。车站字段为专名，可日文加罗马字。
- 正式数据导入与核验完成后，将 `wrangler.toml` 的 `DATASET_STAGE` 改为 `production`，界面就不再显示“20 家样例/准备 300 家”的提示。

### 样例来源与准确度

20 家均为真实东京店铺，简介为自行编写的简短介绍，未收集或复制用户评论及店铺照片；卡片上的拉面是原创 SVG 示意图，不代表实际出品。来源记录在 `db/seed-sources.json`。

必比登样例参考 [MICHELIN 东京拉面列表](https://guide.michelin.com/en/jp/tokyo-region/restaurants/ramen)（检查日期 2026-12-25）。该列表当前没有拉面星级店，样例因此不人为填充星级专区，但代码、筛选与标记支持 `star`。其他店铺参考 [一兰](https://ichiran.com/shop/tokyo/shibuya/)、[AFURI](https://afuri.com/findus/)、[风云儿](https://www.fu-unji.com/)、[面屋武藏](https://menya634.co.jp/storelist/) 和 [东京站六厘舍](https://www.tokyoeki-1bangai.co.jp/shop/detail/index_cd-000044.html)。

**样例坐标是近似位置、价格为参考档位，不是已逐店核实的正式导航数据。** 正式导入前，队长需按门店地址核准经纬度、价格、营业状态、预约方式和当期奖项。300 家正式内容不在本次实现范围内。

## Cloudflare 交接：本次没有部署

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
https://你的域名/api/auth/callback/google
```

本地回调为 `http://127.0.0.1:8787/api/auth/callback/google`。OAuth 需要队长提供实际客户端凭据并完成 Google Console 设置后才能线上验收；没有凭据时按钮隐藏，不影响邮箱登录。

## 数据与运行边界

- 邮箱、密码凭据与会话不公开。店铺页展示打卡人的用户名、评分、感受和照片；分享地图展示用户名及到访店铺。界面保存前会明确说明公开范围。
- 浏览器上传先重编码到 WebP 并缩至最长边 2048，去掉 EXIF/GPS；API 检查 5 MB 上限、文件签名及 MIME，限制整个请求到 6 MB，拒绝 SVG/HTML 与外部图片 URL。直接调用 API 的上传者应自行移除元数据。
- 自有写接口要求同源 Origin 和有效会话；用户身份从会话提取。认证使用 D1 限流；打卡还有每用户每分钟 5 条的基础限制（非强原子并发配额），正式高流量可再接 Cloudflare 限流规则。
- OSM 归属信息保持可见，浏览器发送来源、按 HTTP 缓存头使用瓦片，无离线下载/批量预取功能。社区瓦片没有 SLA；上线和流量增长时请按 [OSM 瓦片政策](https://operations.osmfoundation.org/policies/tiles/) 选择合适的供应方式。瓦片 URL 在 `src/Map.tsx`。
- 目前字体从 Google Fonts 加载，失败使用系统字体；地图从 OSM 加载。Cookie 为 Better Auth 同源登录会话。
- 本期不含邮件验证/找回密码的发信服务、后台编辑、打卡删除与审核、账号删除面板或社交功能。前两类发信能力需要后续邮件服务配置；账号与内容管理可作为下一期产品能力。规格中的注册/登录/打卡/地图/分享已完整实现。

依赖接入参考：[Better Auth Drizzle](https://better-auth.com/docs/adapters/drizzle)、[用户名插件](https://better-auth.com/docs/plugins/username)、[Cloudflare 静态资源绑定](https://developers.cloudflare.com/workers/static-assets/binding/)。

### Award history and top navigation

The header links to `/:lang/michelin` and `/:lang/bib` in all five languages. All four navigation links share the same rounded tab style, with a gold active state and consistent hover/focus states. On narrow screens, the navigation stays on one horizontally scrollable row; the current tab is brought into view automatically. The Michelin collection includes exactly the four former one-star shops; the Bib collection includes all historical Bib recipients. Membership comes from structured `tier` and `michelin_years` fields, with separate star and Bib edition years. The existing `michelin` field represents the current reviewed edition and controls the **2026 current Bib Gourmand** badge.

`db/awards.json` contains 164 multilingual award records (163 non-empty histories and one cleared legacy record). The structured historical collections contain 4 former one-star shops and 69 Bib Gourmand recipients. The four former one-star shops also have Bib years; the current reviewed Tokyo listing has 15 Bib recipients.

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
网上介绍在五种语言下提供官网、米其林、小红书搜索、Tabelog 搜索按钮。
官网和米其林链接只在数据存在时显示；搜索参数使用日文店名编码。
长介绍优先当前语言，缺译文时回退到已有语言并标注 HTML `lang`。

视频仅保存 `video_id` 和 `title`。页面使用 `i.ytimg.com` 官方缩略图，点击后
才创建 YouTube iframe；同一区块同时只播放一个视频，切换店铺时销毁播放器。
提供直接打开 YouTube 的链接，方便处理作者关闭嵌入或地区限制。无结果不显示区块。
播放器参数遵循 [YouTube 官方文档](https://developers.google.com/youtube/player_parameters)，
保留来源标头，最小播放器高度为 200px，不下载或托管视频内容。

```sh
# macOS: 没有 yt-dlp 时先 brew install yt-dlp
python3 scripts/collect-youtube.py
# 可另开终端检查官方 oEmbed 元数据、恢复完整标题（断点保存，逐条限速）：
python3 scripts/check-youtube-metadata.py
# 默认输出 ~/ai-team-work/ramen-atlas-seed/youtube.json
# 每店原子写入；已有记录跳过，错误下次重试；--retry-empty 重搜空结果。
# 默认串行，每次间隔 2 秒，每 25 家额外暂停 10 秒；优先当期米其林、获奖店。
# 两个进程完成后，应用审核后的排除/补充项和完整标题：
node scripts/review-youtube.mjs ../ramen-atlas-seed/youtube.json
node scripts/import-resources.mjs youtube ../ramen-atlas-seed/youtube.json --validate
npx wrangler d1 migrations apply ramen-atlas --remote
node scripts/import-resources.mjs youtube ../ramen-atlas-seed/youtube.json --remote
# 油条 intros.json 就绪后：
node scripts/import-resources.mjs intros ../ramen-atlas-seed/intros.json --remote
npm run build
npx wrangler deploy
```

`intros.json` 格式为 `{ "shop-id": { "long_ja": "…", "long_zh": "…",
"long_zh_tw": "…", "long_ko": "…", "long_en": "…", "official_url": "https://…",
"michelin_url": "https://guide.michelin.com/…" } }`。
也接受 `long: { ja, zh, "zh-tw", ko, en }`，或纯中文 `long` 字符串。
导入器校验生产 ID、URL 协议与视频 ID，先检查目标数据库 ID，导入后逐字段回读；
两类数据分别 UPSERT，互不覆盖，保留已有评分和照片。`--local` 用于本地，
`--validate` 只检查文件。`db/youtube-exclusions.json` 记录标题审核中排除的明显
不相关、其他分店、玩具与泡面/在家复刻视频，后续续跑继续尊重排除结果。

`tests/resources.spec.ts` 验证五语长介绍和外链、空结果、播放器按点击加载与切换、
手机布局和详情 API。播放器交互测试替换外部 iframe，避免自动播放真实外部视频。
线上只读验收：`ATLAS_TEST_URL=https://ramen.xiaofushi.com npx playwright test tests/resources.spec.ts`。

2026-12-25 部署数据快照：304 家全部搜索，303 家保留 1–3 条相关视频
（99.67%，共 811 条，810 个不同 video ID）；当期米其林 15/15、历史星级 4/4、
有奖项记录的店铺 139/139 均有视频。所有保留视频已通过官方 oEmbed 元数据检查。
`db/youtube.json` 为最终快照，`db/youtube-coverage.json` 记录覆盖率与审核范围。
东中野「横浜家系ラーメン 龍」未确认到匹配视频，留空并隐藏视频区块。
采集时 `ramen-atlas-seed/intros.json` 尚未就绪，长介绍与官网/米其林链接未导入；
两种店名搜索链接已向全部店铺开放，后续可直接运行 intros 导入器补齐。


### 2026-12-25 首页地图优先改版

首页在顶栏下直接显示地图与三档 SVG 筛选按钮，默认选择「米其林一星（历史）」4 家。
必比登档为 2015–2026 历届去重并集 69 家；全部档补齐 23 家后为 327 家。
按钮数字来自实际 API 数据，加载时显示骨架屏。
地图 pin 与下方列表使用同一个客户端筛选结果，汤底、区域可叠加，清除筛选保留当前档。
介绍与注册入口压缩到地图列表下方，顶栏 Tab 样式保持统一，五语文案齐全。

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

| 年版 | 2015 | 2016 | 2017 | 2018 | 2019 | 2020 | 2021 | 2022 | 2023 | 2024 | 2025 | 2026 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 必比登家数 | 22 | 27 | 27 | 24 | 21 | 20 | 18 | 18 | 18 | 19 | 17 | 16 |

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

本轮另清除 9 家旧文案中未获逐年名单支持的米其林／必比登表述，其他奖项保留；
名单见 `legacy_michelin_claims_removed`。全部为空的五语言奖项记录表示显式撤回旧记录。

本轮验收：隔离版本本地 17 项回归通过；旧奖项文案清理后另行验证持久化数据；
生产环境 8 项只读验收全部通过（五语、三种宽度、12 年份）。真实 OSM 地图另行检查
手机／桌面默认 4 个 pin、2016 年 27 个 pin 与列表一致。生产资源表仍为 304 条。
部署账户为 dreamcog，Worker 版本 `a45ac317-ca17-4587-a65f-00ffe20a4fa5`。
共享仓库在收尾时出现并行组件库改造，本轮使用隔离分支 `baozi/michelin-history-20261225`
打包上线，未纳入该改造的依赖、主题或组件文件。
