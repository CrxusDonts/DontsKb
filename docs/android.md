# Android 客户端

[返回文档导航](README.md) · [Flutter 客户端说明](../apps/flutter_client/README.md)

Android 客户端现已并入统一 Flutter 客户端 [apps/flutter_client](../apps/flutter_client/README.md)，复用全部 Dart 工作区页面、Warm Editorial 界面规范、`apps/editor-host` 块编辑器与 Java API 客户端；Android 原生工程位于 [apps/flutter_client/android](../apps/flutter_client/android)。构建时通过 `--dart-define=DONTSKB_API_ORIGIN=https://kb.example.com` 指定 HTTPS Java 服务地址（Debug 本地联调可用回环 HTTP 地址，Release 仅允许 HTTPS）。

## 升级兼容性（衔接原 Tauri 客户端）

Flutter Android 版本沿用原 Tauri 客户端的应用身份与个人签名证书，支持在已安装 `0.1.11`（`versionCode = 1011`）的设备上直接覆盖升级，无需卸载重装：

- **包名（applicationId）**：`com.ddonts.dontskb.mobile`（Debug 构建带 `.debug` 后缀）。
- **签名证书**：继续使用原有个人 Android Keystore（CI Secrets：`DONTSKB_ANDROID_KEYSTORE_BASE64`、`DONTSKB_ANDROID_KEY_ALIAS`、`DONTSKB_ANDROID_STORE_PASSWORD`、`DONTSKB_ANDROID_KEY_PASSWORD`），证书 SHA-256 为 `0e242918247006b5701c2f91ef93305d9ee7d8ae00e195ef05d937ab36a3b501`。
- **版本号与版本码**：从 [pubspec.yaml](../apps/flutter_client/pubspec.yaml) 读取语义版本 `X.Y.Z`（例如 `0.2.10`），在 [app/build.gradle.kts](../apps/flutter_client/android/app/build.gradle.kts) 中按 `major × 1000000 + minor × 1000 + patch` 计算 `versionCode`（`0.2.10` 对应 `2010`，严格高于 `1011`），与应用内更新策略 `MobileUpdatePolicy` 一致。
- **凭据隔离**：使用 `flutter_secure_storage` 的独立命名空间 `dontskb.flutter.sessions.v1` 加密存储 opaque Bearer，并在 `AndroidManifest.xml` 与 `data_extraction_rules.xml` 中关闭系统自动备份与设备迁移；从 Tauri 升级后需重新登录一次。

## 手机与折叠屏适配

- **响应式布局**：窗口宽度低于 `680 dp` 时切换单栏移动工作区，使用底部主导航栏（`知识库 / 收集箱 / Agent / 博客 / 设置`）及左侧滑出抽屉承载目录/筛选项/会话列表；软键盘弹出时自动收起底部导航条以留出输入空间。
- **折叠屏支持**：展开宽度达到 `680 dp` 时恢复多栏分栏布局，并通过 `MediaQuery.displayFeaturesOf` 感知竖直折叠铰链边界以约束分栏；Activity 启用 edge-to-edge、`adjustResize` 与 `fullUser` 旋转策略，遵循系统旋转锁。
- **内嵌编辑器与预览宿主**：Android `PlatformView` 采用 Hybrid Composition 托管 `android.webkit.WebView`，通过 `WebViewAssetLoader`（`https://appassets.androidplatform.net/`）安全加载随 APK 打包的 `editor` 与 `blog-preview` 静态资源并复用 Pigeon `EditorPlatformApi` 契约，禁止任意站点导航与文件读写。

## 系统分享与本地文件

- **系统分享收件箱（ShareQueue）**：接收其他应用发起的 `ACTION_SEND`（纯文本 / 单图）与 `ACTION_SEND_MULTIPLE`（多图），先复制到应用私有目录 `filesDir/share-inbox` 并立即脱离临时授权。登录后弹出「收集分享内容」确认框，按账号与服务 origin 分步持久化上传检查点与 `clientOperationId` 再调用 `/api/v1/captures`，提交确认后清理本地暂存；超过长度或大小限制的内容保留在本机。
  - 限制：单次最多 8 个文件、单文件 ≤ 20 MiB、总计 ≤ 50 MiB、队列上限 32 组。
