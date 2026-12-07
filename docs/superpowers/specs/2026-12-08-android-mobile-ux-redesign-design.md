# Android 移动端（含小米 18 Fold 阔折叠）UI 与交互彻底重构设计（方案 A · 全程零底栏）

- **日期**：2026-12-08
- **适用范围**：`apps/flutter_client` Android 客户端（涵盖小米 18 Fold 折叠外屏 `5.38" 1712×1168 ≈ 424×622dp`、展开阔屏内屏 `7.58" 2364×1672 ≈ 840×590dp / 590×840dp` 以及普通直板 Android 手机）
- **关联共识**：[产品共识](../../product.md)、[Native 设计系统](../../../DESIGN.md)、[Agent 前端交互](../../agent-frontend.md)

---

## 1. 背景与意图（Why）

当前 Android Flutter 客户端本质上是「桌面三栏工作台强行套壳」，并且只用一道粗暴的 `680px` 断点二元切分，导致在用户的核心设备 **小米 18 Fold（阔折叠）** 上无论合上还是展开都非常低效：

1. **外屏（5.38"，1712×1168，$\approx 424 \times 622\text{dp}$，短而宽）纵向空间被严重浪费**：
   - 相比传统细长直板机（390×844dp），阔折叠外屏**纵向高度少了 220+ dp**。
   - 现有版本底部常驻 86dp 悬浮导航栏，在 Agent 页与输入框上下叠罗汉直接吞掉近半屏，且首页进对话时底栏消失会导致输入框跳动；收集箱顶部叠 4 行 chrome（约 200dp）且双搜索框重复；打开文章阅读也不隐藏底栏。
2. **内屏（7.58"，2364×1672，$\sqrt{2}:1$ 阔屏，横展开 $\approx 840 \times 590\text{dp}$、竖展开 $\approx 590 \times 840\text{dp}$）直接退化成桌面鼠标 UI**：
   - 展开横屏宽度跨过 `680dp` 后，直接落入 macOS 桌面布局：固定 248dp 左树 + `32px` 极矮行高 + 依赖鼠标 hover 才显示的行内按钮，且高度依然只有 `~590dp`。
3. **文章树在触屏上几乎不可滑动**：
   - `DocumentTreeDropRow` 直接包裹无延迟 `Draggable<String>`，在 Android 触屏（无论是外屏抽屉还是内屏展开）上都会立刻抢占 `ListView` 的垂直滚动手势，手指一滑就变成拖拽移动文章。
   - 侧滑抽屉顶部还重复堆叠了底栏已有的 `首页 / 收集箱 / Agent` 与底部 `博客 / 设置 / 账号`。
4. **不符合手机端真实高频路径**：
   - 用户在手机上绝大多数时间只做两件事：**找 Agent 对话 / 让 Agent 生成收集卡片** 与 **随手收集与整理收集箱**，偶尔才翻看文档。现有顺序、入口和交互正好反过来。

本次重构的目标是：**打造“全程零底栏”的 Android 阔折叠双屏体验——外屏把顶栏空位复用为 3 段玻璃切换胶囊（导航净占高 0dp），内屏切为左侧 64dp Navigation Rail + 触屏 48dp 双栏，彻底根治文章树误拖与 Agent 空间压迫**，同时保持 macOS 桌面端零回归。

---

## 2. 目标、非目标与反目标

### 目标（Goals）
- **全程零底栏，释放全部纵向高度**：
  - **外屏 / 竖屏（`< 720dp`）**：彻底取消底部 3-Tab 导航横栏；一级页顶栏（`48dp`）中段直接承载精致的 **3 段磨砂玻璃切换胶囊 `[ Agent | 收集 | 文档 ]`**，导航净占高 `0dp`。Agent 底部永远只有 1 行贴底输入栏（首页进对话 `0px` 跳动）；收集箱与文档内容直通屏幕底边，仅在右下角悬一颗 `52dp` 暖辉 `+` 浮动圆钮。
  - **内屏阔屏横展开（`>= 720dp` 触屏，如小米 18 Fold 展开 `~840×590dp`）**：左侧 **`64dp` 紧凑悬浮 Navigation Rail**（上：`Agent / 收集 / 文档`，下：`+ / 🔍 / 👤`）+ **触屏原生双栏 Master-Detail**，依然全程零底栏，把 590dp 纵向高度 100% 留给内容。
