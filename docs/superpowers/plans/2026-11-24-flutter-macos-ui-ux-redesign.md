# DontsKb Flutter macOS 客户端 UI/UX 与组件改造方案

2026-11-24 · 规划草案（待基础功能收尾后启动）

本方案承接[产品共识](../../product.md)、[Warm Editorial 设计系统](../../design/design-system.md)与 [Flutter macOS 重写方案](./2026-11-23-flutter-macos-rewrite.md)，用于指导后续阶段对客户端视觉质感、桌面原生体验、交互动线与动效的系统性改造。当前 Flutter 实现位于 worktree 分支 `codex/flutter-macos-rewrite`（`apps/flutter_client/` 与 `apps/editor-host/`），因此本文对 worktree 内源码路径仅作路径标注，不建立跨分支失效链接。

---

## 一、现状诊断

对照当前 `apps/flutter_client/` 与 `apps/editor-host/` 的代码实现，界面当前停留在“基础功能跑通”的原型质感，主要源于五个结构性问题：

1. **缺少 `lib/ui/core/` 设计系统抽象，满屏裸 Material 3 控件**
   - `apps/flutter_client/lib/app/workspace_theme.dart` 仅有 89 行，仅映射了基础 `ColorScheme`，缺少设计系统中定义的 `float-bg/fg`、`warning`/`success` 及其 `tint`、`line-strong`、`hover`、`ring`、`code-bg`/`code-head`、5 档圆角、3 档阴影与动效时长。
   - 界面大量直接使用默认 `ListTile`、`AlertDialog`、`MaterialBanner`、`LinearProgressIndicator`、`SnackBar`、`InputChip` 与 Material 水波纹、粗线条 `Icons.*`，整体呈现通用管理后台表单感，而非克制安静的写作工作区。
2. **缺少 macOS 原生桌面感与统一壳层**
   - `apps/flutter_client/macos/Runner/MainFlutterWindow.swift` 使用默认实心灰标题栏，红黄绿交通灯未与侧栏顶部融合。
   - `apps/flutter_client/lib/app/dontskb_app.dart` 中外壳侧栏与 `DocumentsScreen`、`CapturesScreen` 各自维护一套侧栏（`sidebarInsideContent`），切到 Agent、博客或设置页时侧栏大段留空；侧栏不可调宽，右侧情境面板缺少统一的弹出过渡与遮罩语义。
3. **正文编辑器与 Flutter 外壳存在“两层皮”割裂**
   - `apps/flutter_client/lib/features/documents/documents_screen.dart` 将文章标题固定在 Flutter 顶部 `TextField`，下方 `EditorView`（`WKWebView`）独立滚动，长文滚动时标题死钉在上方且与正文容器存在排版与边距割裂。
   - `apps/editor-host/public/editor.css` 目前仅为极简基础样式，尚未对齐 Web 端 `kb-glass` 选区浮条、暗底代码头部栏、选中态 2px 赤陶轮廓与细滚动条等设计规范。
4. **核心业务页信息密度失衡，状态节奏偏弱**
   - **知识库**：文档顶栏平铺过多裸 `IconButton`；错误与冲突使用占屏 `MaterialBanner`。
   - **收集箱**：`apps/flutter_client/lib/features/captures/captures_screen.dart` 列表卡片缺少按收集类型的差异化排版与悬停分拣条；详情页默认裸露输入表单，未突出阅读态。
   - **Agent**：`apps/flutter_client/lib/features/agent/agent_screen.dart` 缺乏居中空态 Hero 书桌与 20px 双形态输入卡；`_taskCard` 将状态、轨迹、停止/继续按钮、提案 `ListTile`、材料和产物平铺堆叠，视觉噪声较高；且底层依赖了面向 IM 聊天的 `flutter_chat_ui` 与对流式输出易抖动的 `flutter_markdown_plus`。
   - **设置与博客**：缺少 `SettingsGroup` / `SettingsRow` 描边分组卡片质感，部分设备时间信息直接展示原始时间戳字符串。
