# 桌面端加载远端 Web

日期：2026-10-11。状态：用户已授权当前会话实现；实际结果见远端 Web 验收报告。

## 目标与范围

客户端加载 `https://kb.ddonts.com` 上的工作区。普通页面、编辑器和前端逻辑随 Web 部署更新，下次打开客户端或主动重新加载时生效；Rust、原生权限和桥接接口变化继续通过签名整包更新发布。编辑过程中不自动刷新。

用户已选择加载远端页面，并明确要求不考虑迁移。本次不迁移旧 `tauri://localhost` 下的 IndexedDB 草稿、附件字节或 localStorage 偏好，不删除旧数据。服务 origin 不变时继续使用现有 macOS Keychain 凭据；远端页面使用自己 origin 下的新本地存储。不会把刷新凭据转存到 localStorage 或 URL。

本次范围为实现、文档和本地验证。提交、推送、生产部署、标签和客户端 Release 另按用户授权执行。当前博客发布相关修改不属于本次范围。

## 当前实现

- `apps/desktop/src-tauri/tauri.conf.json` 将 `apps/web/dist-desktop` 嵌入应用。
- `apps/web/src/main.tsx` 根据 Vite 编译常量 `__DESKTOP__` 初始化原生平台；普通线上 Web 构建不会初始化桌面桥接。
- `main.rs` 只放行本地 Tauri 页面和开发服务器导航，其他 HTTP(S) 链接交系统浏览器。
- `capabilities/main.json` 未授权远端页面使用原生插件。自定义 commands 目前仅检查窗口 label；需要将它们加入 Tauri 的命令权限清单，避免只依赖插件权限。
- 桌面端通过 `desktop.ts` 连接 Keychain、原生 HTTP、快捷键、退出保护和签名更新。
- Web 镜像仅部署普通 `dist`。桌面构建使用 Safari 17.4 目标，线上 Web 构建当前没有显式指定这个目标。

## 选定方案

采用同一份线上 Web 构建，在启动时使用 Tauri 官方运行时检测识别原生壳。普通浏览器维持浏览器平台；Tauri 内初始化现有桌面平台。页面地址和业务 API 使用同一个构建时固定的 HTTPS origin，默认 `https://kb.ddonts.com`。不增加桌面专属页面副本或第二套线上发布流程。

这个方案比单独部署 `dist-desktop` 更容易保证 Web 与客户端同步。下载前端资源到本地再切换的方案需要额外的资源签名、版本缓存和回滚机制，不在本次范围。

### 原生壳

- Release 的主窗口加载固定服务 origin 的工作区入口，不再嵌入完整工作区。
- 保留一个最小本地启动/失败页面，仅负责网络加载失败的说明和重试，不提供旧工作区回退或数据迁移。
- 服务 origin 继续严格校验：HTTPS、无用户信息、路径、查询及 fragment。所有导航、远端 capability 和 API 配置使用同一个值，支持现有自部署 origin 配置，避免白名单与构建参数不一致。
- 同 origin 内的工作区导航保留。其他 origin 的 HTTP(S) 链接打开系统浏览器；禁止在具有原生权限的主窗口加载任意地址。凭据 URL、危险协议和跨 origin 重定向不能取得桥接权限。
- 仅显式 Debug 本地配置允许已知 loopback 开发端口。Release 不继承本地开发 capability。
- 每次加载重置就绪状态，前端初始化成功后才登记退出保存守卫；加载失败阶段仍可重试、退出。已经进入编辑会话时沿用现有退出守卫。

### 原生权限与契约

- 明确列出全部自定义 commands 并纳入 `AppManifest::commands` 生成的权限控制。
- 远端 capability 仅授权主窗口和精确服务 origin 所需的 commands、事件及 HTTP 插件。保持当前附件 HTTPS 请求能力，不把远端页面白名单扩大为任意 HTTPS 站点。
- Keychain 读取/写入、保存文件、更新、关闭等命令继续验证主窗口和受信任来源。远端页面获准使用这些能力，也意味着这个 origin 上发布的前端代码进入原生信任边界。
- `desktop_config` 增加桥接协议版本；远端前端在读取凭据和渲染工作区前检查兼容性。协议不匹配时显示升级客户端入口，不降级成普通浏览器登录。
- 协议版本代表桥接兼容性，与 Web 发布次数解耦。兼容的前端改动不要求壳升级；破坏性桥接变更须先发布支持它的壳或维持旧协议兼容。

