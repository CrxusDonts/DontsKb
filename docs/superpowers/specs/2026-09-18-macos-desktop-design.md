# macOS 桌面端设计

用户已在本次会话确认：仅 macOS、Tauri 2、复用 React/Tiptap 与现有 HTTPS API，优先可靠草稿而非完整离线知识库，并授权规划与实现。

## 范围与边界

- `apps/desktop` 管理 Tauri 原生壳；`apps/web` 继续维护唯一工作区界面。桌面包包含静态界面，禁止远端页面获得原生权限。
- 默认服务器 `https://kb.ddonts.com`；构建时可以指定另一个 HTTPS origin。第一版无运行中服务器切换。最低 macOS 14.4，先验证本机 Apple Silicon；CI 可构建 Intel。
- 正式内容、搜索和 Agent 仍在服务器。已打开页面断网时继续依靠现有草稿保存；重启后需要网络登录/加载页面才能恢复草稿，不承诺离线冷启动浏览。不得把草稿能力宣传为完整离线同步。
- 所有业务 API 使用原有 Bearer、刷新轮换和会话隔离；桌面请求通过 Tauri HTTP 插件，避免修改线上 CORS。访问 JWT 仅在内存；刷新凭据使用 macOS Keychain，Keychain 失败不得降级 localStorage。
- 单窗口、单进程实例，防止两个窗口同时轮换凭据。Web Locks 仍协调现有会话。默认同一固定服务器；草稿保留原有账号/工作区验证边界，必要时桌面按服务器隔离数据库。
- 原生关闭与 Cmd+Q 必须等待现有离开保护（草稿/上传）决定后才退出；无法完成时保留窗口。
- 全局 Cmd+Shift+Space 唤起主窗口并进入收集入口，复用收集卡片；不引入第二个同时编辑的窗口。
- 原生编辑菜单、外链交给默认浏览器、下载使用保存对话框。HTML 文件拖入沿用现有上传行为，关闭 Tauri 原生拖放拦截。
- 发布流程提供 DMG/.app、Apple 签名/公证和更新配置入口。无真实证书/更新签名公钥时仅交付本地开发包，不伪造正式签名或发布。

## 平台边界

Web 默认浏览器实现不依赖 Tauri。桌面 bootstrap 在加载 auth/router 前初始化 runtime。runtime 提供 apiOrigin、transport、refreshStorage、persistRefresh（可选异步持久化）、saveFile、外链打开、退出保护注册。HTTP transport 不把应用 Authorization 带到其他 origin；禁止重定向泄露凭据。原生命令限主窗口，Keychain 服务按 API origin 命名，不输出令牌/密码。

Keychain 持久化成功之后才发布登录成功或接受轮换令牌；删除失败不可假装已退出。原生事件只发出语义动作，由共享 UI 执行已存在的导航与离开保护。

## 验证与交付

先测异步凭据成功/失败/登出竞态、请求 origin、下载与关闭保护，再运行受影响 Web 测试、类型检查和构建；Rust cargo test/check；本机打包并运行真实 WKWebView，验证启动、登录表单、窗口关闭和原生菜单。真实账号登录/中文物理输入法未经人工操作不得标为通过。公开契约不变，无数据库变更。完成时区分已验证、本机可用与签名发布受阻项。
