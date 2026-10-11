# 桌面端远端 Web 实现与验证

日期：2026-10-11。初次实现位于独立 `desktop-remote-web` 工作树，基于 `9d7f9128d3262e81700721bf7b76dc0c63227038`。本报告记录合并部署前的实现验收；用户随后已授权合并到实际主分支 `main`、推送并部署 Web，线上交付以指定 SHA 和部署验证结果为准。客户端安装包和版本标签不在本次发布范围内。

## 实现结果

Tauri 2 壳先加载最小本地启动页，再进入构建时配置的 HTTPS 服务 origin。线上 Web 与浏览器使用同一份构建，通过官方 `isTauri()` 启用原生平台。普通 Web 部署后，下次启动或重新加载获取新界面；编辑过程中不强制刷新。首次采用此实现仍需发布并安装新版壳，Rust、权限、插件和桥接协议变更也需要客户端包。

本地壳只提供启动状态、重试和签名更新；不携带 React 工作区、Tiptap 或钥匙串读取权限。工作区命令的动态 capability 绑定 `main` 窗口和精确页面 origin；原生命令同时验证页面来源。远端 HTTP 请求沿用原生 transport、Bearer JWT 内存驻留和按 API origin 隔离的 Keychain 刷新凭据。桥接协议版本为 `1`，不兼容时显示升级入口，初始化失败不会进入浏览器凭据存储。

用户明确不考虑迁移，因此没有迁移旧 `tauri://localhost` 的 IndexedDB 草稿或 localStorage；旧数据不删除。新页面在远端 origin 下保存草稿。API origin 不变时，Keychain 的键保持原有规则。

30 秒超时从发起远端导航时开始，覆盖 WKWebView 在 commit 之前发生的连接失败；页面 commit 后按新加载代次继续保护。状态转换在主线程执行，已接入桥接的页面不能被超时回退替换。连接失败尚停留在本地壳时，直接显示重试入口；失败页保持原生更新能力。

失效动态资源仅提示用户主动重新加载，并复用现有草稿、上传和离开保护。取消或保存失败保留当前会话。Agent 代码高亮的真实懒加载拒绝会回退纯文本，避免根错误页卸载编辑器和保存守卫。

Caddy 对入口 HTML 和 SPA 路由返回 `no-cache`，内容哈希资源返回一年 `immutable`，缺失资源返回真实 404。线上 CSP 支持同源 HTML 预览、Blob worker 和原生 IPC；沙箱 HTML 宿主保留自身 meta CSP。桌面构建和发布工作流验证共用 Web 与最小壳，原有 Universal、签名更新、公证和 Release 发布步骤保持原有职责。

## 实际验证

| 验证 | 当前结果 |
| --- | --- |
| Web 平台、认证、Vite 配置及 Agent Markdown | 16 个文件、104 项通过 |
| Web TypeScript 与线上构建 | 通过；现有大 chunk 提示仍存在 |
| Rust locked test / check | 9 项通过；check 通过 |
| 启动壳 TypeScript / build | 通过；JS 2.94 KB，不含工作区或 Keychain 读取代码 |
| 制品、更新清单、真实 Caddy、CI 选择 | 7 项通过 |
| Chromium / WebKit | 16 项通过：断网草稿、退出取消、等待持久化冻结输入、安全重新加载、Blob / worker / HTML 宿主 CSP |
| Apple Silicon WKWebView 调试包 | 构建成功；真实窗口与桥接验证见下文 |
| 修改文件 lint、格式及 `git diff --check` | 通过 |

原生验收使用独立 `com.ddonts.dontskb.remote-check` 身份，页面和 API 配置分别为 `http://127.0.0.1:5173`、`http://127.0.0.1:3000`。夹具不读取 Keychain、不登录业务账号、不访问数据库。保留已有 `localhost:5173` 日常服务，仅操作本次创建的服务器、容器和验收进程。

