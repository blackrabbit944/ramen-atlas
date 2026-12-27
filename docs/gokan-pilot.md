# 五感店铺页样例

核对日期：2026-12-26。此轮只补全 Japanese Ramen 五感的介绍、精选链接与 Google 地图；交通列表展示规则和 Google Maps 跳转按钮适用于所有详情页。首页多店地图仍是原有 MapLibre。

## 地图和交通

- 地址经 TableCheck 店家公告、米其林和 TRY 交叉核对：東京都豊島区東池袋2-57-2 コスモ東池袋101。
- Google place ID `ChIJ6XK00umNGGAR56saMFWNS7A` 在 TableCheck 的地图链接和 TRY 地图中对应同一店铺。
- Google 地图采用已经存在的标准 Share → Embed 地址，来源为 [TRY 文章](https://tokyoramenoftheyear.com/ja/article/aoki-blog-005) 的地图 iframe。不复制第三方 API Key，不调用收费地图 API。这家店不需要额外 Key。
- 原坐标 `35.7272,139.7198` 与实际地址不符。更新为 NAVITIME 店铺条目所列 `35.733029,139.717903`（[来源](https://www.navitime.co.jp/poi?spot=01125-149383r)），位置也与 TRY 的 Google 地图相符。TableCheck 目录页的坐标与地址冲突，未采用其坐标。
- 根据更正后的坐标运行 `python3 scripts/build-transit.py`。时间仍是以车站代表点和绕行系数推算的预计步行时间，不冒充 Google 实测路线。TRY 文章的“池袋30号出口9分”与按车站代表点推算的时间不应混为一谈。
- 所有车站及其线路完整显示，不展开/收起，也没有逐站路线按钮。
- 扩展其他详情页：逐店核实 Google 分享嵌入 URL 与 place ID，写入对应 guide。不能构造未核实的 pb 参数。
- 若后续希望首页多店地图也统一 Google，需要用户自己的 Google Cloud 项目启用 Maps JavaScript API、配置结算和受网站/API限制的 Key。详情页标准分享嵌入不需要此步骤。

## 来源及内容取舍

- [TableCheck 店家公告](https://www.tablecheck.com/ja/shops/ramen-gokan/reserve)：预约、付款、地址、动态菜单。此次明确说不提供沾面。
- [MICHELIN Guide](https://guide.michelin.com/jp/en/tokyo-region/tokyo/restaurant/japanese-ramen-gokan)：常规酱油、盐味拉面的食材方向。
- [TRY 青木诚测评](https://tokyoramenoftheyear.com/ja/article/aoki-blog-005)：2026-07-11，面条及历史季节限定。不能覆盖店家最新停售公告。
- [食客 note 文章](https://note.com/meoto_ramen/n/n8cbb26031faf)：2026-05-16，个人体验，包含对性价比的保留意见。
- [Tabelog](https://tabelog.com/tokyo/A1305/A130501/13284009/)：照片和多位食客的记录。动态价格、预约方式以官方为准。
- 官方 Instagram、X 入口由店家预约页及 TRY 交叉确认；未声称读取登录限制内的最新动态。
- 介绍使用人工审核后的原创文字，提供五语言。没有宣称本轮由 Gemini 生成，没有修改其他店铺介绍，没有覆盖视频、用户打卡、评分或照片。

## 可重复使用的数据和命令

- `db/guides/japanese-ramen-gokan.json`：五语言介绍、7 条链接和地图元数据。
- `db/guides/japanese-ramen-gokan-shop.json`：只包含这一家店的种子更新。
- `db/guides/japanese-ramen-gokan-evidence.json`：核查事实与来源。
- `docs/prompts/shop-introduction.md`：可交给 Gemini 的通用写作 Prompt。

先抓取正文并核查店铺身份，再准备提示词：

```sh
npm run research:draft -- --shop japanese-ramen-gokan --evidence db/guides/japanese-ramen-gokan-evidence.json
# 也可传 research search/fetch 生成的 run JSON；搜索摘要不足时模型须标记 needs_review。
```

结果写到 `.wrangler/research/drafts/japanese-ramen-gokan.prompt.md`。该命令不调用模型、不消耗模型额度、不写数据库。可将完整文件交给 Gemini；生成结果需核查关键事实后整理为 guides 文件。

```sh
node scripts/import-resources.mjs intros db/guides/japanese-ramen-gokan.json --validate
node scripts/import-resources.mjs guide db/guides/japanese-ramen-gokan.json --validate
npm run db:migrate
node scripts/import-shops.mjs db/guides/japanese-ramen-gokan-shop.json --local
node scripts/import-resources.mjs intros db/guides/japanese-ramen-gokan.json --local
node scripts/import-resources.mjs guide db/guides/japanese-ramen-gokan.json --local
```

线上使用相同导入脚本的 `--remote`，凭据由 `.env.deploy` 以进程环境注入，不能打印或提交。先应用 0007 增量迁移，然后导入这一家，最后发布应用。迁移增加可选 JSON 字段，兼容旧应用；导入只更新各自字段，保留视频与用户数据。

## 页面顺序、页头和来源配图更新

- 页头全站统一深蓝底、白色字。
- 详情页按店名、获奖、介绍、汤底排序；评分在桌面右侧，手机在汤底后；随后是视频、地图、交通和阅读链接。
- 7 条阅读链接均配置了对应网页主图，原文件保存在 `public/images/reading/`；来源与尺寸记录在 `db/guides/japanese-ramen-gokan-images.json`。
- TRY、note、Tabelog 使用页面封面；米其林使用第一张主菜图的原始文件；X 使用公开账号横幅。TableCheck 预约页和 Instagram 公开页只提供小尺寸店铺标识，因此原尺寸展示。未取其他店的图、广告或用户头像代替。
- 本轮通过 Jina 读取了 X 的公开资料及横幅（未登录，不读取受限帖文）。图片仅来自公开可访问页面；页面对应链接保留出处。
- 部署时先发布含图片的静态资源，再导入更新后的 guide JSON，避免新图片路径尚未存在。
