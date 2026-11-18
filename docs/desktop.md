# macOS 桌面端

[返回文档导航](README.md)

DontsKb 桌面端使用 Tauri 2 与系统 WKWebView，启动时加载配置服务的远端 Web 页面，复用 React 工作区、Tiptap 编辑器和公开 HTTP API。壳内仅包含启动、失败重试和客户端更新页面。最低 macOS **14.4**（Safari 17.4）。本机先验证 Apple Silicon；手动 CI 构建 Universal 包兼容 Intel，但 Intel 真机仍需验收。

## 开发与构建

前提：仓库固定的 Node/pnpm、Rust 1.97.1（Cargo.lock 固定依赖）、已完成首次初始化的 Xcode。若 Xcode 提示未接受许可，由使用者在终端运行 `sudo xcodebuild -license` 阅读接受，再运行 `sudo xcodebuild -runFirstLaunch`。编译不修改系统开发者目录。

```bash
corepack pnpm install --frozen-lockfile
# 连接已有 HTTPS 服务；默认 https://kb.ddonts.com
corepack pnpm desktop:dev
# 构建本机架构的 .app 与 .dmg
corepack pnpm desktop:build
# Rust 检查与测试（仅 macOS）
corepack pnpm --filter @dontskb/desktop desktop:check
corepack pnpm --filter @dontskb/desktop desktop:test
# 真实浏览器验证发行/开发 CSP 能读取原生下载所需的 Blob（不连接业务数据库）
E2E_BROWSER=all corepack pnpm --filter @dontskb/web exec playwright test tests/e2e/desktop-csp.spec.ts
```

产物在 `apps/desktop/src-tauri/target/release/bundle/`。默认构建不含 Developer ID 签名或 Apple 公证；不能把它称作可公开分发的正式安装包。本地开发也可以 `corepack pnpm --filter @dontskb/desktop exec tauri build --debug --bundles app`，输出到 `target/debug/bundle/macos/DontsKb.app`。

若 DMG 构建在 Finder 外观设置阶段报 `AppleEvent 已超时 (-1712)`，可运行 `CI=true corepack pnpm --filter @dontskb/desktop exec tauri build --ci`，跳过 Finder 图标排版。应用内容与签名要求不变。

服务地址在**构建时**指定，不支持运行中切换；必须是没有路径、查询、用户信息的 HTTPS origin：

```bash
DONTSKB_DESKTOP_API_ORIGIN=https://notes.example.com corepack pnpm desktop:build
```

### 连接本地开发服务

先按[开发指南](development.md)启动已有 PostgreSQL/MinIO 和 API。桌面开发不需要重新初始化数据库，不应重建现有卷。

```bash
corepack pnpm dev:infra
corepack pnpm dev
# 另一个终端：单独的 DontsKb Dev 身份和数据目录
corepack pnpm desktop:local
# 可启动的本地调试 app
corepack pnpm --filter @dontskb/desktop desktop:local:build
```

本地配置只允许 Debug 二进制连接 `http://localhost:3000` 的 API，远端页面加载 `http://localhost:5173`，附件使用 `localhost/127.0.0.1:59020` 的 MinIO。启动壳开发服务单独占用 `1420` 端口。原生桥接权限按构建时服务 origin 动态注册；本地壳不具有钥匙串或文件保存权限，Release 二进制拒绝 HTTP API。不要把开发配置用于公开发布。登录页显示所连接的服务地址，线上账号和本地账号独立。

## 日常行为

- 应用界面随 Web 部署更新；下次启动或重新加载获取新页面。已打开的编辑会话不会自动刷新。业务请求继续通过原生 HTTP 插件，不依赖服务器放宽 CORS。
- 只有配置 origin 的页面可调用工作区原生桥接。浏览器与桌面使用同一份 Web 构建，以 Tauri 运行时识别环境；桥接版本当前为 `1`，不兼容时显示升级提示。
- 旧资源缺失时显示重新加载入口，确认前经过既有草稿保存、上传和离开守卫；取消或失败保持当前页面。
- 从包内页面改为远端 origin 后，本次不迁移旧页面的 IndexedDB 草稿或 localStorage。后续草稿保存在远端页面 origin 下，刷新凭据继续按 API origin 存入钥匙串。
- Bearer JWT 只驻留内存。刷新凭据以服务 origin 隔离存入 macOS Keychain；拒绝钥匙串访问会显示错误，不回退 localStorage。退出删除失败可点击“重试退出”。
- 原生 HTTP 插件关闭 Cookie jar；所有请求禁止跟随重定向；非 API origin 不附带应用 Authorization。
- 单实例、单窗口；原生菜单支持剪切/复制/粘贴/撤销/重做。Cmd+Shift+Space 唤起窗口并打开收集入口；快捷键冲突时仍可从“窗口 → 快速收集”进入。
- 窗口关闭和 Cmd+Q 等待现有编辑/上传离开保护；等待期间冻结输入，取消或失败恢复编辑。此保护不等同于处理系统强制结束进程。
- 导出与附件下载打开 macOS 保存对话框，取消不会报告下载成功；外部 HTTP(S) 链接交默认浏览器。 同源的新窗口链接通过 Web 保存与离开守卫在当前工作区跳转，不另开原生窗口。 文档跳转在检查保存守卫期间冻结输入，其他页面沿用路由离开保护；路由拒绝跳转后可继续编辑和退出。opener 插件的自动点击脚本关闭，由应用的导航与新窗口回调处理链接，避免远端页面调用未授予的插件命令。
- 草稿按服务器隔离；收集草稿还沿用账号/工作区归属。正式页面须通过服务器权限检查后才能读入其草稿。