- **统一 Android 双屏心智**：无论合盖还是展开，Android 端统一默认落地 **`Agent`**，一级导航顺序统一为 **`Agent · 收集 · 文档`**。
- **彻底解决文章树触屏灾难**：取消全局混合侧滑抽屉；外屏「文档」直接为全屏 `目录 / 最近 / 全部` 视图，内屏展开为「48dp 触屏目录树 + 正文」双栏；所有 Android/iOS 触屏彻底禁用无延迟 `Draggable<String>`，改由常驻 `···` 与长按底部操作 Sheet 触发移动/新建子页/分享/回收。
- **打通 Agent 与收集箱闭环**：
  - Agent 回答动作区新增一键 **「存为收集卡片」**（幂等写入并可一键跳转查看）；
  - Agent 快捷起手式置顶 **「记成收集卡片」**（配合后端既有 `create_capture` 工具），且在输入栏 `+` Sheet 顶部提供一键 **「随手记卡片」**；
  - 快捷收集 Sheet 在任意页面就地弹出，保存后不强跳走，并支持 **「保存并让 Agent 整理」**。

### 非目标（Non-Goals）
- **不改动后端 Java API、数据库表或 OpenAPI 契约**（全部复用现有 `/api/v1/agent/**`、`/api/v1/captures/**`、`/api/v1/documents/**`、`/api/v1/navigation`、`/api/v1/workspace/activity`）。
- **不引入新的相机原生插件或 Android 相机权限**：快捷收集的图片附件继续复用现有 `file_selector`（「选择图片/文件」）。
- **不改动 macOS / Windows / Linux 桌面端**及 Web 端的布局、默认首页（`/documents`）、鼠标拖拽树与桌面三栏体验。
- **不重写内嵌 Tiptap 编辑器（`apps/editor-host`）正文内核**。

### 反目标（Anti-Goals）
- **禁止在 `EditorView`（`AndroidViewSurface`）上方叠 `BackdropFilter` 模糊层**（所有可能覆盖编辑器的 Bottom Sheet / 抽屉必须使用无模糊 `KbGlassPanel.reading`）。
- **禁止在任何 Android 触屏列表（包括折叠屏展开态）上挂载无延迟 `Draggable<String>` 抢占纵向滚动**。
- **禁止在移动端任何界面叠加“输入框 + 底部导航栏”双层结构**。
- **禁止破坏草稿离开保护（`canLeave`）、Android 系统分享入口（`android_share_bridge`）与现有 GoRouter 深链语义**。
- **禁止在移动端保留“全局万能侧滑抽屉”**。

---

## 3. 设备形态与响应式断点模型

升级 `apps/flutter_client/lib/app/responsive_layout.dart` 为清晰的三档触控 + 桌面模型：

| 布局档位 | 判定条件 | 典型设备 | 导航形态 | 内容形态 |
| --- | --- | --- | --- | --- |
| **Compact（外屏 / 竖屏手机）** | `isTouchMobile && width < 600`（或窄窗 `< 680` 非触屏兼容） | 小米 18 Fold 外屏（`~424×622dp`）、直板机（`390×844dp`） | **顶栏 `48dp` 居中 3 段玻璃胶囊 `[ Agent \| 收集 \| 文档 ]`**，**全程零底栏**；收集箱/文档右下角浮单颗 `52dp` 暖辉 `+` | 单栏直通底边；伴随 Agent 用 `88%` 底部 Sheet；Agent 会话用纯净左抽屉 |
| **FoldablePortrait（内屏竖展开）** | `isTouchMobile && 600 <= width < 720` | 小米 18 Fold 内屏竖握（`~590×840dp`） | 同上（顶栏 3 段胶囊，全程零底栏） | 舒展单栏（收集箱 2 列卡片网格、48dp 触屏目录树）；伴随 Agent 用底部 Sheet |
| **FoldableWide（阔折叠内屏横展开）** | `isTouchMobile && width >= 720` | 小米 18 Fold 内屏横握（`~840×590dp`）、Android 平板 | **左侧 `64dp` 精简悬浮 Navigation Rail**（上：`Agent / 收集 / 文档`，下：`+ / 🔍 / 👤`），**全程零底栏**释放 590dp 纵高 | **触屏原生双栏 Master-Detail**（48dp 行高、无触屏拖拽、左栏一键折叠、伴随 Agent 右侧分栏 `360dp`） |
| **Desktop（桌面宽屏）** | `!isTouchMobile && width >= 680` | macOS / Windows / Linux | 现有 `248dp` 桌面悬浮侧栏（`首页 / 收集箱 / Agent`） | 保持现有桌面三栏体验 100% 不变 |

