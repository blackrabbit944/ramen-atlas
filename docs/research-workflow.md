# 全量资料采集与中文编辑

按用户确认的流程：先采集所有 327 家店的资料、保存原始证据，再撰写中文，最后翻译。搜索摘要、网页正文与编辑结论分开保存；采集成功不代表事实已经核实。

## 资料库

项目持久资料库为 `db/research.sqlite`（SQLite，权限 0600，不提交 Git）。它独立于线上店铺数据库，采集不会改变现有页面。原始 API 响应及页面归档位于 `.wrangler/research/`；正文也写入 SQLite，后续编辑无需重新请求网页。

- `research_shops`：327 家店、处理优先级、中文作者及翻译模型。
- `sources`、`shop_sources`：来源 URL、标题、店铺关联、搜索排序及人工核查状态。
- `captures`：搜索摘要或完整正文、抓取时间、发布日期、来源服务、原始文件、图片及链接元数据。不同来源和不同时间的内容保留，不自动消除冲突。
- `fetch_jobs`、`batches`：待抓、完成、失败、批次及消耗记录，可恢复采集。
- `drafts`：后续中文与翻译稿，引用具体证据记录；尚未开始的稿件不标记完成。

首轮每家店使用两个日文搜索查询；候选链接全部入库，再从中优先抓取约四个官方、预约、指南或食评页面的正文。社交登录页、视频、商品和列表页面不作为首选正文。采集结果需要继续核对是否为正确分店、是否已搬迁、是否为历史菜单。

图片同时保留页面来源和抓到的图片地址。主图下载与选图记录用于后续“值得阅读”；图标、广告、其他店铺照片不能自动当作该文章主图。没有可用图片时保留文字链接。

## 执行与恢复

```sh
node scripts/research/ingest-archives.mjs
RESEARCH_TAVILY_REQUEST_LIMIT=900 node scripts/research/collect-queue.mjs --priority 3 --limit 258 --execute
node scripts/research/batch-fetch.mjs --max-pages 1400 --batch-size 60 --execute --watch
node scripts/research/report.mjs
node scripts/research/prepare-draft.mjs --shop ginza-hachigou
```

不带 `--execute` 只预览。请求上限必须结合账户余额设置。搜索使用原有 `usage.json` 计数；批量抓取逐批核对账户余额并在 SQLite 中预留页数。批次提交结果不明时停止，不自动重复提交。网页失败单独记录，不伪装成成功。

普通公开 HTML 可用 `scripts/research/fetch-direct.py` 直接归档、提取正文；`scripts/research/collect-images.py` 下载网页声明的封面候选图。两者仅写内部资料库和归档，不上传到线上页面。Python 依赖见 `scripts/research/requirements.txt`，安装在项目的研究用虚拟环境。

`report.mjs` 更新 `docs/research-progress.md` 和逐店覆盖清单 `db/research-coverage.json`。`prepare-draft.mjs --shop ID` 默认从数据库读取正文及证据 ID，只准备中文写作提示词，不发送模型请求。

SQLite 使用 WAL；备份时用 SQLite backup API，不能只复制主文件而忽略尚未检查点写入的数据。原始网页仅供内部核对，不将全文发布到网站。

## 中文与翻译

1. 历史一星 4 家、米其林推荐历史 65 家，由 ChatGPT 核对证据并撰写中文。
2. 其他 258 家在上述两组后处理；依然以入库证据为基础。
3. 中文定稿后，使用已确认可访问的 `gemini-3.8-flash` 翻译为日文、繁体中文、韩文、英文。不使用 grounding，不让翻译添加新事实。
4. 检查店名、菜名、数字、年份、否定句和限定条件，并核对链接数量及 URL。
5. 发布只使用复核后的介绍和精选链接，保留来源与核对日期。

写作提示词：`docs/prompts/shop-introduction.md`。翻译提示词：`docs/prompts/shop-translation.md`。

`node scripts/research/prepare-translation.mjs 中文定稿.json` 接受 `status: reviewed` 的中文稿，生成固定使用 `gemini-3.8-flash` 的请求文件；它本身不调用 API。只向翻译模型提供中文内容和来源 ID，不发送整批原始网页，也不让模型改写来源 URL。

## 全量编辑、发布与闭店记录

`scripts/research/enrich-all.mjs` 从资料库生成证据包，提供 `facts`、`draft`、`audit`、`revise`、`translate` 模式。`important` 为历史一星和推荐店，`other` 为其他店，也可指定店铺 ID。重要店的中文稿由 ChatGPT 编写；脚本禁止为这组店自动生成中文介绍。其他店使用 Gemini，所有稿件经独立的证据比对后才进入翻译。

中间文件保存在 `.wrangler/research/editorial/`。新增来源先以 `import-editorial-supplements.mjs` 归档进数据库。修改中文或链接后必须清除旧审核及翻译，重新完成相应步骤；不能把旧翻译配给新中文。简体中文正文通过 OpenCC 统一，同时保留日文菜名。

`assemble-editorial.mjs important|other` 检查地址、审核结果和五语内容，生成 `db/guides/enriched-*.json`、溯源清单和未完成清单。配图须检查是否属于该文章；`db/research-image-decisions.json` 保存不合适图片的排除记录。展示原始彩色图片，没有可靠配图时保留文字链接。

`publish-editorial.mjs important|other` 先部署静态资源，再更新本地和线上 D1 的介绍、阅读指南及历史状态。它逐店读取生产 API，比对五语短介绍、长介绍、完整指南和状态，同时确认原有视频未被改动；全部通过后才标记为 `published`。原始全文和 API 密钥不会发布到前端。发布前备份位于 `.wrangler/research/backups/`。

已闭店不是排除条件。确认闭店后显示“已闭店”，继续保留菜单风格、历史介绍、获奖记录和相关链接，并以历史时态撰写。迁址与闭店分开标记；暂时停业、资料不足不能推断为永久闭店。证据不足以确认店铺身份时，发布明确的待核实说明，不用同名异店填充；此类条目记为 `blocked_identity`，不计入完成介绍的数量。`publish-identity-pending.mjs` 处理这类说明并核对线上结果。
