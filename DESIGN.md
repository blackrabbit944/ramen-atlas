# Ramen Atlas · 网页视觉规范

用户于 2026-12-26 确认方向，替代此前的深色暖调方案。

## 视觉原则

- 标准、正式、清楚的无衬线字体；不采用手写标题、毛笔字或粗糙字体。
- 干净白底（#ffffff）、黑色正文（#232321）、深蓝点缀（#1238a0）。
- 手绘感只在原创黑白插图中体现：清晰轮廓、少量纯黑色块、充分留白。
- 所有按钮、输入框、卡片、弹窗、地图控件、标签及头像使用直角。
- 分组依靠留白、文字层级和细直线，避免做旧纸纹、毛糙边框、渐变和厚重阴影。
- 页头使用深蓝底（#1238a0）和白色文字、图标；导航选中态用白色下划线，语言与登录按钮保持白色描边。
- 深蓝也用于主按钮、选中状态、链接和少量标记；地图底图保持原有色彩。
- 店铺照片、用户照片与视频封面保持原有色彩，不加黑白滤镜；交通线路识别色继续保留。

## 应用范围

首页、历史星级与必比登集合、店铺详情、登录注册、评分弹窗、想吃清单、个人手账、公开地图及页脚。
现有筛选、评价、上传、分享和五语言逻辑保持一致。

桌面最大页面宽度 1280px。移动端四个导航入口同屏可见；地图仍在首屏内。
全站字号及间距按手机和桌面分别调整；正文不使用插图化文字。

## 实现

- `src/theme.css`：shadcn/Radix 的语义颜色与零圆角 token。
- `src/styles.css`、`src/chrome.css`、`src/components/*.css`：原有布局已迁移到新颜色和直角。
- `src/ink.css`：正式字体、页面层级、白底排版及响应式细节。
- `src/Map.tsx`：真实地图瓦片保留原色；坐标与地理数据不变。
- `public/illustrations/ramen-diner.png`：清晰黑白人物插图，用于首页和登录。
- `public/illustrations/ramen-ink.png`：清晰黑白拉面线稿，替代原来的彩色 SVG 占位图。

## 插图来源

两张插图均使用内置 ImageGen 生成，透明背景；仅参考用户新提供的清晰黑白人物图的视觉语言。
没有使用此前三张粗糙 UI 概念图。插图源文件保留在 Codex generated_images，工作文件位于上述 public 目录。

最终 prompt 方向：

- 人物：original black-and-white editorial illustration of an adult diner in a solid-black shirt, seated at a ramen counter and lifting noodles with chopsticks; clean uniform contours, white negative space, relaxed human proportions; transparent background; no hatching, texture, shading, words or UI.
- 拉面：single black-and-white editorial ramen bowl, three simple noodle curls, egg with a flat black yolk, black nori, scallion rings and diagonal chopsticks; sparse clean contours and flat black accents; transparent background; no hatching, shading, paper texture, words or UI.

## 验证

构建和现有 Playwright 回归测试覆盖导航、五语言、筛选、打卡、照片回退与手账。
`tests/ink-theme.spec.ts` 检查桌面/手机主要页面的白底、正式字体、零圆角、图片加载及弹出菜单。

## 店铺页顺序

店名 → 获奖历史 → 店铺与拉面（含原有照片）→ 汤底/价格。桌面右侧放评分、操作和评价；手机上评分区放在汤底之后。下方依次是相关视频 → 地图与位置 → 车站与交通 → 值得阅读；桌面上这些区块与介绍共用同一左栏，宽度不变。

值得阅读为一行一条的列表，文字在左、图片在右，无图时文字占满整行；保持彩色和图片完整比例，优先可取得的高分辨率原图。仅有小尺寸店铺标识的页面按原尺寸展示，不放大冒充大图。缺失或加载失败时保留可点击的文字卡片。
