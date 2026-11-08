# Android 客户端

> 历史发行与旧联调记录：当前 Java 构建入口见 [移动端 README](../apps/mobile/README.md)。旧 Node Android 验收脚本已退役，历史截图不能作为本轮 Java 真机验收。

[返回文档导航](README.md)

Android 客户端位于 `apps/mobile`，使用 Tauri 2、Android WebView 和 Kotlin 原生桥接。首版随 APK 打包 React 工作区和 Tiptap 编辑器，通过原生网络层连接构建时指定的 HTTPS 知识库，默认 `https://kb.ddonts.com`。与 macOS 的远端页面加载方式不同，Android 界面更新需要安装新 APK。

当前源码版本为 `0.1.2`，Android `versionCode` 为 `1002`。源码版本与公开下载版本分别核实；更新源码不代表新 APK 已构建、安装或发布。

## 检查更新

0.1.2 起在「设置 → 通用 → 应用更新」手动检查更新，当前版本来自 Android 已安装包的信息。原生层读取 `CrxusDonts/DontsKb-desktop-releases` 的公开 Releases，筛选正式、非草稿的 `android-vX.Y.Z`，按版本码选择最新版本；不使用 macOS 的 Latest。没有有效 Android 发布、网络失败、限流或清单无效时显示错误，不能显示已是最新版本。Release 的说明按纯文本展示。

下载在原生线程完成，显示进度，可取消和重试；切换设置页面后仍可读取本进程的状态。下载上限 100 MB，清单与列表也有大小及分页限制。网络层只请求固定产物仓库及 GitHub 的 HTTPS 下载跳转，不附带知识库登录凭据。下载后验证 SHA-256、包名、版本名、递增的 versionCode，以及 APK 证书与已安装应用和发布清单一致；失败不会打开安装器。

