# 用户提交店铺与首页缓存

入口：`/:lang/contribute`，首页搜索框下方的“推荐一家拉面店”。支持五种界面语言。

## 提交与核查

- 登录并验证邮箱后，可以提交一句描述，或补充店名、地址、公开 HTTPS 链接和最多 3 张图片。前端处理图片去掉 EXIF，原图每张最多 5 MB；接口接收的处理后图片每张最多 3 MB、总请求最多 10 MB。
- 照片在 R2 的私有 `submissions/` 路径保存，读取接口验证提交所有者；不会直接作为公开店铺照片发布。AI 可从招牌、菜单等图片提取线索。
- D1 保存队列，每 2 分钟由 Worker 的 Scheduled Handler 领取最多 2 条。关闭浏览器不影响任务；10 分钟租约防止重复执行，中断可恢复，临时错误间隔 10 分钟重试，最多 3 次。
- 日本时间每天全站最多 **20 次核查尝试**，重试也占额度；每个账号每天最多 **3 条提交**。额度用完后排到次日。提交有独立幂等键；并发提交、并发任务都由数据库条件更新约束额度。
- 复用现有 Exa 搜索接口与 Gemini Interactions API。每次尝试最多 2 次 Gemini 调用、2 次 Exa 搜索和 1 次地址定位；没有自动切换付费服务或无限重试。
- 自动收录要求至少两个独立域名给出一致的店名和街道地址，且至少一个为已知餐饮目录/指南来源。引用片段必须实际存在于搜索返回文本，不能只相信 AI 的“已确认”。发现分店冲突、闭店、非拉面店、非东京地点、证据或定位不足时不自动发布。
- 坐标根据核实后的地址向 GSI 地址搜索服务独立查询，不接受 AI 自造坐标。店铺详情标注位置为地址估算，并用完整店名和地址打开 Google Maps；这不会创建或修改 Google 商家条目。
- 自动发布前查询原有店名、地址及附近位置，避免重复收录；新店使用唯一身份键和 D1 原子批次写入。重复提交返回现有店铺链接。
- 新店不自动授予米其林奖项，不编造价格、步行时间。缺少价格显示 `—`；优先展示核查来源的配图，图片缺失或加载失败时使用现有拉面插画。
- 用户在提交页查看等待、核查中、已收录、已存在、需补资料或失败状态。需要更多信息时可填写后重新提交。

## 接口

| 接口                                     | 行为                                                                                                         |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `GET /api/submissions`                   | 登录用户自己的最近 30 条提交、当日剩余额度、服务开关                                                         |
| `POST /api/submissions`                  | multipart：`request_id`、`description`、`name`、`address`、`url`、`language`、0–3 个 `photo`；线索至少有一项 |
| `GET /api/submissions/:id/photos/:index` | 仅所有者可读取，不允许共享缓存                                                                               |
| `GET /api/config`                        | `submissions` 表示服务和必要凭据是否就绪                                                                     |

`shop_submissions.result_json` 只保存核对后的事实和来源，不保存模型推理过程、API key 或私密原始响应。

## 部署与运维

应用迁移 `0009_shop_submissions.sql` 后，在 Worker 中配置加密 Secrets：`SUBMISSIONS_EXA_KEY`、`SUBMISSIONS_GEMINI_KEY`。本地 `.env.research` 的密钥可以通过 Wrangler stdin 导入，不能提交到 Git。命令行采集工具原有的零额度设置保持不变，网站核查使用独立的 D1 每日计数。

`wrangler.toml` 配置 `SUBMISSIONS_ENABLED`、`SUBMISSIONS_DAILY_LIMIT=20`、`SUBMISSIONS_USER_LIMIT=3`、`SUBMISSIONS_MODEL=gemini-3.8-flash` 和 Cron。关闭开关会停止新提交和处理，仍可查看历史。Cloudflare 新 Cron 配置传播期间任务可能暂时等待。

队列和额度可从 D1 的 `shop_submissions`、`submission_daily_usage` 查看。失效租约自动恢复；永久失败需要补充资料或修复服务后重新提交，不应清空额度计数绕过上限。

本地启动不会自动触发 Cron，也不会把 `.env.research` 自动注入网站；自动化测试使用隔离的 D1、R2、KV 和模拟供应商。真实供应商冒烟测试需显式运行 `RUN_SUBMISSION_LIVE=1 npx playwright test tests/submission-live.spec.ts`，会消耗少量额度，但不会发布或修改线上店铺。

## 首页 KV 缓存

`SHOP_CACHE` 绑定 `ramen-atlas-shop-cache`，缓存键 `shops:public:v1`，有效期 **7200 秒**。匿名命中时不查询店铺数据库，星级、推荐、全部店铺及地区筛选共用这一份公开列表；过期后由下一次访问更新。

共享缓存不含 `want`、`eaten`、`my_rating` 等个人字段。登录用户用单独的实时查询叠加自己的状态，API 响应仍为 `no-store`，避免浏览器或代理混用身份。新增店铺、想去变更和打卡保存会删除列表缓存；KV 跨区域传播可能短暂延迟，个人状态不依赖这份缓存。KV 出错时回退数据库，不阻断页面。

可观察响应头 `X-Shop-Cache: MISS / HIT / BYPASS` 和 `X-Shop-Cache-TTL: 7200`。店铺详情和个人手账仍读取实时数据。

参考：[Exa Search](https://exa.ai/docs/reference/search)、[Gemini 结构化输出](https://aistudio.google.com/docs/structured-output)、[Gemini 图片输入](https://aistudio.google.com/docs/image-understanding)、[Cloudflare Scheduled Handler](https://developers.cloudflare.com/workers/runtime-apis/handlers/scheduled/)。