- `isTouchMobile` 由 `widget.isMobile ?? (Platform.isAndroid || Platform.isIOS)` 决定（Widget 测试可通过 `isMobile` 注入）。
- **Android 统一默认路由**：`isTouchMobile == true` 时 `_defaultHomePath` 恒为 `'/agent'`，合盖/开盖无缝保持当前路由、文档或会话。
- **铰链感知**：保留 `verticalHingeBounds(context)`，在 `FoldableWide` 检测到垂直物理折痕时自动将左右双栏分界对齐折痕避开内容跨缝。

---

## 4. 方案对比与选型（Approaches）

### 宏观架构选型
- 评估了「方案 A：移动优先 3-Tab 直达 + 阔折叠双屏自适应」、「方案 B：标准 4-Tab 零抽屉原生风」与「方案 C：保留现有壳子仅局部修复」，选定 **方案 A**。

### 底部导航与输入框冲突选型（用户重点优化点）
在审查外屏 Stitch 初稿时，进一步识别出 Agent 首页底部「输入栏 + 底部 3-Tab 横栏」在 622dp 矮外屏上依然占空间且首页进对话时输入框会跳动，对比了 3 种交互：

| 方案 | 交互形态 | 取舍 |
| --- | --- | --- |
| **顶栏 3 段胶囊 + 全程零底栏（已选定）** | 复用顶栏 48dp 中段空位放置 `[ Agent \| 收集 \| 文档 ]` 玻璃胶囊，彻底移除移动端底部 Tab 栏 | 导航净占高 `0dp`，外屏底部多出 `~75dp` 纵高；5.38" 矮外屏拇指可达；Agent 首页→对话输入框 `0px` 跳动；与内屏左轨同样全程无底栏 |
| 底部单条变形栏 | 收集/文档显示 3-Tab，Agent 原地变形成 `[⊞] + 输入框` | 单手纯底区操作友好，但 Agent 切回收集/文档需 2 步 |
| 顶栏单胶囊下拉 | 顶栏左上 `[✨ Agent ▾]` 下拉切模块 | 视觉最极简，但高频切 Agent↔收集每次需 2 步 |

用户确认采用 **顶栏 3 段胶囊 + 全程零底栏**。

---

## 5. 详细设计

### 5.1 移动端壳层、顶栏切换胶囊 / Rail、共享随手记与返回栈

#### 顶栏 3 段切换胶囊（Compact & FoldablePortrait 一级页共用）
- 尺寸与样式：高度 `36dp` 置于 `48dp` 顶栏中央，悬浮磨砂玻璃胶囊（`KbGlassCapsule`），内含 3 等宽分段 **`Agent` · `收集` · `文档`**；选中项使用 `KbSlidingTrack` 平滑滑动 `well` 凹槽胶囊 + 琥珀色图标/文字（遵循 `DESIGN.md` 硬规则，每屏仅主动作按钮使用暖辉 `#F2C97A`）；`收集` 带待整理红点、`Agent` 带待审批提醒红点。
- 三段标签精简为 2 字中文（`Agent` / `收集` / `文档`），在 `390dp`–`424dp` 宽度下两侧可从容放置对称 `40dp` 按钮不拥挤：
  - **Agent 首页**：左 `[≡]`（纯净会话抽屉）· 中 `[ Agent | 收集 | 文档 ]` · 右 `[👤]`（账号与工具 Sheet）；
  - **收集箱**：左 `[🔍]`（全局搜索）· 中 `[ Agent | 收集 | 文档 ]` · 右 `[👤]`；
  - **文档中心**：左 `[🔍]`（全局搜索）· 中 `[ Agent | 收集 | 文档 ]` · 右 `[👤]`。