「安装更新」通过私有缓存内的 APK 和 FileProvider 临时读取授权打开 Android 系统安装器。首次需要在系统设置允许本应用安装未知应用，返回后再次点击安装；最终由系统校验安装包并要求用户确认。参考 [Android 安装来源授权](https://developer.android.com/reference/android/content/pm/PackageManager#canRequestPackageInstalls()) 和 [FileProvider](https://developer.android.com/reference/androidx/core/content/FileProvider)。取消系统安装后可再次点击安装；进程被系统结束后需重新检查和下载。安装前再次校验文件，禁止降级或换签名覆盖。

0.1.1 及更早客户端没有此入口，需要手动安装一次 0.1.2 APK，之后使用应用内更新。

## 折叠屏与日常使用

0.1.1 默认进入收集箱；底部主入口为收集箱、Agent、知识库，搜索位于工作区顶栏。收集详情可将原始输入、来源网址和已保存备注交给 Agent，材料只加入未发送输入，不自动发起任务。收集容器宽度达到 720 CSS px 时列表与详情并排；分隔折痕时回退单栏。

Agent 是手机完整主页面，切换不会卸载背后的文章/收集列表。回车换行，显式发送；系统返回优先退出历史对话/修改预览，再返回此前工作区。未发送文字、模型、已上传素材引用和选定会话按 API origin、真实 userId/workspaceId 保存到 IndexedDB，冷启动先向 `/auth/me` 确认归属。保存失败显示重试提示；离线冷启动无法确认归属时不读取其它账号草稿。未完成上传的 File 不能跨进程恢复。

垂直分隔/遮挡折痕使用较大的连续区域；Agent 在水平半折且上下空间足够时把对话放在折痕上方、输入放在下方。键盘打开或空间不足时恢复滚动布局。旋转锁与姿态信息由系统管理，不用陀螺仪手动触发发送、切页或后台动作。

软键盘高度来自 `WindowInsetsCompat.Type.ime()`，首屏显式同步系统栏与 cutout。Android 17 边到边窗口可能保持 WebView 布局高度；Web 根据 IME 高度扣除实际遮挡，已随键盘缩小的布局视口不会重复扣除。Agent 输入与原生 dialog 避开键盘，短横屏输入工具区可滚动。参考 [Android 键盘与窗口 Insets](https://developer.android.com/develop/ui/views/layout/sw-keyboard)。

小于 600 CSS px 时使用单栏和底部「知识库 / 搜索 / 收集」；展开到不小于 600 px 时显示左侧目录和正文。布局依据实际窗口宽度，支持分屏和窗口缩放，不依赖手机型号或固定屏幕分辨率。切换布局不重建编辑器；阅读时按可见正文块恢复位置。正文、附件和 HTML 沿用现有内容契约。

Activity 使用 Android `fullUser` 方向策略：遵循系统旋转锁，允许竖屏、横屏和两个反向方向。原生桥接通过 Jetpack WindowManager 1.5.1 提供窗口宽高、显示旋转与 `FoldingFeature`；软键盘压缩 WebView 不会改变这份窗口宽高或方向。折痕包含水平/垂直边界、平展/半折姿态以及分隔/遮挡状态，坐标统一换算为 CSS dp。没有折痕信息时以窗口尺寸布局；监听只在前台 STARTED 生命周期运行。安全区合并系统栏与 display cutout，并分别传递四边间距。

Web 在 `mobile_ready` 前安装 `dontskb:mobile-window` 监听，ready 后接收完整快照；非法事件保留最后一份有效快照。同样的窗口信息复用稳定引用，避免重复触发布局。`data-mobile-orientation` 和 `--mobile-hinge-x/y/width/height` 可供布局使用；折痕坐标提供布局依据，具体页面的避让行为仍需分别验收。旋转和折叠事件不触发切页、发送或删除。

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

签名、ZIP 16 KiB 对齐验证通过后，产物导出到 `apps/mobile/releases/<version>/`，包括 arm64 APK、SHA256SUMS 和不含秘密的版本/证书摘要清单。Android 更新使用同一签名的新 APK，通过系统安装器确认；首版不自动安装。升级时同步 package.json、Cargo.toml/Cargo.lock 与 tauri.conf.json 的版本，并更新 `bundle.android.versionCode`；使用 Tauri 的语义版本公式 `major × 1000000 + minor × 1000 + patch`，因此 `0.1.1` 对应 `1001`，高于 `0.1.0` 的 `1000`。`tauri.properties` 是构建时生成的版本信息，不手改该文件。

Android 安装包发布到共用的 [DontsKb-desktop-releases](https://github.com/CrxusDonts/DontsKb-desktop-releases) 产物仓库，使用 `android-vX.Y.Z` 标签。首版下载：[Android 0.1.0](https://github.com/CrxusDonts/DontsKb-desktop-releases/releases/tag/android-v0.1.0)。Release 包含签名 APK、SHA256SUMS 与 manifest.json，不包含签名私钥或源码。

`.github/workflows/build-mobile.yml` 仅手动触发，默认生成独立 Debug Artifact。选择 `signed=true, publish=true` 才发布签名 Release；签名构建要求配置原有私钥的 GitHub Secrets，CI 不生成替代签名。目标仓库读取 `MOBILE_RELEASE_REPOSITORY`，未设置时复用 `DESKTOP_RELEASE_REPOSITORY` 和现有默认仓库；跨仓库发布复用 `DESKTOP_RELEASE_TOKEN`。先上传草稿并下载核对文件后公开，已公开版本不能覆盖。

Android Release 固定 `latest=false`：macOS 更新器仍从仓库的 Latest 读取 `latest.json`，不能让 Android Release 取代它。本次首版使用已通过本地构建与模拟器验收的 APK 直接发布；新工作流尚未运行，也未将本机签名材料上传到 GitHub Secrets。发布 APK 不推送源码或部署 Web。

CI 在构建前核对四个源码版本文件及语义版本码，发布前核对 APK manifest 的版本名、版本码、包身份和 `DONTSKB_ANDROID_CERTIFICATE_SHA256`。证书摘要默认使用首版签名证书，0.1.1 必须复用同一把原有私钥，避免无法覆盖安装的更新。该摘要是公开验证信息，签名私钥仍只通过原有专用 Secrets 提供。

## 隔离测试

```bash
corepack pnpm --filter @dontskb/web exec vitest run tests/unit/platform tests/unit/features/captures/capture-composer.test.tsx
corepack pnpm --filter @dontskb/web check
corepack pnpm --filter @dontskb/mobile mobile:check
corepack pnpm --filter @dontskb/mobile mobile:test
node --test tests/tooling/mobile-release.test.mjs tests/tooling/dockerfile-workspace-dependencies.test.mjs
# 启动 Web fixture 后，运行真实浏览器布局测试，不连接业务数据库
E2E_BASE_URL=http://127.0.0.1:5183 corepack pnpm --filter @dontskb/web exec playwright test tests/e2e/mobile-foldable.spec.ts
E2E_BASE_URL=http://127.0.0.1:5183 E2E_BROWSER=all corepack pnpm --filter @dontskb/web exec playwright test tests/e2e/mobile-agent-navigation.spec.ts
```

Android 原生 instrumentation 测试位于 `apps/mobile/src-tauri/gen/android/app/src/androidTest/`，验证真实 Keystore、分享重复接收、账号归属和 URI 失效后的文件副本。完整业务验收使用专用 `TEST_DATABASE_URL` 和独立测试账号；不能读取或清空日常数据库。调试测试仅通过 `adb reverse` 访问 `127.0.0.1:30380`，需显式使用 `tauri.local.conf.json`；Release 二进制拒绝 HTTP 服务地址。

`MobileUpdateTest` 验证 Android 发布筛选、清单/损坏文件/签名/降级拒绝、下载取消与错误状态，并实际交给系统安装器。调试包包含原生符号而超过 100 MB，测试使用 `node apps/mobile/scripts/updater-test-fixture.mjs` 输出的精简调试 APK；该脚本保留可执行内容，只移除调试符号并使用本机默认 debug key 重新签名，不接触正式签名材料。先构建并安装 `.debug` 和 AndroidTest APK，再将测试包推入专用模拟器：

```bash
fixture=$(node apps/mobile/scripts/updater-test-fixture.mjs)
adb -s emulator-5580 push "$fixture" /data/local/tmp/dontskb-update-fixture.apk
adb -s emulator-5580 shell appops set com.ddonts.dontskb.mobile.debug REQUEST_INSTALL_PACKAGES allow
adb -s emulator-5580 shell am instrument -w -e updateFixture /data/local/tmp/dontskb-update-fixture.apk -e class com.ddonts.dontskb.mobile.MobileUpdateTest com.ddonts.dontskb.mobile.debug.test/androidx.test.runner.AndroidJUnitRunner
ANDROID_TEST_CONFIG=/private/path/android-test.json corepack pnpm --filter @dontskb/api exec tsx ../web/tests/android/android-update.ts
```

原生 instrumentation 与 WebView 验收应串行执行，前者结束会关闭目标进程。`android-update.ts` 通过真实 WebView 设置按钮请求公开更新仓库并保存当前版本证据，不模拟 GitHub 响应；合成的更高版本、下载和安装器校验属于独立原生测试证据。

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

`apps/web/tests/android/android-mobile-navigation.ts` 在同一个隔离模拟器上验证初始 Insets、主入口、Agent 草稿恢复、四方向窗口、旋转锁、模拟器加速度自动旋转与 IME 实际遮挡边界。它与 `android-smoke.ts` 都会临时改变设备窗口/键盘状态，应串行运行并使用相同专用配置：

```bash
ANDROID_TEST_CONFIG=/private/tmp/dontskb-android-e2e/config.json corepack pnpm --filter @dontskb/api exec tsx ../web/tests/android/android-mobile-navigation.ts
```

`ANDROID_TEST_SERIAL` 默认 `emulator-5580`；`ANDROID_TEST_RESET=1` 仅允许清空模拟器上的 `.debug` 应用测试数据。`ANDROID_TEST_UPGRADE_APK` 可指定同一调试包身份和签名的更高版本 APK，脚本在离线草稿落盘、强制停止后覆盖安装并验证恢复。正式签名包的覆盖安装另行验证。测试会临时启用模拟器软键盘显示并还原原设置；中文字符由自动化插入，不能等同真实中文输入法组合输入。

Android WebView 自动化关闭 trace/HAR，API 测试使用共享凭据安全客户端。设备验证结果见实施计划的持续记录。模拟器与自动化不能替代小米折叠屏真机、真实中文输入法和人工写作体验验收。

0.1.1 本轮验收限定模拟器，暂不接入真机。窗口解析单测、浏览器模拟折痕、模拟器实际旋转/折叠姿态属于不同证据；只有真实发生并取得结果的检查才记为通过。历史 0.1.0 的折叠宽度截图也不能证明 0.1.1 的 Jetpack 半折事件或四方向旋转已验收。单测命令为 `corepack pnpm --filter @dontskb/web exec vitest run tests/unit/platform/mobile-window.test.ts`。

原生 Rust 检查使用 `mobile:check` / `mobile:test`，与 desktop 的专用检查命令一致；通用生产 CI 验证共享 Web 与业务包，Android 构建在独立工作流执行，避免为服务器部署引入 Android/GTK 工具链。

这两个 Rust 命令默认检查当前宿主 target，需要宿主平台的 Tauri 编译依赖；Ubuntu 宿主检查仍需要 GTK/WebKit。它们不注册为通用 `check/test`，也不在生产 CI 执行。独立 Android 工作流通过实际 APK 构建验证 Android target，并检查共享 Web 类型和相关单测。
