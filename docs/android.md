# Android 客户端

[返回文档导航](README.md)

Android 客户端位于 `apps/mobile`，使用 Tauri 2、Android WebView 和 Kotlin 原生桥接。首版随 APK 打包 React 工作区和 Tiptap 编辑器，通过原生网络层连接构建时指定的 HTTPS 知识库，默认 `https://kb.ddonts.com`。与 macOS 的远端页面加载方式不同，Android 界面更新需要安装新 APK。

## 折叠屏与日常使用

小于 600 CSS px 时使用单栏和底部「知识库 / 搜索 / 收集」；展开到不小于 600 px 时显示左侧目录和正文。布局依据实际窗口宽度，支持分屏和窗口缩放，不依赖手机型号或固定屏幕分辨率。切换布局不重建编辑器；阅读时按可见正文块恢复位置。正文、附件和 HTML 沿用现有内容契约。

从其他应用分享的文字、链接、图片先保存在应用私有目录。打开应用并登录后，确认保存到当前知识库才上传与提交。在收集箱点击「待提交分享」可重新打开暂存内容。分享最多 8 个文件，每个文件不超过 20 MiB，总计不超过 50 MiB，最多 32 组待提交分享。服务端收集正文长度限制仍适用，超过限制的原文保留在本机。

分享上传进度和完整提交请求先持久化，未知提交结果重放同一个操作，不创建重复卡片。队列按服务和账号/工作区绑定，确认成功后才清理对应原始文件。原生刷新凭据由 Android Keystore 管理的 AES-GCM 密钥加密，密文存入应用私有存储；不回退到 localStorage。Bearer JWT 只驻留内存，跨 origin 附件请求不附带应用鉴权，网络请求拒绝重定向。

编辑和快捷收集持续保护本机草稿。服务器保存失败不能表示已同步；恢复仍使用 revision 冲突检查。完整离线知识库、离线搜索与自动多端合并不在首版范围。Android 自动备份关闭，以免把刷新凭据密文和私有分享复制到其他设备。

## 构建与签名

工具链：仓库 Node/pnpm、Rust 1.97.1、JDK 17、Android SDK 36 / Build Tools 36.0.0、NDK 27.2.12479018、Rust `aarch64-linux-android` target。最低 Android 10（API 29）；Android 17（API 37）是此次目标测试环境。Rust 库与 APK 按 16 KiB 内存页对齐。

仓库中包含 Android 工程，不需要重复运行 `tauri android init`。首次初始化仅用于创建工程，可能重建生成模板；原生桥接和 Gradle 配置应通过源码维护。

```bash
corepack pnpm install --frozen-lockfile
# Debug 使用独立的 .debug 应用身份
corepack pnpm --filter @dontskb/mobile mobile:build:debug
# Release 自动复用已有私有签名材料
corepack pnpm --filter @dontskb/mobile mobile:build
```

构建脚本在 macOS 优先使用已安装的 Homebrew JDK 17；可通过 `DONTSKB_ANDROID_JAVA_HOME` 指定其他 JDK 17 路径。SDK/NDK 使用 `ANDROID_HOME`、`NDK_HOME`；若默认 SDK 缺少固定 NDK 且本机标准 SDK 已安装该版本，则选择标准 SDK。脚本只调整子进程环境，不修改系统配置或 `.env`。

首次本地 Release 构建生成专用签名材料，保存在 `~/.local/share/dontskb-mobile/signing/`，不进入仓库。后续必须保留并备份该目录，不能每次生成新密钥，否则 Android 无法覆盖升级。也可通过四个环境变量提供已有签名材料：`DONTSKB_ANDROID_KEYSTORE`、`DONTSKB_ANDROID_KEY_ALIAS`、`DONTSKB_ANDROID_STORE_PASSWORD`、`DONTSKB_ANDROID_KEY_PASSWORD`。不要把密码放在命令行或提交文件中。

签名、ZIP 16 KiB 对齐验证通过后，产物导出到 `apps/mobile/releases/<version>/`，包括 arm64 APK、SHA256SUMS 和不含秘密的版本/证书摘要清单。Android 更新使用同一签名的新 APK，通过系统安装器确认；首版不自动安装。`versionCode` 由 Tauri 根据语义版本生成，升级时同步 package.json、Cargo.toml/Cargo.lock 与 tauri.conf.json 的版本。