- **手势辅助**：支持在顶栏胶囊上左右轻扫切换相邻模块。
- **二级沉浸页顶栏替换**：进入具体对话、文章阅读/编辑、卡片详情、`/settings`、`/blog` 时，顶栏切换为二级返回顶栏（左 `[←]` + 标题 + 上下文操作），无任何底部导航占位。

#### 阔折叠内屏 Navigation Rail（FoldableWide，`>= 720dp` 触屏）
- 左侧 `64dp` 悬浮玻璃轨（`12dp` 外边距、圆角 `26dp`）：
  - 上段：`Agent` / `收集` / `文档` 垂直图标+标签（`well` 选中胶囊 + 琥珀图标）；
  - 下段：`44dp` 暖辉 `+`（Agent/收集为随手记，文档为新建文档）+ `🔍` 全局搜索 + `👤` 账号头像；
  - 文章专注模式可一键收起 Rail 与左树。

#### 共享快速收集 Bottom Sheet（壳层复用）
- 抽离为应用壳层共享 Bottom Sheet（复用 `CaptureRepository`、`CaptureComposerController`、`file_selector`）：
  - 入口：收集箱右下角 `52dp` 暖辉 `+` FAB、Agent 输入栏 `[+]` 面板首位「随手记卡片」、FoldableWide Rail 底部 `+`、Android 系统分享；
  - 普通 **「保存」**：创建成功后**留在原页**，弹出带「查看」按钮的 Toast 并更新收集箱角标计数（不强行跳离当前 Agent 对话）；
  - 次操作 **「保存并让 Agent 整理」**：创建成功后，外屏进入 `/agent?capture=<id>`（`AgentView.draft`，挂载该卡片上下文与「按卡片生成文章」快捷胶囊，**不未经确认自动发起 LLM 请求**）；内屏收集箱中则在右侧分栏拉起带该卡片上下文的伴随 Agent。

#### Android 系统返回栈（`_handleBackNavigation`）
优先级从高到低：
1. 关闭打开的伴随 Agent Sheet / 分栏（`_agentContext != null`）；
2. 关闭 Agent 纯净会话抽屉、快捷菜单或 Workspace 预览 Sheet；
3. 二级页回退：
   - `/agent` 非 `home` 态 → 回到 `/agent` 首页；
   - `/captures` 打开详情或多选态 → 关闭详情 / 退出多选；
   - `/documents?id=...` 或 `/documents?view=all` → 经 `canLeave` 保护后返回 `/documents` 根页；
   - `/blog` 编辑中先关闭文章编辑器，否则回退来源一级 Tab（默认 `/agent`）；
   - `/settings` → 回退来源一级 Tab（默认 `/agent`）；
4. 非默认一级 Tab（`/captures`、`/documents`）→ 回退到 `/agent`；
5. 已在 `/agent` 根页 → 经 `canLeave` 确认后退出应用。

---

### 5.2 Agent 移动端与阔折叠内屏重构

#### 1. 外屏 / 竖屏态（`< 720dp`）
- **Agent 首页（`AgentView.home`）**：
  - 顶栏（48dp）：`[≡]` · **`[ Agent | 收集 | 文档 ]`** · `[👤]`；
  - 主区（因零底栏多出 ~75dp 纵高）：
    - 按需置顶 **待处理提醒条**（待审批提案 / 运行中任务，点击直达）；
    - **最近对话卡片**（展示最近 4 条 `52dp` 紧凑行 + 相对时间 + 提醒点，右上「全部」打开会话抽屉）；
    - **横向快捷起手胶囊**（紧贴输入栏上方）：**`记成收集卡片`**（首位，配合 `create_capture`）、`整理收集箱`、`检索知识库`、`起草笔记`；
  - 底部：**单行贴底输入栏**直接贴合 `SafeArea.bottom`（无底栏！）；冷启动不自动弹键盘。
