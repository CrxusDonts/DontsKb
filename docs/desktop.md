# macOS 桌面端

[返回文档导航](README.md)

DontsKb 桌面端使用 Tauri 2 与系统 WKWebView，复用 Web 的 React 工作区、Tiptap 编辑器和公开 HTTP API。最低 macOS **14.4**（Safari 17.4）。本机先验证 Apple Silicon；手动 CI 构建 Universal 包兼容 Intel，但 Intel 真机仍需验收。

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

本地配置只允许 Debug 二进制连接 `http://localhost:3000` 的 API，以及 `localhost/127.0.0.1:59020` 的 MinIO。`tauri.local.conf.json` 显式选择 `local-development` capability；正式配置不选择它，Release 二进制也拒绝 HTTP API。不要把开发配置用于公开发布。登录页显示所连接的服务地址，线上账号和本地账号独立。

## 日常行为

- 应用界面随包发布；业务请求通过原生 HTTP 插件，不依赖服务器放宽 CORS。
- Bearer JWT 只驻留内存。刷新凭据以服务 origin 隔离存入 macOS Keychain；拒绝钥匙串访问会显示错误，不回退 localStorage。退出删除失败可点击“重试退出”。
- 原生 HTTP 插件关闭 Cookie jar；所有请求禁止跟随重定向；非 API origin 不附带应用 Authorization。
- 单实例、单窗口；原生菜单支持剪切/复制/粘贴/撤销/重做。Cmd+Shift+Space 唤起窗口并打开收集入口；快捷键冲突时仍可从“窗口 → 快速收集”进入。
- 窗口关闭和 Cmd+Q 等待现有编辑/上传离开保护；等待期间冻结输入，取消或失败恢复编辑。此保护不等同于处理系统强制结束进程。
- 导出与附件下载打开 macOS 保存对话框，取消不会报告下载成功；外部 HTTP(S) 链接交默认浏览器。
- 草稿按服务器隔离；收集草稿还沿用账号/工作区归属。正式页面须通过服务器权限检查后才能读入其草稿。

## 离线边界

已打开的正文在网络中断时仍可写入本机草稿；服务器保存失败不能报告“已同步”。恢复网络后沿用 revision 冲突检查与草稿恢复，不自动覆盖冲突版本。

**不支持完整离线冷启动知识库**：退出后断网重新打开时，仍需要联网恢复登录、加载页面，才能恢复本地草稿。首次访问页面、搜索、附件下载和服务器 Agent 均依赖网络。不能把 IndexedDB 草稿宣传成完整双向同步。

## 签名、公证与更新

`.github/workflows/build-desktop.yml` 只手动触发，默认生成 30 天 Artifact，不自动发布 Release 或部署服务。`signed=true` 时必须配置以下 GitHub Secrets：

- `APPLE_CERTIFICATE`：Developer ID Application 证书的 base64 `.p12`；`APPLE_CERTIFICATE_PASSWORD`、`APPLE_SIGNING_IDENTITY`。
- `APPLE_ID`、`APPLE_PASSWORD`（App 专用密码）、`APPLE_TEAM_ID`：Apple 公证凭据。
- `TAURI_SIGNING_PRIVATE_KEY`、可选的 `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`：Tauri 更新签名密钥。

Variables：`DONTSKB_DESKTOP_API_ORIGIN`（可选）、`DONTSKB_DESKTOP_UPDATE_URL`、`DONTSKB_DESKTOP_UPDATE_PUBLIC_KEY`。后两个必须配套：一个可公开读取的 HTTPS Tauri 更新清单和对应公钥，私钥不能进入客户端。私有 GitHub 仓库 Release 不能直接作为无需登录的更新源，也不能把 GitHub token 内嵌应用。

“检查更新”使用原生插件校验签名，提示确认后下载和安装，退出重新打开生效；缺少端点或公钥的本地构建只提示本地版本。正式流水线额外验证公证票据，生成 `.app.zip`、DMG、更新 `.tar.gz`/签名与 SHA-256。需要在公开更新服务放置对应架构的清单及签名资源后，才可验收自动更新；本次代码不会自动创建该服务或发布资源。

参考：[Tauri macOS 签名](https://v2.tauri.app/distribute/sign/macos/)、[更新清单与签名](https://v2.tauri.app/plugin/updater/)。

## 验证

```bash
corepack pnpm --filter @dontskb/web exec vitest run tests/unit/platform tests/unit/features/auth
corepack pnpm --filter @dontskb/web check
corepack pnpm --filter @dontskb/web exec vite build --mode desktop --outDir dist-desktop
corepack pnpm --filter @dontskb/desktop desktop:test
# 独立 Vite 夹具，不连接数据库或生产账号
corepack pnpm --filter @dontskb/web exec vite --host 127.0.0.1 --port 5194 --strictPort
# 另一终端
E2E_LAYOUT_FIXTURE=true E2E_BASE_URL=http://127.0.0.1:5194 E2E_BROWSER=all corepack pnpm --filter @dontskb/web exec playwright test tests/e2e/departure-fixture.spec.ts --grep desktop
```

浏览器夹具覆盖退出取消、草稿写入故障、断网本地持久化和等待检查点时冻结输入；它不能替代真实 WKWebView、Keychain、中文物理输入法、Intel 真机或签名更新验收。人工验收应覆盖：登录/重启恢复、中文输入与选区、粘贴/拖入附件、断网编辑、退出恢复、冲突提示、下载取消、快捷键以及更新失败保留当前版本。

本轮实际结果和限制见[桌面端后续验收](superpowers/reports/2026-09-19-macos-desktop-acceptance.md)。