Android 安装包发布到共用的 [DontsKb-desktop-releases](https://github.com/CrxusDonts/DontsKb-desktop-releases) 产物仓库，使用 `android-vX.Y.Z` 标签。首版下载：[Android 0.1.0](https://github.com/CrxusDonts/DontsKb-desktop-releases/releases/tag/android-v0.1.0)。Release 包含签名 APK、SHA256SUMS 与 manifest.json，不包含签名私钥或源码。

`.github/workflows/build-mobile.yml` 仅手动触发，默认生成独立 Debug Artifact。选择 `signed=true, publish=true` 才发布签名 Release；签名构建要求配置原有私钥的 GitHub Secrets，CI 不生成替代签名。目标仓库读取 `MOBILE_RELEASE_REPOSITORY`，未设置时复用 `DESKTOP_RELEASE_REPOSITORY` 和现有默认仓库；跨仓库发布复用 `DESKTOP_RELEASE_TOKEN`。先上传草稿并下载核对文件后公开，已公开版本不能覆盖。

Android Release 固定 `latest=false`：macOS 更新器仍从仓库的 Latest 读取 `latest.json`，不能让 Android Release 取代它。本次首版使用已通过本地构建与模拟器验收的 APK 直接发布；新工作流尚未运行，也未将本机签名材料上传到 GitHub Secrets。发布 APK 不推送源码或部署 Web。

CI 发布前核对 `DONTSKB_ANDROID_CERTIFICATE_SHA256`，默认使用首版签名证书摘要，避免误用另一把密钥发布无法覆盖安装的更新。该摘要是公开验证信息，签名私钥仍只通过原有专用 Secrets 提供。

## 隔离测试

```bash
corepack pnpm --filter @dontskb/web exec vitest run tests/unit/platform tests/unit/features/captures/capture-composer.test.tsx
corepack pnpm --filter @dontskb/web check
corepack pnpm --filter @dontskb/mobile mobile:check
# 启动 Web fixture 后，运行真实浏览器布局测试，不连接业务数据库
E2E_BASE_URL=http://127.0.0.1:5183 corepack pnpm --filter @dontskb/web exec playwright test tests/e2e/mobile-foldable.spec.ts
```

Android 原生 instrumentation 测试位于 `apps/mobile/src-tauri/gen/android/app/src/androidTest/`，验证真实 Keystore、分享重复接收、账号归属和 URI 失效后的文件副本。完整业务验收使用专用 `TEST_DATABASE_URL` 和独立测试账号；不能读取或清空日常数据库。调试测试仅通过 `adb reverse` 访问 `127.0.0.1:30380`，需显式使用 `tauri.local.conf.json`；Release 二进制拒绝 HTTP 服务地址。

业务验收脚本位于 `apps/web/tests/android/android-smoke.ts`。`ANDROID_TEST_CONFIG` 指向仓库外、权限为 600 的 JSON 文件，包含专用 `TEST_DATABASE_URL`、固定测试 `APP_ORIGIN=http://127.0.0.1:30380` 及测试账号 `E2E_EMAIL` / `E2E_PASSWORD`。先初始化专用数据库和账号、启动对应 API，准备 API 37 的 arm64 模拟器并安装本地调试 APK 和 AndroidTest APK。AndroidTest 中独立的分享发送 Activity 只用于真实跨应用图片授权验证，不进入交付 APK。

```bash
DONTSKB_MOBILE_API_ORIGIN=http://127.0.0.1:30380 corepack pnpm --filter @dontskb/mobile mobile:build:debug --config src-tauri/tauri.local.conf.json
# 独立 Gradle 命令需设置 JDK 17 / 同一 SDK，并取消冲突的 ANDROID_SDK_ROOT
# 以下命令在仓库根目录执行，复用刚完成的 native 构建
apps/mobile/src-tauri/gen/android/gradlew -p apps/mobile/src-tauri/gen/android :app:assembleUniversalDebugAndroidTest -x :app:rustBuildArm64Debug -x :app:rustBuildUniversalDebug
adb -s emulator-5580 install -r apps/mobile/src-tauri/gen/android/app/build/outputs/apk/universal/debug/app-universal-debug.apk
adb -s emulator-5580 install -r apps/mobile/src-tauri/gen/android/app/build/outputs/apk/androidTest/universal/debug/app-universal-debug-androidTest.apk
adb -s emulator-5580 reverse tcp:30380 tcp:30380
ANDROID_TEST_RESET=1 ANDROID_TEST_CONFIG=/private/path/android-test.json corepack pnpm --filter @dontskb/api exec tsx ../web/tests/android/android-smoke.ts
```

`ANDROID_TEST_SERIAL` 默认 `emulator-5580`；`ANDROID_TEST_RESET=1` 仅允许清空模拟器上的 `.debug` 应用测试数据。`ANDROID_TEST_UPGRADE_APK` 可指定同一调试包身份和签名的更高版本 APK，脚本在离线草稿落盘、强制停止后覆盖安装并验证恢复。正式签名包的覆盖安装另行验证。测试会临时启用模拟器软键盘显示并还原原设置；中文字符由自动化插入，不能等同真实中文输入法组合输入。

Android WebView 自动化关闭 trace/HAR，API 测试使用共享凭据安全客户端。设备验证结果见实施计划的持续记录。模拟器与自动化不能替代小米折叠屏真机、真实中文输入法和人工写作体验验收。

原生 Rust 检查使用 `mobile:check` / `mobile:test`，与 desktop 的专用检查命令一致；通用生产 CI 验证共享 Web 与业务包，Android 构建在独立工作流执行，避免为服务器部署引入 Android/GTK 工具链。