- **Agent 对话沉浸页（`AgentView.conversation` & 带上下文的 `AgentView.draft`）**：
  - 顶栏（48dp）：`[←]` · 会话标题（点击弹轻量操作 Sheet：重命名 / 切换会话 / 压缩上下文；草稿态只显示「新对话」）· `[概览]`（空闲态缩成图标，活动/待审批显示计数胶囊）· `[✎]`（一键新对话）；
  - 底部输入栏与首页处于**完全相同的贴底位置（0px 跳动）**；
  - 点击「新对话」：无预设上下文直接回到 `/agent` 首页并清空草稿；仅携带文档/卡片上下文进入 `AgentView.draft`。
- **纯净 Agent 会话抽屉**：支持左边缘滑出与向左拖拽关闭；顶部内置「+ 新对话」与搜索框（附全局搜索快捷入口），按日期分组的 `48dp` 会话列表，底部固定 `定时任务` 与 `Agent 设置`。
- **单行精简贴底输入栏（`AgentComposerCard` compact 态）**：
  - 默认严格单行（`[+]` 40×40 · 自适应 1～5 行 `TextField` · `[↑ / ■]` 36×36），**常态不渲染顶部 30dp 模型条**；
  - 仅在有附加引用/文件、斜杠命令激活、`Bypass` 免审批开启或上下文 `>= 60%` 时按需在上方浮现紧凑状态条；
  - 点击 `[+]` 弹出原生 Bottom Sheet：上半为 **`随手记卡片`**、`选择图片/文件`、`引用文档 (@)`、`引用收集卡片`、`应用技能 (/)`；下半为带当前值的 `模型与思考力度`、`审批模式`、`上下文用量与压缩`。
- **Agent 回答一键「存为收集卡片」**：
  - 在 `AgentAnswerActions` 中紧挨「复制回答」增加 **「存为收集卡片」**（调用 `POST /api/v1/captures` + `clientOperationId` 幂等，首行 `# 标题` 自动提取为 `title`）；成功后该回答按钮切为 **「查看卡片」**（点击跳转 `/captures?id=<id>`），弹 Toast 并更新角标。
- **Workspace 预览覆盖层**：`< 720dp` 下改为全宽 `92%` 高度底部滑出 Sheet（顶部抓手 + 关闭键 + 返回键支持）。

#### 2. 阔折叠内屏横展开态（`FoldableWide`，`~840×590dp`）
- 左侧 `64dp` Navigation Rail（`Agent` 选中）；
- 中栏 **`268dp` 纯净触屏会话列表**（`+ 新对话` + 搜索 + 48dp 分组行 + 底部 `定时任务 / Agent 设置`，可一键折叠）；
- 右栏 **全高沉浸对话区**：48dp 顶栏（含会话栏折叠开关 + 标题 + 概览 + 新对话），底部单行悬浮输入栏（宽裕横屏可在输入栏内联展示精简模型切换胶囊）。

---

### 5.3 文档全屏目录与阔折叠双栏（`/documents`）

#### 1. 触屏原生文档树（所有 Android 形态共用）
- **彻底禁用触屏直接拖拽**：`isCompactViewport(context) || Platform.isAndroid || Platform.isIOS` 下禁用 `Draggable<String>`，将纵向滑动 100% 交还 `ListView`，同时隐藏 `_AgentReferenceGrip`。
- **触控友好尺寸**：行高 **`48dp`**，折叠箭头热区 **`44×44`**，缩进收敛为 `min(depth, 5) * 14.0 + 4`；每行右侧常驻轻量 **`···`**（`44×44`）且支持**长按整行**打开同一份原生 Bottom Sheet（`新建子页面 / 移动到… / 复制链接 / 分享链接 / 移到回收站`）；支持下拉刷新。