5. **巨型单文件混写业务状态机与视图层**
   - `captures_screen.dart`（3,355 行）、`agent_screen.dart`（2,874 行）、`documents_screen.dart`（2,367 行）将保存会话、IME 保护、并发冲突、异步竞态与大量布局代码耦合在一起。UI 改造必须先抽离纯展示组件并守住现有测试契约，防止回归。

---

## 二、已确认的核心取舍

1. **视觉基线**：严格对齐[Warm Editorial 设计系统](../../design/design-system.md)（浅色棉纸 `#FAF8F5`、暗色暖深炭 `#191715`、赤陶墨 `#B84A39` / `#D46A55`、1px 发丝线层级与中性系统字体栈）。
2. **现成组件优先**：基础交互控件、图标、骨架屏、分栏、流式 Markdown 与动效尽量采用业内成熟且维护活跃的 Flutter 包，核心精简组合定稿为 **`shadcn_ui` + `gpt_markdown` + `skeletonizer` + `multi_split_view`（按需）+ `flutter_animate`（`motor` 可选）**；现有底座依赖（`go_router`、`provider`、`dio`、`flutter_secure_storage`、`shared_preferences`、`file_selector`、`url_launcher`、`pigeon`、`flutter_staggered_grid_view`、`desktop_drop`）保持不变，只编写极薄的产品组合层与 macOS 原生窗口层。
3. **macOS 沉浸式标题栏**：隐藏系统默认灰标题栏，开启透明全尺寸内容视图，将交通灯融入左侧栏顶部安全区，并在顶栏空白处支持原生窗口拖拽。
4. **文档标题迁入 `editor-host`**：将文章标题迁入 `apps/editor-host` 顶部，与 Tiptap 正文共用同一滚动容器，彻底消除滚动割裂与宽/标准宽度对齐偏差。
5. **保留既有业务内核**：`DocumentSession` 保存与 409 冲突状态机、IME 组合输入保护、`CaptureRepository` 幂等与离开拦截、`AgentController` SSE/快照重连以及只读 Tiptap 提案审阅全部保持不变，只替换表现层与外围交互容器。

---

## 三、现成组件库选型与自研边界

### 1. 基础组件与动效选型

| 能力领域 | 选定方案 | 替代掉的现状/自造轮子 | 在 DontsKb 中的定位 |
| --- | --- | --- | --- |
| **基础控件、浮层、通知与图标** | **`shadcn_ui`**（含内置 `LucideIcons`、`ShadSonner`、`ShadContextMenu`、`ShadSheet`、`ShadDialog`、`ShadAccordion`、`ShadBreadcrumb`、`ShadResizablePanelGroup`） | 裸 Material 3 控件、自建 `KbButton`/`KbInput`/`KbPopover`/`KbToast` 等全套基础件、粗线条 `Icons.*` | 通过 `ShadApp.custom` 包裹现有 `MaterialApp.router`，与 Material 组件共存；图标与 Web `lucide-react` 保持一致；通知/撤销统一走 `ShadSonner`。 |
| **骨架屏加载** | **`skeletonizer`** | 手写各页重复占位块、刺眼的 `LinearProgressIndicator` | 直接包在首页、全部文档、收集列表、设置列表等真实结构外层，统一呈现低对比暖灰微呼吸骨架。 |
| **可拖拽调宽分栏** | **`ShadResizablePanelGroup`（内置）+ `multi_split_view`（按需）** | 手写侧栏/工作台分隔线与宽度状态 | 按比例分栏优先直接使用 `shadcn_ui` 内置的 `ShadResizablePanelGroup`；需要“侧栏固定像素宽 + 主区自适应”的桌面分栏时，按需引入 `multi_split_view`。 |
| **声明式微交互与弹簧动效** | **`flutter_animate` + Flutter 内置隐式动画（`motor` 可选）** | 手写繁琐 `AnimationController` 或零动效硬切 | 日常微交互与面板过渡（覆盖约 90% 场景）以 `shadcn_ui` 底层已自带的 `flutter_animate` 与 Flutter 内置隐式动画为主；`motor`（`CupertinoMotion`）降为按需可选依赖，仅在后续明确追求可打断 Apple 原生弹簧手感时再引入，不作为 Phase 0 强制依赖。 |

