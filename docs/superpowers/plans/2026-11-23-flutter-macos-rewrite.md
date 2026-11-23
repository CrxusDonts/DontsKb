# DontsKb macOS 客户端 Flutter 重写方案

2026-11-23 · 方案草案 · 仓库基线 `100bda214`

用 Flutter 和 Dart 从零实现安装版客户端，首期交付 macOS，之后在同一个 Flutter 工程添加 Android。Flutter 绘制完整工作区，正文区域由系统 WKWebView 加载随 App 打包的 Tiptap。浏览器有自己的 React 工作区，两种客户端通过同一个 Java API 读写同一份服务端知识库。

**macOS 首个正式版包含知识库、收集箱和 Agent。** 三项都是侧栏一级入口，共用登录、工作区及系统操作。每项都有独立的实施路径和验收条件，三项一同达到交付标准后发布。

桌面应用以全新安装交付，采用独立的 bundle ID、钥匙串命名空间和更新渠道。用户重新登录，从服务器读取已保存内容。本地应用存储用于登录凭据和设备界面偏好。未保存的标题与正文只存在当前编辑会话的内存中，关闭或放弃时会丢失。这个决定也适用于收集与 Agent 的本地输入。Java 已有的博客发布草稿属于服务端功能。

## 当前代码提供的起点

| 边界 | 当前实现 | 重写时采用的输入 |
| --- | --- | --- |
| 客户端装配 | macOS Tauri 启动后加载远端 React 工作区，系统菜单、钥匙串、快速收集和退出通过原生桥接 | 把当前产品操作列成验收场景，Flutter 自己实现导航、窗口与生命周期。 [桌面端说明](../../desktop.md) |
| 编辑器 | `@dontskb/editor` 维护 schema、扩展和编辑操作。React `DocumentEditor` 装配 NodeView、附件、剪贴板、工具条、内部链接和选区交互 | 将现有编辑器核心与所需 UI 封装成独立入口，精确抽出宿主依赖。 [编辑器包](../../../packages/editor/package.json) · [DocumentEditor](../../../apps/web/src/features/editor/document-editor.tsx) |
| 正文与接口 | Java OpenAPI 是权威。服务端正文封装是 `{schemaVersion:4,editor:…}`，本地 Tiptap schema 当前是 10 | Dart 保留完整正文 JSON，交给同一套 Tiptap schema 解释。`blockId`、节点属性和版本检查沿现有协议。 [OpenAPI](../../../backend/backend-app/src/main/resources/static/openapi.yaml) · [正文契约](../../content-contracts.md) |
| 保存和并发 | Web 日常保存 `PUT /api/v1/documents/{id}`，提交同一编辑快照的 `baseRevision`、标题和正文 | Dart 实现新的内存保存会话，复用服务端整篇保存、`409` 和历史语义。 [当前 Web 保存入口](../../../apps/web/src/features/documents/use-document.ts) |
| 收集箱 | Java 提供分页、卡片详情、快照、轻追记、私有附件和一步转正 | Flutter 重做完整收集工作区和 macOS 快速收集入口。 [当前收集客户端](../../../apps/web/src/features/captures/capture-api.ts) · [收集 API](../../captures-api.md) |
| Agent | Java 提供会话快照、认证 SSE、持久任务、提案和回执 | Flutter 重做完整 Agent 页与文章、收集卡片里的情境入口，由服务端状态驱动。 [当前 Agent 客户端](../../../apps/web/src/features/personal-agent/personal-agent-api.ts) · [Agent 协议](../../agent-runtime.md) |

## 技术选型