#### 2. 外屏 / 竖屏态（`< 720dp`）
- **全屏「文档」中心（`/documents`）**：
  - 顶栏（48dp）：`[🔍]` · **`[ Agent | 收集 | 文档 ]`** · `[👤]`；
  - 第 2 行（40dp）：`目录 | 最近 | 全部` 三段切换 + 右侧 `[···]`（导入 Markdown / 导入 HTML / 回收站 Sheet）；
  - 内容区直通底边（底部预留轻内边距避免末行被右下角 FAB 遮挡）；右下角悬单颗 `52dp` 暖辉 `+` 新建文档 FAB。
- **文章阅读/编辑页（`/documents?id=...`）**：
  - 48dp 单行顶栏：`[←]`（经 `canLeave` 返回文档中心）· 标题与保存状态 · `[✨]`（打开伴随 Agent 底部 Sheet）· `[···]`（文章动作 Bottom Sheet）；正文全屏延伸到底部安全区。

#### 3. 阔折叠内屏横展开态（`FoldableWide`，`~840×590dp`）
- 左侧 `64dp` Navigation Rail + 中栏 `268dp` 触屏原生文档栏（`目录 / 最近` + `+` + 48dp 无拖拽树，可折叠）+ 右栏全高阅读/编辑纸面画布。

---

### 5.4 收集箱减负与双屏适配（`/captures`）

- **外屏 / 竖屏态（`< 720dp`）**：
  - 顶部仅 2 行（~88dp，相比原 200dp 省出 110+ dp）：
    - 第 1 行（48dp）：`[🔍]`（全局搜索）· **`[ Agent | 收集 | 文档 ]`**（收集激活）· `[👤]`；
    - 第 2 行（38dp）：横向状态胶囊 `全部 · 星标 · 随便看看 · 归档`（激活筛选的关键字/类型/标签可关闭胶囊附在行内）+ 行尾固定紧凑 `[筛选]` 图标按钮（打开箱内搜索/类型/标签 Sheet，有筛选时亮琥珀点）；
  - 卡片流直通屏幕底边，右下角悬单颗 `52dp` 暖辉 `+` 随手记 FAB。
  - 卡片详情：保留现有 `CaptureDetailHeader` + `CaptureDetailBottomBar`，将「用 Agent 整理」对接新的伴随 Agent 底部 Sheet。
- **阔折叠内屏横展开态（`FoldableWide`，`~840×590dp`）**：
  - 左侧 `64dp` Navigation Rail + 中栏 `330dp` 紧凑卡片流 + 右栏全高卡片详情（可直接切换伴随 Agent 分栏整理）。

---

### 5.5 伴随 Agent 层（`WorkspaceContextPanelHost`）

- **Compact / FoldablePortrait（`< 720dp`）**：由 360dp 右侧窄抽屉改为 **全宽底部滑出 Sheet（占屏高 `88%`，顶部 `28dp` 圆角 + 拖拽抓手条）**，支持下拉/点遮罩/系统返回键关闭及「展开为完整 Agent 页」；**严格使用无模糊 `KbGlassPanel.reading`**，遵守 `EditorView` PlatformView 护栏。
- **FoldableWide（`>= 720dp` 触屏）**：右侧 `360dp` 并排/浮层分栏，同样遵守 `EditorView` 无模糊护栏。
- **Desktop（macOS / Windows / Linux）**：保持现有右侧悬浮磨砂面板不变。

---

### 5.6 账号与工具 Sheet 及辅助页面（`/settings`、`/blog`）

- 点击任意一级页右上角 `[👤]`（或 `FoldableWide` Rail 底部头像）弹出原生 Bottom Sheet：
  - 账号信息 + **三段主题切换**（`跟随系统 / 浅色 / 深色`）；
  - **全局搜索快捷行**（方便在 Agent 首页 1 步触达）+ **紧凑写作活跃卡片**（复用 `/api/v1/workspace/activity` 展示本月活跃天数与统计，点击展开热图）；
  - 52dp 功能行：`博客管理`、`回收站`、`设置`、`退出登录`。
- `/settings` 与 `/blog` 在 `< 720dp` 下顶栏左侧改为明确的 **`[←]` 返回按钮**（回退进入前的一级页）；在 `FoldableWide` 下保留左侧 `64dp` Rail。

---