> 定稿精简组件栈：`shadcn_ui` + `gpt_markdown` + `skeletonizer` + `multi_split_view`（按需）+ `flutter_animate`（`motor` 可选）；既有底座依赖（`go_router`、`provider`、`dio`、`flutter_secure_storage`、`shared_preferences`、`file_selector`、`url_launcher`、`pigeon`、`flutter_staggered_grid_view`、`desktop_drop`）均保持不变。

### 2. Agent 组件专项替换

当前 `agent_screen.dart` 使用的 **`flutter_chat_ui`（Flyer Chat v2）+ `flutter_markdown_plus`** 并不适合 AI Agent 工作台场景：
- `flutter_chat_ui` 面向 IM 气泡对话，当前代码中 `composerBuilder` 已返回 `SizedBox.shrink()`、消息和任务卡片全部自定义覆盖，却仍被迫将 `AgentSnapshot` 双份同步进 `InMemoryChatController` 并强绑 Material 类型，与 Web 端“Claude/书稿式无气泡长文回答 + 跨段拖选 + 穿插任务轨迹”的设计目标相悖。
- `flutter_markdown_plus` 在 SSE 逐块流式追加时全量重排重绘，缺少代码块头/一键复制/LaTeX 支持，也难以内嵌材料引用脚注。

**替换方案**：
- **移除 `flutter_chat_ui` / `flutter_chat_core`**：改为 **Flutter 原生 `CustomScrollView` / `ListView` + `SelectionArea` + 轻量智能吸底滚动控制器**，直接消费 `AgentController.snapshot`。助手回答以 `16px / 1.8` 无气泡排版，支持跨段落拖选，用户上滑回看时不强制抢滚动并浮出「回到最新」胶囊。
- **将 `flutter_markdown_plus` 替换为 `gpt_markdown`（备选 `flutter_smooth_markdown`）**：利用其流式已稳定段落复用机制消除流式闪烁，统一支持代码高亮块（通过 `codeBuilder` 定制暗底代码头与复制按钮）、表格、LaTeX 公式及自定义材料引用脚注芯片。Phase 0 探针阶段将实测流式跨段拖选与渲染表现；如不合预期则改用 `flutter_smooth_markdown`。
- **其余 Agent 部件**：执行轨迹折叠改用 `ShadAccordion` + `ShadBadge`；提案审阅/材料查看弹窗改用 `ShadDialog` / `ShadSheet`（正文对比继续复用只读 Tiptap）；右侧工作台改用 `ShadResizablePanelGroup`（按比例分栏）或 `multi_split_view`（如需侧栏/主区像素级约束）+ `ShadTabs`；保留自有 Composer 业务交互（`@`/`/` 快捷菜单、选区芯片、拖入文章引用、附件上传、技能多选）与 `AgentController`。

### 3. 保留极薄自有代码的边界

1. **macOS 原生窗口配置（`MainFlutterWindow.swift`）**：直接配置 `NSWindow` 的 `.fullSizeContentView`、`titlebarAppearsTransparent = true`、隐藏默认标题及设置首帧底色，不额外引入 `window_manager` 等重型窗口插件。
2. **`lib/ui/core/` 极薄产品组合层**：仅保留 4 类文件：
   - `KbTokens`（`ThemeExtension`）：补充 `ShadColorScheme` 未覆盖的语义 Token（`sidebar`、`panel`、`codeBg`、`codeHead`、`successTint`、`warningTint` 等）。
   - `KbMotion`：统一动效时长、曲线与系统「减弱动态效果」读取。
   - `SettingsGroup` / `SettingsRow`：14px 圆角分组设置卡与行结构。
   - `KbKbd` / `KbEmptyState`：等宽快捷键提示与静谧空态模板。
