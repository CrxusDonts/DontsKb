# Android 客户端

[首页](../README.md) / [文档中心](README.md) / 多端与设计系统

Android 客户端与 macOS 桌面端共用统一 Flutter 工程 [apps/flutter_client](../apps/flutter_client/README.md)，复用全部 Dart 工作区页面、Native 液态玻璃组件原语、`apps/editor-host` 块级编辑器与 Java API 客户端；Android 原生工程位于 [apps/flutter_client/android](../apps/flutter_client/android)。

构建时通过 `--dart-define=DONTSKB_API_ORIGIN=https://kb.example.com` 指定 HTTPS Java 服务地址；仅 Debug 本地联调允许回环 HTTP 地址，Release 强制 HTTPS。

## 手机与折叠屏适配

登录后默认进入 Agent。Android 的主导航由可用宽度决定，旋转或展开屏幕时会随布局切换。入口见 [工作区外壳](../apps/flutter_client/lib/app/dontskb_app_workspace.dart)与[响应式断点](../apps/flutter_client/lib/app/responsive_layout.dart)。

- **手机和竖向折叠屏**使用顶部的「Agent / 收集 / 文档」切换栏。小于 600 dp 为紧凑模式，600 至不足 720 dp 保留单栏。会话历史从左上角打开，头像菜单提供搜索、博客管理、设置等入口。
- **宽折叠屏和平板**在触屏宽度达到 720 dp 时使用左侧导航轨。会话或文档目录可与内容并排，进入专注模式后给正文留出更多空间。
- **内嵌编辑器与预览宿主**：Android `PlatformView` 使用 Hybrid Composition 托管 `android.webkit.WebView`，通过 `WebViewAssetLoader`（`https://appassets.androidplatform.net/`）加载随 APK 打包的 `editor` 与 `blog-preview` 静态资源，经 Pigeon `EditorPlatformApi` 与 Dart 通信，避免开放任意外站导航或本机文件读取。WebView 底色对齐 Native `readingSurfaceSolid`，覆盖在编辑器上方的浮层与抽屉一律停用 `BackdropFilter` 模糊，防止平台视图叠加产生渲染闪烁或黑屏。