- **本地文件保存**：文档附件下载、Agent 产物保存与工作区 ZIP 导出通过 Android SAF（`Intent.ACTION_CREATE_DOCUMENT`）由用户选择保存位置并写入字节流。

## 应用内检查更新

正式签名客户端在启动并显示界面后、从后台回到前台时自动检查。确认已是最新版本或已处理版本提醒后，间隔 24 小时再查。遇到网络错误或手动更新操作时，可在至少 15 分钟后的下一次前台检查重试。发现新版本后，登录工作区即可看到每个版本一次的提醒，点击「查看更新」会打开「设置 → 通用 → 应用更新」。

也可随时在该页面手动检查。更新请求直连 GitHub 官方域名，读取 `CrxusDonts/DontsKb` 的正式非草稿 `android-vX.Y.Z` Releases，请求不携带知识库凭据。自动检查会读取发布清单，并与已安装应用核对版本码及清单声明的签名证书指纹。由用户在设置页选择下载及安装，APK 通过 SHA-256、包名、版本、签名证书校验后，应用通过 `FileProvider` 打开 Android 系统安装器。首次安装需授权「允许安装未知应用」。

## 构建、导出与发布

工具链要求：仓库固定的 Flutter 3.50.1（`.flutter-version`）、Node >= 22.22 与 Corepack pnpm、JDK 21+、Android SDK `platforms;android-36` 与 `build-tools;36.0.0`。最低支持 Android 10（API 29），目标 SDK 36，Release 构建启用 16 KiB ELF/ZIP 页对齐校验。

```bash
# 1. 在仓库根目录构建内嵌编辑器与博客预览产物
corepack pnpm install --frozen-lockfile
corepack pnpm --filter @dontskb/editor-host build
corepack pnpm --filter @dontskb/blog build:desktop-preview

# 2. 进入 Flutter 客户端拉取依赖并构建
cd apps/flutter_client
flutter pub get --enforce-lockfile

# Debug 构建（com.ddonts.dontskb.mobile.debug）
node scripts/android_build.mjs --debug

# Release 签名构建与 16 KiB/签名核验导出（需配置 DONTSKB_ANDROID_KEYSTORE* 或本地签名配置）
node scripts/android_build.mjs
```

Release 产物导出至 `apps/flutter_client/releases/<version>/`（已加入 `.gitignore`），包含 `DontsKb_<version>_arm64.apk`、`SHA256SUMS` 与 `manifest.json`。

CI 发布工作流位于 [.github/workflows/build-mobile.yml](../.github/workflows/build-mobile.yml)（仅 `workflow_dispatch` 手动触发，遵循仓库约定不在 CI 中运行测试）。启用 `signed=true, publish=true` 时，使用仓库现有签名 Secrets 构建并校验 arm64 APK，上传为草稿 Release 校验下载哈希后再公开为 `android-vX.Y.Z`（`latest=false`）。

## 本地验证与真机边界

```bash
# Flutter 静态检查与单元测试
dart format --output=none --set-exit-if-changed lib test integration_test pigeons
flutter analyze --no-pub
flutter test --no-pub test

# Android 原生单元校验与真实 arm64 APK 编译
./android/gradlew -p android :app:testDebugUnitTest
flutter build apk --debug --target-platform android-arm64
```

> **真机验收边界**：本地 Widget 测试、Kotlin 单元测试与 arm64 APK 编译可验证协议、布局切换与原生构建闭环；物理中文输入法合成、`WebView` 触控选区、折叠屏真实折痕、系统分享拉起以及从旧 Tauri `0.1.11` 覆盖升级仍需在目标 Android 设备上完成签名实机验收。