## 6. 本次明确的默认决策清单

1. **全程零底栏**：外屏采用「顶栏 48dp 三段玻璃胶囊 `[ Agent | 收集 | 文档 ]`」，内屏横展开采用「左侧 64dp Navigation Rail」，桌面端保持原有 248dp 侧栏。
2. **Android 折叠/展开统一默认落地 `/agent`**，顺序统一为 `Agent · 收集 · 文档`。
3. **跨页随手记就地保存不跳走**（更新角标并弹带「查看」的 Toast）；「保存并让 Agent 整理」进入带上下文的 Agent 界面，不自动发起未确认 LLM 请求；图片选择复用 `file_selector`。
4. **「新对话」复用 `/agent` 首页**：无预设上下文直接回 `/agent` 首页，仅带文档/卡片上下文进入 `AgentView.draft`。
5. **Agent 紧凑输入栏默认严格单行**：常态不常驻 30dp 模型条；非默认状态按需浮现，点 `+` 面板一步切换模型/审批/随手记。
6. **保留收集卡片详情现有底栏**：仅对接新的伴随 Agent 底部 Sheet / 内屏分栏。

---

## 7. Stitch 视觉设计稿与验证计划

- **Stitch 项目画布**：[在 Stitch Canvas 打开 DontsKb Native Redesign](https://stitch.google.com/projects/3035165904684152636)
  - 外屏零底栏版（顶栏 3 段胶囊）：
    - [小米18 Fold 外屏 · Agent 首页（顶部空间切换版）](https://stitch.google.com/projects/3035165904684152636?node-id=9c1b3c355dd14eb980749a65c07983c9)（`9c1b3c355dd14eb980749a65c07983c9`）
    - [小米18 Fold 外屏 · Agent 沉浸对话](https://stitch.google.com/projects/3035165904684152636?node-id=bf662ba2407f41c59701c76c71c25620)（`bf662ba2407f41c59701c76c71c25620`）
    - [小米18 Fold 外屏 · 收集箱紧凑流（无底栏版）](https://stitch.google.com/projects/3035165904684152636?node-id=8d513bdd8fc84795bbbaec092a5be964)（`8d513bdd8fc84795bbbaec092a5be964`）
    - [小米18 Fold 外屏 · 文档全屏目录树（无底栏版）](https://stitch.google.com/projects/3035165904684152636?node-id=79b516a48e624be29ffe350463b17c15)（`79b516a48e624be29ffe350463b17c15`）
  - 阔折叠内屏双栏版（左 64dp Rail）：
    - [小米18 Fold 阔折叠内屏 · Agent 触屏双栏](https://stitch.google.com/projects/3035165904684152636?node-id=04fc15f378634ed08b4d69b4f3e4f4c9)（`04fc15f378634ed08b4d69b4f3e4f4c9`）
    - [小米18 Fold 阔折叠内屏 · 文档目录与正文双栏](https://stitch.google.com/projects/3035165904684152636?node-id=841e29abab354857a0474c0c3b9f2ef5)（`841e29abab354857a0474c0c3b9f2ef5`）
- **实现落地视觉护栏**：严格遵守 `DESIGN.md` 硬规则——顶栏胶囊与 Rail 选中项采用凹槽 `well` + 琥珀图标文字，单屏唯一的暖辉 `#F2C97A` 仅用于主操作按钮（发送 / `+` FAB）。
- **验证矩阵**：
  - 覆盖 3 套视口基线的 Flutter Widget 测试：`424×622`（小米 18 Fold 外屏）、`840×590`（小米 18 Fold 阔折叠横展开）、`1280×800`（桌面基线零回归）；
  - 重点验证：全程零底栏与顶栏 3 段胶囊切换、默认落地 `/agent`、Agent 首页→对话输入栏零跳动、文档树触屏垂直滑动零误拖与 `···`/长按移动、回答一键「存为收集卡片」、伴随 Agent 底部 Sheet 无 `BackdropFilter`；
  - `flutter analyze`、`corepack pnpm check:file-length`、`git diff --check`，同步更新 `docs/product.md` 与 `docs/user-guide.md`。
