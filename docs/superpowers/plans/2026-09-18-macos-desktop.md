# macOS Desktop Implementation Plan

> **For agentic workers:** Use superpowers:subagent-driven-development or superpowers:executing-plans. Track tasks below and retain evidence in .superpowers/macos-desktop.

**Goal:** 可构建、可运行的 macOS Tauri 客户端，复用现有工作区，具备 Keychain 会话、可靠关闭和原生文件操作。
**Architecture:** 静态共享 Web + 原生窄接口 + 现有 HTTPS API；业务服务无改动。
**Tech Stack:** Tauri 2, Rust/security-framework, React 19, TypeScript, Vitest.
**Spec:** docs/superpowers/specs/2026-09-18-macos-desktop-design.md

## Global Constraints

- 仅 macOS，最低 macOS 14.4；默认 https://kb.ddonts.com，构建时可覆盖 HTTPS origin。
- 不改变线上 API/CORS；访问 JWT 仅内存，刷新凭据只进 Keychain，持久化失败不回退明文。
- 共享 Web 行为不变；有实际失败测试再改认证/退出行为。
- 不发布/推送本轮新功能，不接触真实用户内容或凭据；提交仅包含本轮文件。

### Task 1: 平台接口与异步凭据持久化

Files: apps/web/src/platform/*; features/auth/auth-client.ts/auth-session.ts; main.tsx; app/providers.tsx; assets/asset-access.ts; 对应 tests/unit。

Interfaces: runtime exports getPlatform(): {kind:'web'|'desktop', apiOrigin:string, fetch:typeof fetch, storage:AuthStorage, persistRefresh?: (value:string|null)=>Promise<void>}; configurePlatform 在 auth 模块导入之前调用。AuthDependencies 增加可选 persistRefresh；在 storage lock 内先 await 持久化再提交内存缓存与通知。

- [x] 测试：阻塞持久化 Promise 时 signIn 不返回成功/不 emit；reject 时旧凭据保持，不能获得新 access；轮换和 logout 同样等待落盘。
- [x] 最小实现持久化钩子，既有同步 storage/Web Locks 语义保留。
- [x] 平台默认浏览器实现保持 lazy global fetch；桌面 bootstrap 注入 memory storage+Keychain hook；浏览器包不可静态导入 Tauri。
- [x] API client/assets 使用 runtime.apiOrigin；生成分享/剪贴板地址使用服务器 origin，应用内导航继续本地 origin。
- [x] 运行认证/资源/剪贴板测试和 web check。记录结果并复核 diff。

### Task 2: Tauri macOS 壳与系统集成

Files: apps/desktop/package.json, src-tauri/{Cargo.toml,build.rs,tauri.conf.json,capabilities/default.json,src/*}; apps/web/src/platform/desktop*; package.json/pnpm-lock.yaml; main.tsx。

Native contract: desktop_config -> {apiOrigin:string}; read_refresh -> string|null; write_refresh {value:string|null} -> void; native events desktop:close-requested / desktop:quick-capture; complete_close -> void; save_file {name:string,bytes:number[]} opens native dialog; open_external {url:string} HTTPS/HTTP only. Keychain account='refresh', service derived from server origin. Only main window may invoke commands.

- [x] Rust tests validate HTTPS origin and external URL schemes before implementing pure validators.
- [x] 创建 Tauri 壳：静态资源来自 apps/web/dist-desktop，默认主窗口 1280x840、最小900x600、系统标题栏、dragDropEnabled=false。
- [x] 通过 security-framework 实现 Keychain，错误只返回通用描述；single-instance、http、dialog、global-shortcut plugins。
- [x] Desktop bootstrap dynamic import Tauri；初始化失败显示中文可重试错误，禁止降级。
- [x] 拦截关闭/Cmd+Q，发前端事件，完成离开保护后 complete_close；失败保留窗口。原生编辑菜单；全局快捷键唤起窗口。
- [x] 下载 dialog + 写入选定路径；HTTP transport keep streaming+abort，redirect forbidden；外链默认浏览器。
- [x] 安装固定依赖，cargo test/check，Web desktop build，实际构建 app/dmg。

### Task 3: 交互接入、发布与验收

Files: apps/web/src/platform/desktop-lifecycle.ts; app/app.tsx; features/exports/export-dialog.tsx; features/assets/asset-node-view.tsx; .github/workflows/build-desktop.yml; docs/desktop.md; docs/README.md。

Interfaces: registerDesktopDeparture(guard:()=>Promise<boolean>):()=>void; shared downloadBlob(blob,name) handles browser/desktop; quick capture invokes existing capture route through router navigation guards.

- [x] 关闭测试覆盖拒绝/异常/重复请求；接入现有 DocumentDepartureGuard，保留上传保护和持久化等待。
- [x] 将导出/附件下载接到统一 downloadBlob，浏览器实现保留 objectURL 生命周期。
- [x] 发布工作流手动触发 macOS 构建，默认 Artifact；正式签名必须显式提供 Apple credentials，更新使用公开 HTTPS endpoint+公钥，不嵌入 GitHub token。
- [x] 文档写明开发/构建命令、服务器配置、离线边界、签名/公证/更新前提、人工输入法验收。
- [x] 运行相关单测、check、lint、desktop build、cargo test；真实 WKWebView 启动界面/菜单/退出验证。
- [x] 完整变更独立代码复核，修复确认问题；报告实际验证与外部阻碍。

## 验收记录（2026-09-19）

- 全量 Web 单测 103 文件、778 项通过；新增隐藏窗口 RAF 停止回归测试与关闭事务测试 4 项通过。
- Chromium/WebKit 退出夹具各 3 项，共 6 项通过；Web 类型检查、lint、format、弃用 API 检查通过；Rust 4 项测试通过。
- 本机 WKWebView 已验证登录、Cmd+Shift+Space 收集、Cmd+Q 退出、重启 Keychain 恢复登录。
- 独立复核发现的五项问题均已修复。物理中文输入法、Intel 真机、Developer ID 签名公证、公开更新投放仍需单独验收。
- 用户追加授权的本地账号密码重置已完成；本地 Debug 使用独立应用身份，正式 Release 保持 HTTPS 限制。没有修改线上账号或用户正文。
- 最终 Apple Silicon app/DMG 已构建，DMG 通过 hdiutil verify。Finder 美化 AppleEvent 超时由 CI 模式跳过，不影响包内容。DMG SHA-256：`fb01fc51c32826ef56b181ae3db2cf7a6652a054982e7a132a8892b0e0c46402`。
- 开发版最终重建后再次触发系统钥匙串授权，待用户在系统安全窗口允许；之前版本的登录和重启恢复已完成实机验证。