| 范围 | 采用 | 在 DontsKb 中的用法 |
| --- | --- | --- |
| 工具链 | **Flutter 3.50.1 stable、随 SDK 的 Dart 3.14.0、Xcode** | 以 3.50.1 作为工程初始化基线，CI 固定 Flutter 和验证过的 Xcode 版本，提交 `pubspec.lock`。编辑器继续用仓库固定的 Node、Corepack pnpm 和 Vite。 [Flutter SDK 归档](https://docs.flutter.dev/install/archive) |
| 架构与状态 | **MVVM、Repository/Service、`provider`、`ChangeNotifier`** | 用构造注入组装依赖，每个功能维护自己的 ViewModel 和不可变状态。文档保存与 Agent 会话的状态机由 Dart 单测直接驱动。 [Flutter 架构实践](https://docs.flutter.dev/app-architecture/recommendations) |
| 导航与桌面界面 | **`go_router`、Flutter Widgets 和自有主题、`PlatformMenuBar`** | 一个工作区壳容纳知识库、收集箱和 Agent；在应用层协调离开。主题用 `ThemeExtension` 表达现有产品 token。macOS 菜单使用系统组件，Flutter 视图用 `Shortcuts` / `Actions` 管应用内快捷键。 [go_router](https://pub.dev/packages/go_router) · [PlatformMenuBar](https://api.flutter.dev/flutter/widgets/PlatformMenuBar-class.html) |
| HTTP 与 Java 契约 | **Dio、Java OpenAPI 3.1** |当前实现使用直接读取 Java 契约的 Dio 适配器。生成探针已定位到完整 3.1 契约的 sitemap 参数校验和生成代码的中文常量、显式 null 类型问题。正文 `editor` 保留原始 JSON 进入 Tiptap。 [生成探针](../../../apps/flutter_client/tool/openapi_probe/README.md) [Dio](https://pub.dev/packages/dio) · [dart-dio 生成器](https://openapi-generator.tech/docs/generators/dart-dio/) |
| Agent 执行 | **现有 Java AgentScope Harness 2.0.5** | 服务器运行模型和工具，持有任务、审批、续跑与业务回执。Flutter 通过 DontsKb 的公开 Agent API 操作。 [当前 Maven 版本](../../../backend/pom.xml) · [Agent 协议](../../agent-runtime.md) |
| Agent 对话界面 | **Flyer Chat v2，`flutter_chat_ui` + `flutter_chat_core`** | 复用消息列表、滚动与历史分页。当前以同一消息 ID 原位更新流式文本。Flutter UI、Flyer Chat 和 Markdown 共用同一套 Material 类型，固定 Flyer Chat UI 2.11.1 / Core 2.9.0。用自定义 builder 渲染 DontsKb 的任务、提问、审批及产物卡片。会话状态由现有 Java 快照与 SSE 驱动。 [消息列表](https://pub.dev/documentation/flutter_chat_ui/latest/flutter_chat_ui/ChatAnimatedList-class.html) · [流式文字组件](https://pub.dev/packages/flyer_chat_text_stream_message) |
| Agent 流与附件 | **Dio `ResponseType.stream`、`CancelToken`、Dart SSE 解码** | Dart 按 UTF-8 流解析 SSE，Agent Repository 管快照、游标、重连和取消。附件使用独立的 Dio 实例执行 S3 直传，API 鉴权拦截器只装在业务客户端上。 [Dio 流式响应与取消](https://pub.dev/packages/dio) |
| macOS 编辑器 | **`AppKitView` + Swift `WKWebView` + Pigeon** | Swift 管 WebView 实例、消息来源与窗口焦点，Pigeon 生成 Dart 和 Swift 平台通道。随 App 打包独立的 Tiptap、现有扩展和 NodeView。Android 后续实现同一 Dart 编辑器接口。 [AppKitView](https://api.flutter.dev/flutter/widgets/AppKitView-class.html) · [Pigeon](https://pub.dev/packages/pigeon) · [WKScriptMessage](https://developer.apple.com/documentation/webkit/wkscriptmessage/frameinfo) |
| 凭据与设备偏好 | **`flutter_secure_storage`、`shared_preferences` 的 `SharedPreferencesAsync`** | macOS 用独立命名的 Keychain 项保存 API 会话，配置 `MacOsOptions(usesDataProtectionKeychain: false)` 以便直接分发的 App 使用非共享钥匙串。普通偏好只保存侧栏和布局等无敏感性的设置。已打开内容和未发送输入由内存状态管理。 [安全存储](https://pub.dev/packages/flutter_secure_storage) · [SharedPreferencesAsync](https://pub.dev/packages/shared_preferences) |
| 系统操作 | **`file_selector`、`url_launcher`、薄 Swift adapter** | 文件打开和保存走系统对话框，外部链接交系统浏览器。AppKit 层处理退出协调、拖放和全局快速收集快捷键。 [文件选择](https://pub.dev/packages/file_selector) · [链接打开](https://pub.dev/packages/url_launcher) |
| 测试与发布 | **`flutter_lints`、`flutter_test`、`integration_test`、GitHub Actions、Sparkle 2** | macOS CI 做静态检查、测试及构建。正式版走 Developer ID 签名、公证和 DMG 分发，Sparkle 用独立 HTTPS appcast 与 EdDSA 签名更新。 [Flutter 测试](https://docs.flutter.dev/testing/overview) · [Sparkle 文档](https://sparkle-project.org/documentation/) |

选择自有 Swift 编辑器宿主的原因是消息来源校验。通用 WebView 插件的 `JavaScriptMessage` 只公开消息正文。当前 Tiptap 有 HTML 和外部图表子框架，Swift 能在转发到 Dart 前用 `frameInfo` 校验顶层 frame 与本地页面身份。这个 Swift 模块也负责测试窗口焦点切换与编辑菜单。 [JavaScriptMessage](https://pub.dev/documentation/webview_flutter/latest/webview_flutter/JavaScriptMessage-class.html) · [WKFrameInfo](https://developer.apple.com/documentation/webkit/wkframeinfo)

方案选定的 Flutter 3.50.1 已在官方 macOS 发行清单核对。当前机器的全局 Flutter 是 3.44.5，Xcode 是 27.2。开始搭骨架时使用项目指定 SDK 做依赖解析、OpenAPI 3.1 代表接口生成和 Runner 构建，再锁版本。签名包上的 Keychain 读写、WKWebView 焦点和 Sparkle 更新随后按阶段上机验证。 [Flutter macOS 构建](https://docs.flutter.dev/platform-integration/macos/building)

## Flutter 工程结构

Flutter 官方优先推荐 UI 与数据分层、View/ViewModel、Repository/Service、单向数据流和依赖注入。这里采用构造注入，`provider` 集中在应用装配层，ViewModel 用 `ChangeNotifier` 暴露不可变界面状态，路由用 `go_router`。复杂的正文保存状态机留在文档功能内。每个功能先按职责放置文件，业务增长后再拆目录。 [Flutter 架构建议](https://docs.flutter.dev/app-architecture/recommendations) · [架构指南](https://docs.flutter.dev/app-architecture/guide)

```text
apps/flutter_client/
  lib/
    app/                  # 启动、依赖装配、路由、登录态边界
    ui/core/              # 主题、可访问组件、键盘动作
    features/
      workspace/          # 工作区布局、侧栏与页面树
      search/             # 命令搜索及结果导航
      documents/          # 文档、编辑会话、历史、桥接端口
      captures/           # 收集箱与快速收集
      agent/              # 会话、SSE、提案和回执
      settings/           # 账号偏好及设备面板
    data/                 # 共用 HTTP、认证会话与生成的 API 类型
    platform/             # 钥匙串、系统动作、文件对话框的 Dart 接口
  macos/                  # Runner、系统菜单、窗口退出、WKWebView 平台适配
  test/                   # Dart 单元与 Widget 测试
  integration_test/       # 运行在 macOS Runner 中的应用验收
apps/editor-host/         # 本地 Tiptap 入口、宿主适配、JS 端桥接及 Vite 构建
packages/editor/          # 两端共用的 Tiptap schema 与编辑能力
```

- **UI。** View 管布局和焦点，ViewModel 管界面状态与命令，Repository 管数据读取和更新，Service 封装 HTTP 或平台 API。Flutter 应用先保持单窗口、可用键盘完整操作，侧栏、搜索和详情面板按 macOS 窗口尺寸布局。产品颜色和正文排版从现有设计系统取值。 [设计系统](../../design/design-system.md)
- **Web 体验对照。** 首页沿用问候、常用操作与最近内容的顺序，左栏保留一级入口与底部的博客管理、设置。正文沿用路径和轻量保存状态，收集箱沿用就地录入和点击标签筛选，Agent 沿用全页、情境侧栏和发送前选择上下文的流程。以浅色、深色和较窄窗口分别验收；系统菜单、文件选择以及退出使用 macOS 控件。 [Web 侧栏](../../../apps/web/src/features/shell/sidebar.tsx) · [Web 首页](../../../apps/web/src/features/workspace/workspace-home.tsx)
- **接口。** 最先用登录、导航、收集列表及 Agent 快照验证 Java OpenAPI 3.1 的生成结果，检查 `{code,desc,data}`、可空字段和错误状态。正文读写单独验证服务端封装、节点属性的省略/显式 `null`、`blockId` 和 `409`。上述检查使用服务端契约与代表性 JSON 夹具。 [Java OpenAPI](../../../backend/backend-app/src/main/resources/static/openapi.yaml)
- **认证。** 用编译时配置的 HTTPS API origin 隔离新的 Keychain 会话。启动恢复后用 `/auth/me` 验证，过期或 `401` 回到登录。登出时清理内存、钥匙串和在途会话，存储失败须可重试。应用 Bearer 请求锁定 API origin 并禁用自动重定向。隔离联调允许明确配置的回环 HTTP。[现有认证说明](../../operations.md#authentication-lifecycle)
- **构建。** 首个实现提交固定验证过的 Flutter stable、Xcode CI 环境和应用 `pubspec.lock`。编辑器沿仓库的 Node 和 pnpm，先产出带内容哈希的静态资源，再作为 Flutter asset 打包。Web 与桌面共用编辑器源码，各自构建和发布。
- **平台能力。** Dart 通过平台接口使用钥匙串、系统菜单、剪贴板、文件选择和保存窗口。Swift 处理 WKWebView、AppKit 窗口关闭和全局快捷键，业务决策由 Flutter 统一协调。保留 Flutter 的 Debug/Profile 配置与明确的 Release 网络、文件授权。 [Flutter 平台通道](https://docs.flutter.dev/platform-integration/platform-channels) · [macOS 构建与权限](https://docs.flutter.dev/platform-integration/macos/building)

## Tiptap 与 Flutter 的分工

正文内交互留在 Tiptap，包括中文组合输入、正文选区、撤销、表格、斜杠菜单、`[[` 和定位选区的工具条。Flutter 管文档标题、导航、状态栏、搜索、账号、附件网络请求和服务端保存。抽取 `DocumentEditor` 时，优先把 API、附件读写、内部链接与选区发给 Agent 所需的上下文变成宿主接口。浏览器宿主接现有实现，桌面宿主接桥接。先复用现有 NodeView，避免同时重写桌面应用和正文块的渲染。

| 方向 | 首期消息 | 行为 |
| --- | --- | --- |
| Tiptap → Flutter | `ready` | 编辑器确认桥接版本，返回支持的正文 schema。版本不匹配时显示加载错误，保留服务端原文。 |
| Flutter → Tiptap | `openDocument`、`setAppearance` | 传文档 ID、编辑会话 ID、schema、完整正文和只读状态。外观更新保持当前选区与历史。 |
| Tiptap → Flutter | `contentChanged`、`compositionChanged` | 只在正文发生事务变更时提交有序快照，输入法组合期间由 Tiptap 管理候选态。Flutter 丢弃旧会话和乱序消息。 |
| Flutter ↔ Tiptap | `requestSnapshot`、`snapshot` | 手动保存和离开前确认最新正文。组合输入仍未提交时，等待完成或取消离开。请求与回应按请求 ID 对应。 |
| Tiptap → Flutter | `openLink`、`pickAttachment` | 请求由 Flutter 按当前会话、参数类型与归属校验后处理。系统文件对话框由 Flutter 平台适配打开。 |

消息携带桥接版本与会话标识。文档内容按事务节流发送，保存和离开前用显式快照收口。初期以完整 JSON 验证正确性和体积，测量长文序列化后再决定是否需要增量。窗口切文档时先完成离开判断，再分配新会话，旧回包无权改变当前文档。WebView 与 Tiptap 实例的生命周期独立于普通 Flutter 界面重绘。

Swift 通过 `WKWebView` 加载包内编辑器，文件读取权限限定到编辑器资源目录。桥接校验 `WKScriptMessage.frameInfo` 与本地入口，只接受受信顶层页面。编辑器顶层 CSP 禁止子 frame。HTML 由单独的临时 WKWebView 按需打开，不注册脚本桥且拦截外部导航。Dart 侧持有 opaque Bearer，编辑器通过按 `assetId` 授权的附件接口获得展示数据。凭据、预签名票据和原始文件路径留在宿主。 [Apple WKScriptMessage](https://developer.apple.com/documentation/webkit/wkscriptmessage/frameinfo) · [HTML 附件规则](../../content-contracts.md)

## 保存策略

1. 打开文档时读取服务器修订和正文。内存会话保持已确认修订、最新编辑快照与至多一条在途写入。自动保存用短防抖，`Cmd+S` 主动提交同一份标题与正文快照。
2. 请求成功后更新已确认修订。只有服务器确认的是当前快照，界面才显示「已保存」。输入发生在请求期间时，下一份内容用刚返回的修订提交，旧回包无法清除新的未保存状态。
3. 网络错误显示「未保存」，可在当前窗口重试。`409` 保留当前内容并提供查看服务器版本、复制未保存内容与放弃本次编辑的操作。响应丢失时先 `GET`。若服务器处于 `baseRevision + 1` 且标题和正文与在途快照一致，接受已达到的保存结果。若仍处于 `baseRevision`，可以重试原快照。其他新修订进入冲突判断，读取失败继续标记结果未知。整篇 `PUT` 无幂等键，同样内容的成功请求也会增加修订。 [Java 保存契约](../../../backend/backend-app/src/main/resources/static/openapi.yaml)
4. 切文档、关窗口、`Cmd+Q` 走同一个离开流程。有未保存内容时，可保存并继续、返回编辑或明确放弃。如果保存失败，保留当前窗口和输入。强制退出或进程崩溃后重开，从服务端上次保存版本开始。

附件按现有 `prepare → S3 PUT → complete` 流程处理，下载走认证 API，直传不携带应用 Bearer。未完成的附件上传进入离开判断。正式正文引用已确认的 `assetId`。导出、下载、拖入文件及分享入口按实际启用的功能单独验收。 [附件 API](../../assets-api.md)

## 三条首版功能线

| 功能 | 首先跑通 | 正式版验收 |
| --- | --- | --- |
| 知识库 | 页面树 → 搜索 → 打开 → 编辑 → 保存 | 页面创建与移动、收藏、搜索、正文块与附件、引用及反链、历史、回收站、Markdown。覆盖 Web 与 Flutter 往返、并发修订、响应丢失和退出保护。 |
| 收集箱 | Mac 快速收集 → 创建卡片 → 列表和详情 → 追记 → 转正打开文章 | 支持文字、链接和图片，列表分页、标签及筛选、置顶、归档、回收与恢复，展示快照和 AI 理解状态。验证上传完成、创建重试不重复、转正只产生一篇文章及刷新页面树。 |
| Agent | 创建会话 → 发起问答 → 流式接收 → 断线重连 → 重开查看任务 | 包含完整页、文章与卡片的情境入口、知识研究、任务停止与继续、向用户提问、提案审阅及确认。模型、技能、连接、记忆和任务产物按现有配置提供。验证至少一次文章或收集业务审批，并用正式回执刷新对应数据。 |

### 收集箱

`CaptureRepository` 使用 `/api/v1/captures` 管列表、详情和提交。首条链路先做文字与链接，随后接入共用附件传输。`clientOperationId` 在一次提交开始时生成，当前窗口内遇到未知结果沿同一 ID 和输入重试。转正在回执到达后刷新卡片和页面树，使用返回的 `documentId` 打开文章。重新打开 App 后，从服务器重新加载列表与详情。 [收集 API](../../captures-api.md)

### Agent

`AgentRepository` 收敛会话快照、任务操作、SSE 和提案状态。先加载 `/conversations/{id}/snapshot`，再用返回的 `sequence` 连接 `/events?after=…`。重复事件去重，序列缺口或游标 `409` 时重取快照，切换会话时隔离迟到事件。App 退出后，已受理任务通过服务器快照恢复显示，尚未发送的输入随窗口关闭而结束。 [Agent 运行协议](../../agent-runtime.md)

Agent ViewModel 按服务端消息 ID 更新 Flyer Chat 的对话视图，完整页和情境侧栏复用同一个对话组件。会话列表、输入区的任务与上下文动作、自定义卡片由 Flutter 实现。第一个流式问答切片同时验收长历史滚动、断线重连后消息去重、同一条流式消息的增量更新和审批卡片原位更新。Flyer Chat 的 `ChatController` 只持有当前显示投影。 [Flyer Chat v2 的控制器与 builders](https://flyer.chat/blog/v2-announcement/)

Flutter AI Toolkit 的 `LlmProvider` 以单会话历史和 `Stream<String>` 送回文本，DontsKb 的任务、提问、审批和回执仍需独立建模。GenUI/A2UI 用于 Agent 动态生成界面，AG-UI 提供跨框架事件协议。本期用现有 DontsKb API 支撑固定工作流，选择可插拔的对话组件层。 [Flutter AI Toolkit](https://docs.flutter.dev/ai/ai-toolkit/custom-llm-providers) · [Flutter GenUI](https://docs.flutter.dev/ai/genui/get-started) · [AG-UI](https://docs.ag-ui.com/introduction)

向用户提问通过 `/proposals/{id}/respond` 提交结构化答案。正式写入提案通过 `/confirm`、`digest` 和 `operationId` 确认，未知结果在当前会话内按原操作核实。正文提案用同一包内 Tiptap 做只读审阅。当前文章有未保存修改时，先处理编辑状态，再确认提案。收到正式回执后重新读取文章或收集箱，界面据此展示结果。 [向用户确认与提案状态](../../agent-runtime.md#向用户确认human-in-the-loop)

## 实施顺序和验收

| 阶段 | 要交付的功能 | 进入下一阶段的证据 |
| --- | --- | --- |
| 0 · 搭建共同基础 | 建 macOS Runner、登录与 Keychain、HTTP 层和三个一级路由。同时在 `apps/editor-host` 用合成正文验证 Tiptap。 | 隔离 Java 登录后能进入三个入口。断网能打开包内编辑样例，真机通过中文输入、选区、剪贴板、撤销、快捷键和 Tab 焦点验证。 |
| 1 · 跑通三个业务闭环 | 知识库完成打开、编辑与保存，收集箱完成创建、查看与转正，Agent 完成会话、流式问答和恢复。三条线可在共享基础建立后并行开发。 | 同一个隔离账号可完成「收集 → 转正 → 编辑 → 从文章发起 Agent → 查看任务结果」，也能独立从三个一级入口发起主要操作。 |
| 2 · 完成首版功能 | 逐项补齐上表的正式版要求，以及共用的账号偏好、系统菜单和现有博客管理入口。 | 知识库通过跨端与编辑数据验证，收集箱通过附件、筛选与去重验证，Agent 通过审批、向用户提问与恢复验证。补测 HTML 隔离、拖放、文件对话框、博客预览与发布。 |
| 3 · 安装和发布 | 新 bundle ID 和独立发布渠道，先做带签名的试用包。完成 Developer ID 签名、Hardened Runtime、公证与 Gatekeeper 验证。 | 新安装后分别验收知识库、收集箱和 Agent，再检查退出、重开和签名更新。Android 作为下一阶段复用 Dart 业务层和桥接协议。 [Apple 公证](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution/) |

阶段 0 的长文样例直接验证选定的 `AppKitView` 与 Swift WKWebView，重点检查输入、焦点和 frame 身份。收集箱的列表与创建、Agent 的会话与流式问答可以同时推进。

### 验证与发布配置

- **自动化。** 单元测试覆盖保存会话、文档/账号隔离、API 解码与桥接顺序。Widget 测试覆盖加载、未保存、冲突、错误和路由。macOS 集成测试验证真实 WKWebView 和 Dart 的消息往返、整篇保存及退出保护，使用合成会话或显式配置的隔离 Java 环境。认证证据不记录凭据、trace 或 HAR。 [Flutter 测试](https://docs.flutter.dev/testing/overview) · [仓库测试环境](../../testing-and-environments.md)
- **CI。** 新增 macOS Job，执行 `dart format --output=none --set-exit-if-changed .`、`flutter analyze`、`flutter test`、`flutter test integration_test -d macos` 和 `flutter build macos --release`。编辑器构建、schema 夹具与原 Web 编辑器测试在变更涉及共享代码时运行。公开分发的签名和公证走单独发布 Job。
- **实机。** 用同一台 Mac、同一篇长文与同一服务比较冷启动到窗口可用、打开到可输入、切文档焦点、长文滚动及内存。Flutter 用 profile 模式和 DevTools 拆分 Flutter 帧耗时与桥接耗时，最终安装包重测。真实中文输入、VoiceOver、休眠唤醒和拖放做人工验收。 [Flutter 性能分析](https://docs.flutter.dev/perf/ui-performance)
- **平台和更新。** 首轮在 Apple Silicon 实机验证，以现有 macOS 14.4 为最低版本目标，实测后写入发布声明。Flutter 官方正在逐步退出 Intel Mac 支持，Universal 包须在所选 SDK、插件和 Intel 实机均通过后才发布。试用包先手动安装，正式版用 Sparkle 2 验证独立 appcast、下载签名和安装前的未保存内容处理。 [Flutter 支持平台](https://docs.flutter.dev/reference/supported-platforms) · [Sparkle 文档](https://sparkle-project.org/documentation/)

当前实现和构建命令见 [Flutter macOS 开发说明](../../../apps/flutter_client/README.md)。正式分发条件以对应签名包和验收记录为准。