3. **页面树拖拽与键盘排序**：继续保留 `document_tree_drop_row.dart` 既有的键盘移动与拖入 Agent 逻辑，仅做视觉皮层替换。

---

## 四、动效与微交互规范

### 1. 时长与曲线基线

| 档位 | 时长 / 曲线 | 适用场景 |
| --- | --- | --- |
| **微交互** | `110ms`，`Cubic(0.2, 0.8, 0.2, 1.0)` | 悬停底色淡入、极轻按压反馈、行内操作显隐、边框与焦点光圈 `kb-ring` |
| **浮层与提示** | `140ms`，`Cubic(0.2, 0.8, 0.2, 1.0)` | `ShadPopover`、右键菜单、Tooltip、`⌘K` 命令面板、`ShadSonner`、底部批量条 |
| **面板与容器** | `160–220ms`，`Cubic(0.2, 0.8, 0.2, 1.0)`（按需可选 `motor` `CupertinoMotion`） | 侧栏折叠/展开、右侧抽屉、收集详情↔Agent `160ms` 交叉淡入+轻移 `6px`、备注编辑展开 `180ms`、Agent Hero→Docked 落位、执行轨迹柔折 |
| **明确不做动画** | `0ms`（瞬切） | 左侧主导航切换模块、切换文档、切换 Agent 会话、切换设置分类（不阻塞高频跳转心流） |

### 2. 分层动效清单

- **控件层**：全局关闭 Material 默认水波纹（`NoSplash.splashFactory`），改用柔和悬停底色与 `0.985` 微按压；页面树行内动作、收集卡片右上分拣条仅在悬停或键盘聚焦时渐显。
- **状态生命感**：文档保存状态在「未保存圆点 / 保存中轻脉冲 / 已保存打勾」间柔和切换；Agent 运行中显示苔藓绿微呼吸点、待确认显示琥珀点；对话流上滑后底部出现渐隐遮罩与「回到最新」浮标。
- **编辑器内部 CSS 同步（`apps/editor-host/public/editor.css`）**：`kb-glass` 选区工具条、查找替换面板、链接/引用悬停卡同步 `140ms` + `cubic-bezier(0.2, 0.8, 0.2, 1)` 淡入上移；块定位高亮柔和亮起后渐隐。

### 3. 两条工程护栏

1. **严禁动画包裹 `AppKitView`（`WKWebView`）**：不对包含 `WKWebView` 的宿主或父容器套用 `Opacity`、`Transform.scale` 或动态圆角裁切动画，避免 macOS 平台视图合成闪屏与掉帧；相邻面板动画须在 `flutter run --profile -d macos` 实机验证帧率。
2. **尊重系统「减弱动态效果」与测试稳定性**：`KbMotion` 统一监听 `MediaQuery.disableAnimationsOf(context)`，开启减弱动效时时长归零、呼吸脉冲退化为静态圆点；循环微呼吸/骨架动画必须可受控停用，避免 `flutter test` 中的 `pumpAndSettle()` 超时挂起。

---

## 五、分阶段实施路线（Phase 0 → Phase 5）

### Phase 0 · 底座接入与沉浸式窗口

1. **依赖与兼容探针**：引入 `shadcn_ui`（底层已含 `flutter_animate`）、`skeletonizer`、`gpt_markdown`（先保留旧包用于分步迁移；`multi_split_view` 在需要固定像素宽桌面分栏时按需引入，`motor` 不作为强制依赖）。用最小示例验证两项门槛：
   - Flutter `3.50.1` 下 `ShadApp.custom` + `MaterialApp.router` 共存、中文 IME 组合输入与全局 `Shortcuts` 无冲突；
   - **`gpt_markdown` 专项实测门槛**：使用包含中文、代码块、表格、数学公式的真实流式样本，验证 macOS 下 `SelectionArea` 跨段拖选复制、`codeBuilder` 暗底代码头定制与嵌套列表边角表现；如不合预期则切换备选方案 `flutter_smooth_markdown`。