在手机的「文档」里，从「最近」打开一篇笔记，点右上角「更多操作」选择「收藏」。返回后仍在「最近」，登记访问后这篇笔记会排到前面。切到「目录」就能在顶部找到已确认的收藏。只打开笔记也会更新[最近访问](navigation-and-history.md#收藏与最近访问)，正文和版本历史保持不变。

## 系统分享与本地文件

- **系统分享收件箱（ShareQueue）**：接收其他应用发起的 `ACTION_SEND`（纯文本 / 单图）与 `ACTION_SEND_MULTIPLE`（多图），先复制至应用私有目录 `filesDir/share-inbox` 并立即脱离临时 URI 授权。登录后弹出「收集分享内容」确认框，按账号与服务 origin 分步持久化上传检查点与 `clientOperationId` 再提交 `/api/v1/captures`，服务端回执确认后清理本地暂存；超限内容保留在本机。
  - 限制：单次最多 8 个文件、单文件 ≤ 20 MiB、总计 ≤ 50 MiB、队列上限 32 组。
- **本地文件保存**：文档附件下载、Agent 产物保存与工作区 ZIP 导出通过 Android SAF（`Intent.ACTION_CREATE_DOCUMENT`）由用户选择保存位置并写入字节流。

## 应用内检查更新

正式签名客户端在启动首帧显示后及后台切回前台时自动检查更新：确认已是最新或已处理提醒后间隔 24 小时再查，网络错误或手动检查后至少间隔 15 分钟才会在下次切前台重试。发现新版本时，工作区按版本提示一次，点击「查看更新」跳转「设置 → 通用 → 应用更新」，也可随时手动检查。

更新检查直连 GitHub 官方域名，读取 `CrxusDonts/DontsKb` 的正式非草稿 `android-vX.Y.Z` Releases，不携带工作区凭据。应用核对发布清单的版本码与签名证书指纹后，由用户确认下载 APK；下载完成并验证 SHA-256、包名、版本与签名证书后，经 `FileProvider` 拉起 Android 系统安装器（首次需授予「允许安装未知应用」权限）。

## 升级兼容性（衔接历史 Tauri 客户端）

Flutter Android 版沿用早期 Tauri Android 版（`0.1.11`，`versionCode = 1011`）的应用身份与个人签名证书，支持在已安装旧版的设备上直接覆盖升级，无需卸载重装：

- **包名（`applicationId`）**：`com.ddonts.dontskb.mobile`（Debug 构建带 `.debug` 后缀）。
- **签名证书**：沿用原有个人 Android Keystore（CI Secrets：`DONTSKB_ANDROID_KEYSTORE_BASE64`、`DONTSKB_ANDROID_KEY_ALIAS`、`DONTSKB_ANDROID_STORE_PASSWORD`、`DONTSKB_ANDROID_KEY_PASSWORD`），证书 SHA-256 为 `0e242918247006b5701c2f91ef93305d9ee7d8ae00e195ef05d937ab36a3b501`。
- **版本号与版本码**：从 [pubspec.yaml](../apps/flutter_client/pubspec.yaml) 读取语义版本 `X.Y.Z`，在 [app/build.gradle.kts](../apps/flutter_client/android/app/build.gradle.kts) 按 `major × 1000000 + minor × 1000 + patch` 计算 `versionCode`（与 `MobileUpdatePolicy` 一致）。
- **凭据隔离**：使用 `flutter_secure_storage` 独立命名空间 `dontskb.flutter.sessions.v1` 加密保存 opaque Bearer，并在 `AndroidManifest.xml` 与 `data_extraction_rules.xml` 中禁用系统自动备份与设备迁移；从历史 Tauri 版升级后需重新登录一次。

## 构建、导出与发布

工具链要求：固定版本 Flutter 3.50.1（见 `apps/flutter_client/.flutter-version`）、Node >= 22.22 与 Corepack pnpm、JDK 21+、Android SDK `platforms;android-36` 与 `build-tools;36.0.0`。最低支持 Android 10（API 29），目标 SDK 36，Release 构建执行 16 KiB ELF/ZIP 页对齐校验。

```bash
# 1. 在仓库根目录构建内嵌编辑器与博客预览产物
corepack pnpm install --frozen-lockfile
corepack pnpm --filter @dontskb/editor-host build
corepack pnpm --filter @dontskb/blog build:desktop-preview

# 2. 在 apps/flutter_client 目录安装依赖并构建
cd apps/flutter_client
flutter pub get --enforce-lockfile

# Debug 构建（com.ddonts.dontskb.mobile.debug）
node scripts/android_build.mjs --debug

# Release 签名构建与 16 KiB / 签名校验导出（需签名 Secrets 或本地配置）
node scripts/android_build.mjs
```

Release 产物输出至 `apps/flutter_client/releases/<version>/`（Git 忽略），包含 `DontsKb_<version>_arm64.apk`、`SHA256SUMS` 与 `manifest.json`。安装后应用显示为 DontsApp。旧版客户端按文件名校验更新包，因此 APK 沿用原名。

CI 发布工作流位于 [build-mobile.yml](../.github/workflows/build-mobile.yml)（仅 `workflow_dispatch` 手动触发）。启用 `signed=true` 与 `publish=true` 时完成签名编译、SHA-256 校验，并以 `android-vX.Y.Z`（`latest=false`）发布至 GitHub Releases。

## 本地验证与真机边界

```bash
cd apps/flutter_client
dart format --output=none --set-exit-if-changed lib test integration_test pigeons
flutter analyze --no-pub
flutter test --no-pub test

./android/gradlew -p android :app:testDebugUnitTest
flutter build apk --debug --target-platform android-arm64
```

> [!IMPORTANT]
> 本地 Widget 测试、Kotlin 单元测试与 arm64 APK 编译用于验证协议、布局切换与构建闭环；物理中文输入法合成、`WebView` 触控选区、折叠屏真实折痕、系统分享拉起以及从旧版 `0.1.11` 覆盖升级仍需在目标 Android 真机上完成验收。