### 远端前端与缓存

- 用 Tauri 官方 `isTauri()` 替代 `__DESKTOP__` 编译分支；仅在原生环境加载 `desktop.ts`。普通浏览器不执行 Keychain、原生 HTTP 或原生退出逻辑。
- 线上构建保留 Safari 17.4 编译兼容目标，以匹配当前最低 macOS 14.4；运行时 API 仍需真实 WKWebView 验证。
- HTML 入口及 SPA 回退响应使用 `Cache-Control: no-cache`，每次打开可重新校验；带内容哈希的静态资源使用长期 immutable 缓存。缺失的静态资源返回真实 404，不能返回入口 HTML。
- 不引入 Service Worker 或后台强制刷新。已经打开的页面继续当前会话，下一次打开或用户主动重新加载才更新。
- 发布后旧会话若遇到被替换的动态资源，保留现有草稿并提供重新加载路径；不能直接刷新正在编辑的页面。验证中包含旧会话跨部署的加载失败行为。
- 远端 HTML 的 CSP 由 Web 服务响应提供，不能假定 Tauri 的本地资源 CSP 自动保护远端页面；保留编辑器、附件、Blob 下载和受限嵌入所需的现有能力。

### 登录、数据与错误处理

- 登录沿用 Bearer JWT 内存驻留及 Keychain 刷新凭据，不改变业务认证契约。
- 原生 HTTP 继续禁止跟随重定向，非 API origin 请求不附加应用 Authorization。
- 保留原生下载、全局快捷键、关闭/重启等待草稿持久化与上传完成的行为。
- 网络或页面启动失败显示简短说明与重试；桥接失败不能继续以浏览器方式打开工作区，以免改变凭据持久化和退出保护。
- 不支持完整离线冷启动。已打开页面断网时仍按现有逻辑写入远端 origin 下的本地草稿，服务器保存失败不报告同步成功。
- 不迁移旧本地数据。首次新版打开时偏好采用默认值，旧草稿不会自动出现在远端页面中；文档和发布说明明确记录这个边界。

## 验证与交付

1. Rust 定向测试验证 origin 校验、同源导航、外链处理、Debug/Release 隔离、桥接版本及就绪状态。
2. Web 定向测试验证浏览器/Tauri 启动分支、协议不兼容、凭据初始化失败、原生 transport 与退出/重启守卫。
3. 静态服务验证入口重新校验、哈希资源缓存、缺失资源 404 和远端 CSP；Web 类型检查、线上构建与 Rust locked check/test。
4. 真实浏览器隔离夹具验证远端页面及动态资源失败时的保存/离开保护，不连接日常数据库或真实凭据，不启用认证 trace/HAR。
5. 当前架构 macOS 调试包验证真实 WKWebView 加载隔离 HTTP 夹具、桥接来源白名单、原生菜单与失败重试。真机中文输入法、生产域名 Keychain 登录、Intel 和正式签名升级须分别记录实际验收结果，不能用浏览器 mock 代替。
6. 用同一个原生壳先后加载两个远端前端版本，证明无需重打壳即可加载新界面；编辑中保持旧会话，不自动刷新。
7. 同步 `docs/desktop.md`、相关开发/发布说明与受影响 workflow，检查差异及 `git diff --check`。首次发布新版壳后既有客户端才能切换此加载方式。

## 参考

- [Tauri 窗口 URL](https://v2.tauri.app/reference/config/#webviewurl)
- [远端 capability 与自定义 command 权限](https://v2.tauri.app/security/capabilities/)
- [Tauri 原生更新](https://v2.tauri.app/plugin/updater/)