## 离线边界

已打开的正文在网络中断时仍可写入本机草稿；服务器保存失败不能报告“已同步”。恢复网络后沿用 revision 冲突检查与草稿恢复，不自动覆盖冲突版本。

**不支持完整离线冷启动知识库**：退出后断网重新打开时，需要联网加载远端页面、恢复登录，才能恢复本地草稿。启动页面未完成桥接连接时，30 秒后回到本地失败页，可重试和检查客户端更新；桥接已连接后不会用超时跳转打断钥匙串授权或编辑。首次访问页面、搜索、附件下载和服务器 Agent 均依赖网络。不能把 IndexedDB 草稿宣传成完整双向同步。

## Web 发布与缓存

桌面端与浏览器访问同一份线上页面，页面 HTTPS origin 与 API origin 相同；本地 Debug 例外为 Web `5173`、API `3000`。Caddy 对入口 HTML、SPA 路由和 HTML 预览宿主返回 `Cache-Control: no-cache`，允许重新验证；带内容哈希的 `/assets/` 返回一年 `immutable` 缓存，缺失资源保持 404。Web 发布不替换已打开的编辑会话。

线上工作区响应提供允许同源 HTML 预览、Blob worker 和原生 IPC 的 CSP。沙箱 HTML 宿主沿用自身更严格的 meta CSP，不套工作区的脚本策略。壳使用 Tauri 的本地 CSP，远端页面使用服务器 CSP。

macOS 的原生导航回调也检查 iframe 导航，因此额外允许 HTML 运行时的 `about:srcdoc` 及其片段锚点；该地址不属于可信工作区，也不获得原生命令权限。HTML 仍使用双层 `allow-scripts` 沙箱与自身 CSP，不能访问父页面或跳转到网络页面。

Web UI、编辑器和业务逻辑迭代部署 Web 即可；Rust、原生插件、权限、启动壳或桥接协议变更仍需发布客户端包。现有签名更新机制继续负责原生版本升级。

## 签名、公证与更新

