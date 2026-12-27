# 公开资料搜索与抓取

这套本地采集工具为东京拉面地图补充店铺官网、营业信息、历史奖项和视频线索。
输入店铺 ID、搜索词或公开网址，输出带来源和时间的待核验资料。运行环境是 Node.js，
复用项目现有依赖，不把 API key 或采集功能放进浏览器、Worker 或公开网站。

## 来源分工与接口

| 来源      | 已准备的方法            | 项目用途                                                              | 官方接口文档                                                                                                                                                   |
| --------- | ----------------------- | --------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Exa       | Search、Contents        | 默认搜索；返回相关摘录；已知网址可取正文                              | [Search](https://exa.ai/docs/reference/search)、[Contents](https://exa.ai/docs/reference/get-contents)                                                         |
| Tavily    | Search、Extract         | 快速交叉检索、正文补充；固定 basic，不自动升级                        | [Search](https://docs.tavily.com/documentation/api-reference/endpoint/search)、[Extract](https://docs.tavily.com/documentation/api-reference/endpoint/extract) |
| Firecrawl | Search、Scrape          | 默认按网址取 Markdown；搜索固定 instant/web，不请求搜索后自动全文抓取 | [Scrape](https://docs.firecrawl.dev/api-reference/endpoint/scrape)、[Search](https://docs.firecrawl.dev/api-reference/endpoint/search)                         |
| Jina      | Reader、Search          | 手动选择的补充源；不自动轮转消耗一次性余额                            | [Reader](https://jina.ai/reader/)、[JSON 与预算参数](https://github.com/jina-ai/reader)                                                                        |
| Gemini    | Google Search Grounding | 带引用的实时核查；使用 Interactions REST API，模型由配置指定          | [Grounding](https://ai.google.dev/gemini-api/docs/google-search)                                                                                               |

接口依据上述官方文档准备。原附件 `free-search-sources.md` 是账户实测清单，
其中赠送额度、重置日、收费方式和效果评测不是本项目的实测结果，也不是供应商的长期保证。
工具没有注册账号、绑卡或充值逻辑。

## 初始化与凭据

```sh
npm run research -- init
npm run research -- status
```

`init` 从 `.env.research.example` 创建权限 `0600` 的 `.env.research`，已有文件不覆盖。
填入需要使用的来源 API key；与 Cloudflare 发布 Token 分开保存。
`.env.research` 和 `.wrangler/research/` 已被 Git 忽略，模板只有变量名，没有密钥。
系统环境变量优先于本地文件。`status` 只报告是否配置，不显示 key，也不请求远端。

所有来源的本地请求上限初始为 0，Gemini 默认关闭。确认供应商后台的可用免费余额、
充值设置与实际计费后，再给需要的来源设置小额调用次数，例如：

```dotenv
RESEARCH_EXA_REQUEST_LIMIT=10
RESEARCH_TAVILY_REQUEST_LIMIT=10
RESEARCH_FIRECRAWL_REQUEST_LIMIT=10
```

这些是**本项目累计 API 请求次数上限**，不是 credits、tokens、美元或账户月度余额。
计数不会自动按月重置；增加上限前需要重新核对后台。另一项目、另一台机器或其他程序的
调用不在此计数内，不能依靠此脚本保证供应商不扣费。

Gemini 还需设置 `GEMINI_MODEL`、正数 `RESEARCH_GEMINI_REQUEST_LIMIT` 和
`RESEARCH_ENABLE_GEMINI=true`。一次生成可能触发多次搜索，也会有模型调用成本；
不能把一次请求直接等同于一次免费 grounding。官方文档也说明返回的搜索步骤不一定
涵盖全部计费查询；因此不根据响应中的搜索列表推算免费余额。

## 项目里的使用方式

默认只显示计划，不调用 API；检查参数与配置后加 `--execute` 执行。

```sh
# 查鳴龍的官方营业信息；店名和分店地区来自现有种子数据
npm run research -- search --shop nakiryu --purpose hours --lang ja

# 两个来源交叉搜索；执行时明确给本轮最多两次请求
npm run research -- search --shop nakiryu --purpose awards --provider exa --provider tavily
npm run research -- search --shop nakiryu --purpose awards --provider exa --provider tavily --max-requests 2 --execute

# 自定义搜索词：可把 site: 限定写在搜索词中
npm run research -- search --provider tavily --query 'site:guide.michelin.com 鳴龍 ビブグルマン'

# 已知公开网址，优先 Firecrawl；把示例 URL 换成待核查网页
npm run research -- fetch --url https://example.com --provider firecrawl
npm run research -- fetch --url https://example.com --provider firecrawl --execute

# 有明确需要时再使用 Jina；不会因为另一个来源失败而自动调用
npm run research -- fetch --url https://example.com --provider jina

# Gemini：先预览；执行另需配置模型、key、额度并显式启用
npm run research -- search --provider gemini --shop nakiryu --purpose hours
```

支持 `--purpose overview|hours|awards|videos` 和 `--lang ja|zh|zh-tw|ko|en`。
`--shop` 可与自定义 `--query` 一起使用以保留资料的店铺关联。
多次 `--provider` 选择多个来源；多次 `--url` 抓取少量页面。
每轮默认最多一次新请求，`--max-requests` 可设 1–20；计划超限时在请求前报错。
来源以串行方式调用，间隔约 1.2 秒，方便控制次数。

## 输出、缓存和中断

- `.wrangler/research/cache/*.json`：按完整请求参数缓存 24 小时，命中时不发新请求；
  时效信息可加 `--refresh`，会正常消耗请求预算。
- `.wrangler/research/runs/*.json`：每次成功运行的合并结果。相同 URL 去掉追踪参数和片段后去重，
  保留各来源的文本、原始网址、发布时间和抓取时间，不自动选择互相矛盾的结论。
- `.wrangler/research/usage.json`：发送前持久化计数，超时、异常和无正文响应也不退还本地次数，
  因为远端可能已经计费。响应明确提供的用量保存在 `reported_usage`，不同供应商单位不混加。
- 请求超时 45 秒，单次响应上限 2 MB，单个来源正文最多保留 12,000 字符，截断有标记。
  Jina Reader 额外设置 12,000 token 请求预算；此参数不能约束 Jina Search 的计费。
- HTTP 401/402/403/429/432/433 会停止本轮并锁住对应来源。先解决认证、余额或限流问题，
  再手动移除该来源的 `blocked` 字段；保留 `attempts`，避免丢失累计次数。
  其他错误也立即停止，不自动重试或切换来源。先前成功的页面仍在缓存中。
- 并发运行由 `.lock` 阻止。进程被强制结束后，仅在确认没有采集进程运行时移除残留锁目录。
  不要删除 usage 文件来绕过预算；若它损坏，先恢复记录。

Gemini 输出保留最终答案、引用位置与来源链接以及搜索展示信息；模型推理内容不进入报告。
没有引用的答案会报错，不能作为已核实资料。返回的 HTML 展示片段仅作为数据保存，不执行。
网址检查拒绝本机地址、常见内网地址和带凭据的网址；只把公开材料交给这些服务。
这不是对任意 DNS、重定向或受限站点的完整访问审计，不用于抓取登录页、付费内容或私密资料。

## 与现有数据流程衔接

全部结果标为 `unreviewed`，不会直接写入 D1 或线上店铺资料。

1. 用官网和原始公告核对具体分店、地址、营业状态、发布时间与适用年份。
2. 营业状态有冲突时保留证据，先核对较新的官方来源；抓取时间不等于信息发布时间。
3. 整理介绍或视频候选后，沿用 `scripts/import-resources.mjs` 的 `--validate`、本地导入与回读流程。
4. 视频搜索语言只是线索，继续用 `scripts/collect-youtube-metadata.py` 检查原语言，
   再核对分店和内容；不因标题是中文就判定视频为中文，也不自动下载音视频。
5. 米其林资料继续区分“年版历史记录”和“当前营业／当前星级”，沿用历史导入器的校验。

## 验证范围

`npm run test:research` 使用固定响应和模拟网络验证五个适配器、错误处理、URL 去重、
缓存、预算、停止条件、凭据不外泄及默认预览模式，不消耗供应商额度。
真实连通性和实际扣费只有配置各自 API key 后才能通过小额实测确认；没有把离线测试
表述为五个账户均已开通或已验证免费。

## 从证据生成写作 Prompt

五感已作为第一个完整样例，参见 [核查与发布记录](gokan-pilot.md) 和 [通用写作 Prompt](prompts/shop-introduction.md)。

```sh
npm run research:draft -- --shop japanese-ramen-gokan --evidence db/guides/japanese-ramen-gokan-evidence.json
```

`--evidence` 也可接本工具保存的搜索/抓取 run JSON。命令只准备本地 Prompt，不请求 Gemini、不自动发布。先补充官方正文，再将 Prompt 交给 Gemini，审核事实及来源后导入；不能仅凭搜索摘要批量发布。