同一个壳先加载远端 A；服务器切换 B 后，通过页面重新加载获取 B，并再次完成 `desktop_config` / `desktop_ready` 握手，没有重打客户端。真实窗口还验证了“窗口 → 快速收集”事件、macOS 保存对话框取消返回 false、同源 opaque sandbox 页面无法取得原生配置。跨源 iframe 导航被拒绝，停留 about:blank；没有取得工作区权限。点击同源入口的跨源 302 重定向后，主窗口仍保留原来的受信任页面及 native ready 状态。

分别验证了 HTTP 503 和真正停止夹具端口的冷启动：503 页面回退本地失败页；拒绝连接时本地壳 30 秒后显示重试。重启夹具服务器并点击重试恢复 `native ready A`，最终同一壳再加载 B 成功。

## 审查与修复

一次独立全变更审查没有 Critical，发现两项 Important，均已修复：WKWebView 的 Started 实际发生在 commit 时，原计时方案覆盖不到连接失败；懒加载高亮拒绝可能穿透 Suspense 卸载工作区。前者补了终止失败状态测试及真实端口停止验收；后者观察了真实模块拒绝的测试失败，再验证纯文本、未保存文本及取消重新加载的守卫仍存在。

另外，原生初始打包地址 `tauri://localhost` 的空路径已通过失败测试定位并修正。壳制品测试放在 `apps/desktop/scripts/shell-artifact.test.mjs`，只在构建壳后运行，避免通用工具 CI 依赖未生成的制品。

## 复核入口

```bash
corepack pnpm --filter @dontskb/web exec vitest run tests/unit/platform tests/unit/features/auth tests/unit/config/vite-config.test.ts tests/unit/features/agent/agent-markdown.test.tsx tests/unit/features/agent/agent-markdown-resource.test.tsx
corepack pnpm --filter @dontskb/web check
corepack pnpm --filter @dontskb/web build
corepack pnpm --filter @dontskb/desktop desktop:test
corepack pnpm --filter @dontskb/desktop desktop:check
corepack pnpm --filter @dontskb/desktop shell:check
corepack pnpm --filter @dontskb/desktop shell:build
# Caddy 测试需要可用的 Docker，仅创建并删除自己的临时容器
node --test apps/desktop/scripts/update-manifest.test.mjs apps/desktop/scripts/shell-artifact.test.mjs tests/tooling/web-remote-serving.test.mjs tests/tooling/ci-verification.test.mjs
# 两个终端；5194 必须空闲
corepack pnpm --filter @dontskb/web exec vite --host 127.0.0.1 --port 5194 --strictPort
E2E_LAYOUT_FIXTURE=true E2E_BASE_URL=http://127.0.0.1:5194 E2E_BROWSER=all corepack pnpm --filter @dontskb/web exec playwright test tests/e2e/departure-fixture.spec.ts tests/e2e/desktop-csp.spec.ts --grep 'desktop|reload|resource|CSP|sandbox|worker'
```

原生隔离页面由 `node apps/desktop/scripts/remote-web-fixture.mjs` 提供，绑定 IPv4 `127.0.0.1:5173/5174`，标准输入 `A`、`B` 切换页面，`offline` / `online` 模拟 503；真实拒绝连接需停止自己的夹具服务器。使用单独 Tauri app identifier 与 Debug 构建的 `DONTSKB_DESKTOP_API_ORIGIN=http://127.0.0.1:3000`，不得占用或关闭其他正在运行的开发服务。

## 验证边界

生产 HTTPS 页面与真实 Keychain 登录、物理中文输入法、Intel 真机、Developer ID / 公证及两个实际客户端版本的签名升级，本次未验收。浏览器夹具不能替代这些验证。实现验收阶段没有生产部署；后续 Web 部署需通过 Actions、部署 SHA、服务健康与实际远端客户端验证。没有发布新版壳，现有安装包仍按原有加载方式运行。