2. **Theme & Tokens**：在 `workspace_theme.dart` 中把[Warm Editorial 设计系统](../../design/design-system.md)浅/暗色色板、圆角、阴影、系统字体栈（清除零散硬编码 `Georgia` / `Menlo` / `monospace`）灌入 `ShadThemeData` + `KbTokens`，禁用全局水波纹。
3. **沉淀 `lib/ui/core/`**：实现 `KbTokens`、`KbMotion`、`SettingsGroup`/`SettingsRow`、`KbKbd`、`KbEmptyState`。
4. **macOS 原生窗口**：在 `apps/flutter_client/macos/Runner/MainFlutterWindow.swift` 开启沉浸式透明标题栏、隐藏默认窗口标题、对齐首帧暖纸/暖深炭底色，并把交通灯融入侧栏安全区。

### Phase 1 · 工作区单壳、统一侧栏、`⌘K` 与登录页

1. **重构工作区单壳（`dontskb_app.dart`）**：取消 `sidebarInsideContent` 割裂做法，改为“固定顶区（交通灯留白 + 品牌标识 + 折叠按钮 + `⌘K` 触发条 + 主导航按 Agent / 知识库 / 收集箱 / 博客 排序）+ 按模块动态挂载的中部上下文区 + 固定底区（设置 + 账户菜单 + 快速收集）”，按“侧栏固定像素宽 + 主区自适应”需求按需使用 `multi_split_view`（纯比例分栏场景可用 `ShadResizablePanelGroup`）支持侧栏调宽并持久化。
2. **统一右侧情境面板容器**：文档大纲、收集详情、情境 Agent 共用宽屏 1px 发丝线分栏与窄屏 `ShadSheet`（带遮罩、Escape 关闭及焦点返回）。
3. **`⌘K` 命令面板（`document_search.dart`）**：基于 `ShadDialog` + `ShadInput` + `KbKbd` 重做命令面板，增加 2px 赤陶选中竖条，并补齐“搜索结果就地预览”能力缺口。
4. **登录页与重登弹窗（`login_screen.dart`）**：补齐浅柔和渐变背景、360px 居中精修卡片、暖纸赤陶品牌图标与骨架恢复态。

### Phase 2 · 知识库与编辑器一体化

1. **文档标题迁入 `editor-host`**：将文章标题输入迁入 `apps/editor-host` 顶部，与 Tiptap 正文在同一滚动容器内共用 `standard` / `wide` 排版宽度与下方向键跨区焦点；收拢 Pigeon 标题消息、IME 组合态同步及离开快照校验。
2. **升级 `editor.css` 对齐 Web 端**：同步 `--kb-*` 变量、`kb-glass` 选区格式条、暗底代码头与语言标签、媒体 10px 圆角与 2px 赤陶选中轮廓、斜杠菜单、查找替换、链接/引用浮卡以及细静音滚动条。
3. **文档顶栏与页面树降噪（`documents_screen.dart`）**：顶栏收拢至 46px，左侧 `ShadBreadcrumb`，右侧仅留保存状态徽标与高频入口（专注、目录、收藏、问助手、更多菜单）；用 `ShadAlert` 替代 `MaterialBanner`；页面树行内操作改悬停渐显，2px 赤陶落点线。
4. **首页与全部文档（`workspace_home.dart` / `all_documents_view.dart`）**：衬线欢迎语与三列待整理卡片精修，接入 `skeletonizer` 替换进度条。

### Phase 3 · 收集箱工作台重做

1. **视图拆解**：将 `captures_screen.dart` 拆出 `capture_quick_bar`、`capture_card_tile`、`capture_detail_pane`、`capture_batch_bar`，保持 `CaptureRepository` 幂等与未提交拦截不动。
2. **快速收集与列表卡片**：14px 圆角实底输入框（聚焦显示 `kb-ring`，内置 `#标签` 提取与附件缩略图）；列表按图片/摘录/想法/链接差异化排版，桌面悬停浮出轻分拣条，多选浮出底部居中深色批量操作胶囊。
3. **阅读态优先详情面板**：头部 46px（类型 + 真实整理状态 + `J`/`K` 相邻导航 + 关闭）；默认纯阅读展示，点击编辑才进入标题/备注编辑态（180ms 过渡）；固定底栏主推「用 Agent 整理」；与情境 Agent 共用右侧栏位并实现 160ms 交叉淡入；归档/移入回收站通过 `ShadSonner` 提供撤销。

