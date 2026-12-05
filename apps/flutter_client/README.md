# DontsKb Flutter 客户端（macOS / Android）

统一原生客户端，支持 macOS 桌面端与 Android 手机/折叠屏，将知识库、收集箱、博客管理与 Agent 接入当前 Java API。界面遵循 Native 设计系统（液态玻璃 · 方案 A），采用 `shadcn_ui`、`skeletonizer`、`multi_split_view` 与 `flutter_animate` 构建桌面分栏、移动单栏底部导航与滑出抽屉；正文使用随应用打包的 Tiptap（位于 `apps/editor-host`，macOS 使用 `WKWebView`、Android 使用 Hybrid Composition `WebView`），Agent 工作区采用与 Web Cuelark 组件对应的原生消息、输入、执行记录和产物面板。回答由 `gpt_markdown` 流式渲染，代码产物在 Dart 侧使用 `val_highlight` 着色；超过 120,000 个 UTF-16 码元或 20,000 个 token 的源码保留纯文本预览。HTTP 会话在各自安全存储命名空间下保存（macOS 钥匙串 / Android Keystore 隔离命名空间）；未保存正文只存在当前会话内存里。

正文中的 HTML 块滚到视口附近时会自动预览。图中的按钮可直接操作，块顶栏可放大、编辑或查看源码。预览沿用保存的块宽、高和对齐。附件通过当前编辑会话读取，滚离后释放运行中的沙箱。登录失效时预览会关闭，重新登录原账号即可恢复图表并继续编辑当前草稿。需要外部静态资源时，预览使用块本身的资源设置。

博客发布预览使用服务端生成的作品快照。macOS 和 Android 在当前预览的内存中为每个作品分配独立地址。离线沙箱支持 SVG、内联脚本和样式，以及通过 `data:` 随作品嵌入的资源，并隔离文章页面、登录会话和原生剪贴板桥。

## 本地开发

开发使用 `.flutter-version` 固定的 Flutter 3.50.1、仓库固定的 Node/Corepack pnpm，以及对应目标平台工具链（macOS 需 Xcode；Android 需 JDK 17 与 Android SDK 36，详见 [Android 客户端文档](../../docs/android.md)）。先在仓库根目录打包编辑器和博客发布预览，再进入本目录。

```sh
corepack pnpm install --frozen-lockfile
corepack pnpm --filter @dontskb/editor-host build
corepack pnpm --filter @dontskb/blog build:desktop-preview
cd apps/flutter_client
flutter pub get
# 运行 macOS 或 Android
flutter run -d macos
flutter run -d android
```

生产构建时通过 `--dart-define=DONTSKB_API_ORIGIN=https://kb.example.com` 指定 HTTPS Java origin。隔离 Debug 联调可在运行命令后加 `--dart-define=DONTSKB_API_ORIGIN=http://127.0.0.1:8080`。Release 要求 HTTPS。公共接口以 [Java OpenAPI](../../backend/backend-app/src/main/resources/static/openapi.yaml) 为准。Dart 生成器目前有 [探针记录的契约和生成问题](tool/openapi_probe/README.md)，当前由 Dio 适配器校验响应并按功能解析数据。

更新平台桥后重新生成再格式化。

```sh
dart run pigeon --input pigeons/editor.dart
dart format lib/platform/editor_messages.g.dart pigeons/editor.dart
```

## 验证

```sh
dart format --output=none --set-exit-if-changed lib test integration_test pigeons
flutter analyze --no-pub
flutter test --no-pub test
flutter test --no-pub integration_test/editor_test.dart -d macos
flutter build macos --release --no-pub
# Android 原生单元测试与 arm64 APK 编译（更多见 docs/android.md）
./android/gradlew -p android :app:testDebugUnitTest
flutter build apk --debug --target-platform android-arm64
```

