# Flutter 客户端（macOS / Android）

[项目首页](../../README.md) · [文档中心](../../docs/README.md) · [Android 客户端](../../docs/android.md) · [设计系统](../../docs/design/design-system.md)

> DontsApp 的统一原生客户端（`dontskb_client`），一套代码同时覆盖 macOS 桌面端和 Android 手机与折叠屏。它直接接入同仓 Java 后端，提供与 Web 对齐的写作、首页活动、收集箱、博客管理与个人 Agent 体验。

## 常用命令

Flutter 版本固定在 [.flutter-version](.flutter-version)。准备仓库指定的 Node.js 和 Corepack pnpm。macOS 构建需要 Xcode。Android 按[移动端构建流程](../../.github/workflows/build-mobile.yml)准备 JDK 21 与 Android SDK 36，[应用 Gradle 配置](android/app/build.gradle.kts)将 Java 和 Kotlin 的编译目标设为 17，最低系统版本为 API 29。

```bash
# 1. 在仓库根目录预先构建内嵌编辑器与博客离线预览资源
corepack pnpm install --frozen-lockfile
corepack pnpm --filter @dontskb/editor-host build
corepack pnpm --filter @dontskb/blog build:desktop-preview

# 2. 进入本目录拉取依赖并启动
cd apps/flutter_client
flutter pub get
flutter run -d macos
flutter run -d android

# 3. 格式化、静态分析与测试
dart format --output=none --set-exit-if-changed lib test integration_test pigeons
flutter analyze --no-pub
flutter test --no-pub test
flutter test --no-pub integration_test/editor_test.dart -d macos

# 4. 平台构建与 Android 原生单测
flutter build macos --release --no-pub
./android/gradlew -p android :app:testDebugUnitTest
flutter build apk --debug --target-platform android-arm64
```

修改原生桥接口后，在 `apps/flutter_client` 重新生成 Pigeon 绑定：

```bash
dart run pigeon --input pigeons/editor.dart
dart format lib/platform/editor_messages.g.dart pigeons/editor.dart
```

## 联调、全栈验收与发布

- 指定后端地址：发布构建需传入 `--dart-define=DONTSKB_API_ORIGIN=https://kb.example.com`（Release 强制 HTTPS）；本地隔离 Debug 联调可指向 `http://127.0.0.1:8080`。
- 真实 Java 全栈验收：构建好 `backend/backend-app/target/donts-backend.jar` 并启动 Docker 后，运行下方脚本即可。脚本会为本轮测试拉起临时的 PostgreSQL、Redis、S3、隔离账号和合成模型服务，结束后只清理本轮创建的资源：

```bash
cd apps/flutter_client
python3 scripts/test_java_workspace.py \
  --jar ../../backend/backend-app/target/donts-backend.jar \
  --flutter "$(command -v flutter)"
```

如需单独验证某一模块，可附加 `--blog`、`--capture-inbox`、`--document-export`、`--workspace-search`、`--agent-input`、`--agent-task-updates`、`--agent-first-send`、`--agent-rename` 或 `--cross-client` 等参数（完整选项见 `--help`）。如需联网验证真实 WKWebView 中的官方 Draw.io 画布，可在 `integration_test/editor_test.dart` 后加 `--dart-define=DONTS_TEST_DRAWIO_LIVE=true`。
- macOS 签名与自动更新：完成 release 构建后可用 `scripts/sign_macos.sh` 签发 DMG 试用包。推送 `flutter-macos-vX.Y.Z` 标签会触发 [macOS 发布工作流](../../.github/workflows/build-flutter-macos.yml)，自动完成公证并更新 `macos-updates` 分支上的 `appcast.xml`；正式版通过 Sparkle 检查更新，安装退出前仍会检查未保存正文。

## 原生架构与主要能力

- 桌面端以侧栏和多列视图为主。Android 默认打开 Agent，手机用顶部切换栏，宽屏改为左侧导航轨。断点和系统入口见 [Android 客户端](../../docs/android.md)。
- 内嵌块编辑器与首页活动：正文复用随应用打包的 `apps/editor-host`（macOS 跑在 `WKWebView`，Android 跑在 Hybrid Composition `WebView`），支持 HTML 块进入视口自动预览、Draw.io、Mermaid 和明暗自适应代码块；首页同步提供 Workspace Activity 活动热图与按日明细。
- 收集箱与系统分享：完整支持收集卡片的阅读、书签与快照视图，支持追记和一键转正；Android 端额外接入系统分享收件箱与签名覆盖升级。
- Cuelark 个人 Agent：回答由 `gpt_markdown` 流式渲染，代码产物在 Dart 侧由 `val_highlight` 着色（超过 120,000 个 UTF-16 码元或 20,000 个 token 时退回纯文本以保流畅）。能力与 Web 对齐，涵盖派生子 Agent 分栏、默认审批与 Bypass 免审批及检查点回滚、分层记忆、上下文压缩表盘、远程 MCP、定时任务、对话分支和产物预览。
- 离线博客预览：复用 `@dontskb/blog` 构建出的静态资源，在内存中为每个嵌入式 HTML 作品分配独立沙箱地址，与文章主页面、登录会话和原生剪贴板桥完全隔离。

## 开发约定与边界

- 登录令牌放在平台安全存储中。[文档草稿](lib/data/document_draft_store.dart)持久化到本机，按服务地址、账号与文档隔离。恢复时核对基准修订，保留冲突和未来版本的草稿。[Agent 待受理请求](lib/features/agent/agent_submission_store.dart)单独按会话存储。
- API 适配层：接口契约以 [Java OpenAPI](../../backend/backend-app/src/main/resources/static/openapi.yaml) 为准。由于 Dart OpenAPI 生成器仍存在 [探针记录的契约与生成问题](tool/openapi_probe/README.md)，客户端目前由 Dio 适配层统一校验响应并解析数据。
- 真机验收边界：自动化集成测试用测试替身模拟 Keychain，重点覆盖协议与真实 WebView 桥接；物理中文输入法与 VoiceOver 仍需在真机人工核验。

## 相关文档

- [Android 客户端开发与发布](../../docs/android.md)
- [原生编辑器宿主](../editor-host/README.md)
- [博客浏览器资源](../../backend/blog/frontend/README.md)
- [测试与环境说明](../../docs/testing-and-environments.md)