### Phase 4 · Agent、产物工作台与设置/博客精修

1. **Agent 对话视图重构**：去掉 `flutter_chat_ui` 与 `flutter_markdown_plus`，上线原生滚动流 + `SelectionArea` + `gpt_markdown`；补齐居中空态 Hero 书桌（微标 + 衬线标题 + 20px Hero 输入卡 + 3 列场景建议卡）；输入区打通 Hero/Docked 双形态切换，底部保留 `+` 菜单、技能入口、胶囊模型选择与停止/发送按钮；滚动区加渐隐遮罩与「回到最新」胶囊。
2. **任务与提案卡片降噪**：重构 `_taskCard`——状态胶囊（运行中绿点/待确认琥珀点）→ `ShadAccordion` 执行轨迹 → 14px 实底提案卡（红/绿 diff tint、清晰主次操作，窄侧栏收进更多菜单）→ 轻量材料/产物胶囊。
3. **产物工作台（`agent_workspace.dart`）**：用 `ShadResizablePanelGroup`（按比例分栏）或 `multi_split_view`（如需固定像素宽约束）+ `ShadTabs` 统一预览头部与分隔线手感。
4. **设置与博客管理（`settings_screen.dart` / `blog_screen.dart`）**：设置页切换 190px 左栏 + 640px 内容区、`SettingsGroup` / `SettingsRow`（14px 圆角）及本地化时间格式；博客管理采用 Underline Tabs、描边分组表单、未保存琥珀提示与固定底栏操作区。

### Phase 5 · 三态对照、桌面手感与全量回归

1. **三态视觉验收**：在**浅色 / 深色 / 820px 窄窗**下逐屏与 Web 端对照排版、对比度、截断与暗黑底色层级。
2. **桌面体验与无障碍复核**：核对鼠标指针样式（`click` / `text` / `grab` / `col-resize`）、键盘焦点环、`MediaQuery.disableAnimations`、系统右键菜单一致性、macOS `profile` 模式帧率，以及人工走查物理中文输入法、VoiceOver 与 Finder 拖放。

---

## 六、执行护栏与验证清单

1. **按 Phase 分批替换、守住测试锚点**：当前 worktree 已有 42 个 Flutter 单元/Widget 测试与 8 个 macOS `integration_test`。替换组件时优先保留业务语义 Key 与可访问 `Semantics`/Tooltip 文案；每完成一个 Phase 即刻跑通对应测试，避免一次性大改后无法定位回归。
2. **各阶段必跑验证命令**（在 worktree 对应目录执行）：
   - **Flutter 静态与单测**（`apps/flutter_client`）：
     - `dart format --output=none --set-exit-if-changed lib test integration_test pigeons`
     - `flutter analyze --no-pub`
     - `flutter test --no-pub test`
   - **编辑器宿主与跨浏览器测试**（仓库根目录，涉及 `apps/editor-host` 或 `packages/editor` 改动时必跑）：
     - `corepack pnpm --filter @dontskb/editor-host check`
     - `corepack pnpm --filter @dontskb/editor-host build`
     - `corepack pnpm --filter @dontskb/editor-host test`
     - `corepack pnpm --filter @dontskb/editor-host test --browser=webkit`
   - **真实 macOS `WKWebView` 与隔离 Java 集成验证**（`apps/flutter_client`）：
     - `flutter test --no-pub integration_test/editor_test.dart -d macos`
     - `flutter build macos --release --no-pub`
     - `python3 scripts/test_java_workspace.py --jar ../../backend/backend-app/target/donts-backend.jar --flutter "$(command -v flutter)"`（按修改模块加 `--capture-inbox` / `--document-export` / `--agent-input` / `--blog` / `--cross-client`）