如需验证官方 Draw.io 画布在真实 macOS WKWebView 中可打开，可联网运行下列用例。该用例只载入一个空白画布。[Draw.io 嵌入协议](https://www.drawio.com/docs/reference/embed-mode/)

```sh
flutter test --no-pub integration_test/editor_test.dart -d macos \
  --dart-define=DONTS_TEST_DRAWIO_LIVE=true
```

在仓库根目录运行以下命令，验证编辑器查找替换、表格、选区和 Agent 回答插入等操作。

```sh
corepack pnpm --filter @dontskb/editor-host build
corepack pnpm --filter @dontskb/editor-host exec playwright install chromium webkit
corepack pnpm --filter @dontskb/editor-host test
corepack pnpm --filter @dontskb/editor-host test --browser=webkit
```

真实 Java 集成需要已构建的 JAR 和 Docker。脚本为本轮测试创建带标识的临时 PostgreSQL、Redis、S3、隔离账号和合成模型服务，结束后仅清理本轮资源。Keychain 使用测试替身。测试验证应用协议和真实 WKWebView 桥接，物理中文输入法和 VoiceOver 需要人工实机验证。

```sh
python3 scripts/test_java_workspace.py \
  --jar ../../backend/backend-app/target/donts-backend.jar \
  --flutter "$(command -v flutter)"
```

可加 `--blog` 单独验收博客发布和撤回。用例从 macOS 的「博客管理」发布临时站点，再从知识库文档的「更多操作 → 发布到博客」打开文章表单。隔离账号通过 Java 调用本地模拟模型填写公开资料，测试调整网址和附件下载权限，将本地图片拖入封面区，保存并预览。确认发布后对照公开封面的原始字节，再返回源文档。随后从管理列表打开同一篇文章，并匿名读取公开页面、图片和授权下载。重开预览后核对站点名、首次发布日期和首页最近文章。将测试文章的源文档移到回收站后，从「已发布」筛选直接撤回，再到「已撤回」核对文章与匿名资源响应。

可加 `--capture-inbox` 单独验收收集箱卡片、「随便看看」和展开收集。用例在列表核对最新追记、筛选后换一批，再从行内展开收集，验证自定义标题、原文和首条追记。

可用 `flutter test -d macos integration_test/capture_link_modes_test.dart` 从 macOS 侧栏进入收集箱，用合成数据核对文章阅读、目录书签、失败链接和原始快照切换。

可加 `--document-export` 单独验收文章菜单「导出此页」。用例在真实 macOS 客户端修改标题、勾选子页面并保存 ZIP。文件选择器使用测试替身指定隔离路径，脚本检查 ZIP 内的最新标题、页面层级、Markdown、Tiptap 正文和私有附件原始字节。

可加 `--workspace-search` 单独验收全局搜索。用例从正文命中结果进入只读预览，核对上级路径和目标块，再打开完整文章。随后在搜索中用新关键词创建顶层页面，从隔离 Java 回读标题。

可加 `--agent-input` 验收 Agent 确认、长期记忆与工作台产物。用例从 macOS 会话完成答复、跳过和取消，重开会话查看已提交的答复，并在设置中启用、添加和清空记忆。产物用例在隔离数据库中准备私有附件和执行记录，核对 Markdown、SVG、HTML、TSV 与 TypeScript 预览，并从执行记录打开私有源文件和 TypeScript 产物。用例还会通过任务消息定位 Markdown，将两种文章指令填进同一会话并手动发送给合成模型，再从工作台审阅收集卡片生成的提案、确认创建并回读文章。

可加 `--agent-task-updates` 单独验收 Agent 任务更新。合成模型保持第一个任务运行，方便在输入区上方编辑、移除和补充排队任务，并从输入框发送一次性补充。用例从隔离 Java 回读任务 ID、目标、修订和队列处理结果，并核对保留的独立任务启动后回到会话时间线。合成模型继续分块输出长 Markdown，验收贴底和手动阅读时的位置稳定性。

可加 `--agent-first-send` 单独延迟首次发送的创建、快照和消息请求，核对输入框位置、焦点和下一条草稿。在本目录运行 `flutter test -d macos integration_test/agent_progress_test.dart`，可从原生 Agent 入口验证合成的 27 步任务，包括过程摘要、早期记录分页及重试、翻页时保持阅读位置、窄窗口下查看命令详情，以及待确认和失败后的继续操作。

macOS 和 Android 可在 Agent 对话中用自然语言安排单次或重复任务。创建任务的消息下会显示执行周期、时区和下次执行时间。回执的「编辑」可以改指令、日期或周期，「更多操作」可以暂停、恢复或取消。新发送的任务会携带设备时区，重试发件箱中的待发送消息会沿用原时区。用 `flutter test -d macos integration_test/agent_schedule_native_test.dart` 可在原生客户端验证设备时区和回执编辑。将设备参数改为 Android 模拟器 ID 即可运行相同用例。

可加 `--agent-rename` 验收 Web 和 macOS 先后为同一个隔离会话改名。macOS 从对话标题旁打开重命名，检查取消、空白和长度限制、保存失败重试、列表搜索同步、离开后重新打开，以及首次发送后为新对话改名。

macOS 和 Android 的 Agent 消息菜单提供「从这里另开对话」。新对话带入截至所选消息的文字，原对话的输入草稿会在返回时恢复。运行 `flutter test -d macos integration_test/agent_conversation_fork_test.dart`，可用合成 API 响应验证失败重试、切换、在新会话继续发送和恢复原草稿。Android 模拟器可运行同一用例。

可加 `--cross-client` 启动 Web 和 macOS，由两个客户端先后编辑同一篇文章。安装仓库依赖和 Chromium 后，从本目录执行下列命令。

```sh
corepack pnpm --filter @dontskb/web exec playwright install chromium
python3 scripts/test_java_workspace.py \
  --jar ../../backend/backend-app/target/donts-backend.jar \
  --flutter "$(command -v flutter)" --cross-client
```

跨端用例验证修订冲突、差异对比、另存副本和使用服务器版本。Web 上传并替换私有图片，macOS 核对图片字节，Web 重新打开后核对正文格式、图片布局和原块标识。运行器另外创建一个隔离账号，用来验证该账号无法读取这两份附件。Web 通过 Vite 连接同一隔离 Java 后端，浏览器登录测试关闭 trace、HAR 和截图。

## 本地签名试用包

完成 release 构建后，从此目录用可用 Developer ID Application 身份签名现有构建产物，并创建一个新的 DMG 路径。脚本校验应用签名、DMG 签名和镜像校验和。

```sh
scripts/sign_macos.sh "build/macos/Build/Products/Release/DontsKb Flutter.app" \
  ../../.local/flutter-macos/DontsKb-Flutter-preview.dmg 'Developer ID Application'
```

## macOS 正式版更新

正式版由 Sparkle 在启动后按其调度周期自动检查更新。「设置 → 通用 → 应用更新」和 macOS 的「DontsKb → 检查更新…」也可手动检查。发现新版时由用户确认下载和安装，安装导致的退出仍经过未保存正文检查。0.2.14 及更早的 Flutter macOS 正式版需要先从 Release 安装一次带更新源的版本。

正式标签 `flutter-macos-vX.Y.Z` 由 [macOS 发布工作流](../../.github/workflows/build-flutter-macos.yml) 构建并公证。工作流使用 `SparkleRelease.xcconfig` 的 HTTPS 更新源与 Ed25519 公钥，使用仓库 Secret `DONTSKB_SPARKLE_PRIVATE_KEY` 签署 ZIP 与 appcast。校验 GitHub Release 资产后，才将签名 appcast 发布到 `macos-updates` 分支的 `appcast.xml`。发布时递增 `pubspec.yaml` 中的 macOS 构建号。试用包默认不接入正式更新源。