正式发布由 `.github/workflows/release-desktop.yml` 执行；自 `desktop-v0.1.2` 起，发布流水线使用 Team `Q2K3CAKGG2` 的 `Developer ID Application` 证书签名、开启 Hardened Runtime，并经 Apple 公证服务验证及 `xcrun stapler` 钉入离线票据（`DontsKb.app` 与 `.dmg` 均钉票），同时保留 Tauri 更新签名。发布由匹配版本的 `desktop-vX.Y.Z` 标签触发（手动触发也须选择同一标签），先在公开仓库 [DontsKb-desktop-releases](https://github.com/CrxusDonts/DontsKb-desktop-releases) 创建草稿 Release，上传全部资产与 `SHA256SUMS` 并校验后才公开为 Latest；已公开的版本禁止覆盖，失败的草稿可重跑补齐。

`.github/workflows/build-desktop.yml` 仅支持手动触发，默认生成 30 天 Artifact，不发布 Release 或部署服务；`signed=true` 走与正式发布相同的签名与公证流程，同时保留 `unsigned` 与 `updates=true, signed=false`（ad-hoc + Tauri 更新签名）分支供无证书环境验证。

签名、公证与发布依赖以下 GitHub Secrets：

- `APPLE_CERTIFICATE`：Developer ID Application 证书（Team `Q2K3CAKGG2`）的 base64 `.p12`；`APPLE_CERTIFICATE_PASSWORD`、`APPLE_SIGNING_IDENTITY`。
- `APPLE_ID`、`APPLE_PASSWORD`（App 专用密码）、`APPLE_TEAM_ID`：Apple 公证凭据。
- `TAURI_SIGNING_PRIVATE_KEY`、可选的 `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`：Tauri 更新签名密钥。
- `DESKTOP_RELEASE_TOKEN`：仅能访问发布仓库、具有 Contents 读写权限的 fine-grained PAT（原仓库默认 `GITHUB_TOKEN` 不能跨仓库写入）。

Variables：`DESKTOP_RELEASE_REPOSITORY`、`DONTSKB_DESKTOP_API_ORIGIN`（可选）、`DONTSKB_DESKTOP_UPDATE_URL`、`DONTSKB_DESKTOP_UPDATE_PUBLIC_KEY`。默认更新清单地址为上述公开仓库的 `releases/latest/download/latest.json`，后两个必须配套且私钥不能进入客户端。

“检查更新”使用原生插件校验签名，提示确认后下载和安装，退出重新打开生效；缺少端点或公钥的本地构建只提示本地版本。正式流水线额外验证公证票据与 Gatekeeper 评估，生成 `DontsKb-universal.zip`、`.dmg`、更新 `.tar.gz`/签名、`latest.json` 与 `SHA256SUMS`。

参考：[Tauri macOS 签名](https://v2.tauri.app/distribute/sign/macos/)、[更新清单与签名](https://v2.tauri.app/plugin/updater/)。

## 验证

```bash
corepack pnpm --filter @dontskb/web exec vitest run tests/unit/platform tests/unit/features/auth
corepack pnpm --filter @dontskb/web check
corepack pnpm --filter @dontskb/web build
corepack pnpm --filter @dontskb/desktop shell:check
corepack pnpm --filter @dontskb/desktop shell:build
node --test apps/desktop/scripts/shell-artifact.test.mjs tests/tooling/web-remote-serving.test.mjs
# 现有在线服务也可做响应检查（只读）
node apps/desktop/scripts/remote-serving-smoke.mjs https://kb.ddonts.com
corepack pnpm --filter @dontskb/desktop desktop:test
# 独立 Vite 夹具，不连接数据库或生产账号
corepack pnpm --filter @dontskb/web exec vite --host 127.0.0.1 --port 5194 --strictPort
# 另一终端
E2E_LAYOUT_FIXTURE=true E2E_BASE_URL=http://127.0.0.1:5194 E2E_BROWSER=all corepack pnpm --filter @dontskb/web exec playwright test tests/e2e/departure-fixture.spec.ts --grep 'desktop|reload|resource'
```

浏览器夹具覆盖退出取消、草稿写入故障、断网本地持久化和等待检查点时冻结输入；它不能替代真实 WKWebView、Keychain、中文物理输入法、Intel 真机或签名更新验收。人工验收应覆盖：登录/重启恢复、中文输入与选区、粘贴/拖入附件、断网编辑、退出恢复、冲突提示、下载取消、快捷键以及更新失败保留当前版本。

本次远端加载实现与验证见[远端 Web 验收](superpowers/reports/2026-10-11-desktop-remote-web.md)。

此前结果和限制见[桌面端后续验收](superpowers/reports/2026-09-19-macos-desktop-acceptance.md)。

搜狗组合输入的根因、修复和验证边界见[macOS 输入法修复记录](superpowers/reports/2026-09-19-macos-ime.md)。

## 无 Apple 证书的本地与 ad-hoc 构建

在无 Apple 证书的环境下，本地或 `.github/workflows/build-desktop.yml`（`updates=true, signed=false`）仍可使用 ad-hoc 应用签名和独立的 Tauri 更新签名。前者不是 Developer ID，也不提供 Apple 公证；从互联网下载的安装包仍可能需要用户在 macOS 中手动允许打开。后者用于验证更新包来源。不要关闭 Gatekeeper，也不要把更新签名描述成 Apple 公证。

当前发布目标是公开的 [DontsKb-desktop-releases](https://github.com/CrxusDonts/DontsKb-desktop-releases)，只放安装包、签名、校验和与更新清单，源码留在原仓库。

Android APK 也发布到同一产物仓库，使用独立的 `android-vX.Y.Z` 标签。Android Release 必须设置 `latest=false`，保留 macOS 的 Latest 和上述 `latest.json` 下载入口。

- 更新密钥用 `corepack pnpm --filter @dontskb/desktop exec tauri signer generate --ci -w /安全目录/desktop-updater.key` 生成。私钥需离线备份，不要提交到任何仓库，也不要覆盖现有密钥。客户端和构建工具均使用配对公钥。
- Universal 更新包在清单中同时登记 `darwin-aarch64` 和 `darwin-x86_64`，两者指向同一个 Universal 归档。生成命令为 `node apps/desktop/scripts/update-manifest.mjs BUNDLE_DIRECTORY HTTPS_DOWNLOAD_DIRECTORY [NOTES_FILE]`。

启用更新的构建在启动后安静检查一次；有新版本时提示从菜单检查更新，无新版本或后台网络失败不弹窗。手动检查会展示版本和更新说明，确认后下载，显示百分比并校验签名。安装成功后可选择保存草稿并重启，重启复用退出守卫；用户取消保存、保存失败或上传未完成时保持应用打开。下载/安装期间拒绝最终退出，避免中断替换应用。选择稍后时，正常退出并重新打开即可生效。

本地开发配置默认未内嵌更新源和公钥，保持不参与正式更新。要启用更新的第一版仍需手动安装。验收必须使用两个不同版本实际升级，并检查新进程版本、草稿恢复与钥匙串登录；仅生成 `.tar.gz.sig` 或发布标签不代表端到端验收通过。ad-hoc 更新后的钥匙串访问可能再次提示授权，不能承诺与稳定 Developer ID 签名相同的免提示体验。
