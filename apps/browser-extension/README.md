# DontsKb 浏览器扩展

Chromium Manifest V3 扩展；最低 Chrome 120。提供设备授权、当前页收藏、选区收集和持久队列。从干净检出执行包级命令时，先构建 SDK，再按需运行扩展命令：

当前 worker、设备授权和收集队列已接入 Java API；构建后的真实 MV3 扩展已在隔离 Java 全栈完成浏览器授权与收集验收。本轮仅验证本地产物，未上传新的 Actions/Release 产物，也未切换生产。下列既有发布渠道可能仍提供旧协议版本，不能把本地源码状态当作已公开发行状态。

## 从 GitHub 安装（既有发布渠道）

无需在本机编译。在 GitHub 的 **Actions → Distribute browser extension** 中打开最新的 `main` 运行，从 **Artifacts** 下载 `dontskb-browser-extension-v<版本>-<提交>`；正式版本也会附在 `browser-extension-v<版本>` 对应的 GitHub Release 中。Actions 产物保留 30 天，Release 产物长期保留。Actions 下载项本身是一个容器压缩包，先解开它，再取得其中的版本化扩展 ZIP 和同名 `.sha256`。

可以在扩展 ZIP 所在目录核对下载内容：

```bash
# macOS
shasum -a 256 -c dontskb-browser-extension-v0.1.0.zip.sha256
# Linux
sha256sum -c dontskb-browser-extension-v0.1.0.zip.sha256
```

校验通过后再解压扩展 ZIP；其中的 `manifest.json` 位于根目录。

1. 将 ZIP 解压到一个不会被系统自动清理的固定目录。
2. 打开 `chrome://extensions`，开启右上角的 **开发者模式**。
3. 点击 **加载已解压的扩展程序**，选择直接包含 `manifest.json` 的目录，不要选择它的上级目录。
4. 打开 **DontsKb 收集箱**，服务器填写自己的 DontsKb HTTPS 首页 origin（例如 `https://kb.example.com`）；不要附加 `/api` 路径。
5. 允许扩展访问该服务器，在随后打开的 DontsKb 页面完成设备授权。

自托管实例必须让 API 与授权页面使用同一个 HTTPS origin。本机开发可使用 localhost/loopback HTTP 地址，其他 HTTP 地址会被拒绝。

### 手动更新

从 Actions 或 Release 下载新版本并核对校验和，将新 ZIP 的内容覆盖解压到原来的固定目录，保持 `manifest.json` 仍在该目录根部。然后进入 `chrome://extensions`，在 **DontsKb 收集箱** 卡片上点击 **重新加载**。不要删除后再重新添加扩展，也不要换安装目录；保持原目录可以保留扩展身份、本地会话和尚未发送的收集队列。更新后若服务器权限被浏览器撤销，打开扩展并点击 **重新允许访问**。

## 本地开发

```bash
corepack pnpm --filter @dontskb/sdk build
corepack pnpm --filter @dontskb/browser-extension build
corepack pnpm --filter @dontskb/browser-extension test
corepack pnpm --filter @dontskb/browser-extension test:artifact
corepack pnpm --filter @dontskb/browser-extension test:e2e
```

本地开发者模式加载 `apps/browser-extension/dist`。服务器填写 HTTPS 首页 origin，例如 `https://kb.example.com`，不填 API 路径；HTTP 仅允许 localhost/loopback 开发地址。API 与授权页面需位于同一 origin。点击连接时仅申请该服务器 `origin/*` 的访问权限，再由设备授权页面确认。服务访问不会申请所有网站的永久权限。

Manifest 包含 `activeTab/contextMenus/scripting/storage/alarms` 五项权限。`alarms` 用于后台休眠后恢复授权与队列；可选 host 声明允许用户选择自托管地址，但实际只在用户点击连接时申请精确服务器 origin。无静态 host 权限、`<all_urls>` 或持久 content script。

后台独占 SDK 客户端。`storage.local` 先设置 `TRUSTED_CONTEXTS`，存独立Java配置、opaque设备会话、临时设备授权以及队列；opaque会话最长12小时且不写入sync，不存在刷新记录或JWT。退出取消轮询，清除Java会话并尽力服务端撤销，保留未完成收集。队列按服务器和首次发送账号绑定，账号不匹配不会重放；同操作的请求体保持冻结，发送后崩溃按 unknown 恢复。未知结果自动尝试最多三次，保留数据等待后续显式重试；最多保留 200 个任务，满时只淘汰最旧的成功回执。

Chrome Web Locks 分别串行化认证生命周期、SDK 会话、队列存储更新与发送，退出使用 epoch fencing 丢弃旧响应。设备授权每个 alarm/事件最多发起一次有界请求，最短 30 秒轮询，保存 deadline/interval/failure count；浏览器启动会重建 watchdog。

消息协议是严格判别联合：`GET_STATUS`、`START_LOGIN`、`LOGOUT`、`CAPTURE_CURRENT_PAGE`、`GET_JOB`、`LIST_JOBS`、`RETRY_JOB`。只接受扩展自己的确切 popup URL，网页/content script 与其他扩展不能调用；状态与错误不返回 device/access/refresh 凭据或原始异常。`CAPTURE_CURRENT_PAGE` 接收收集引擎 v2 对应的经校验输入（含 `clientSnapshot`、`entry`、`tags`），打开扩展按钮或用户明确触发选区菜单才读取当前页公开可见 DOM 的元信息与主文 Markdown 快照（最多 100,000 字符）、封面图公开 URL 与作者，过滤导航/页眉/页脚/侧栏/表单/脚本/SVG，不采集表单输入、可编辑区、页面存储、Cookie、脚本内容或完整 HTML。

图标 PNG 从 `apps/web/public/favicon.svg` 以 Chromium 原尺寸栅格化，尺寸为 16/32/48/128；使用项目正式品牌图形。


收藏当前页时可添加初始追记与标签，并自动附带已渲染网页正文快照；成功后点击“打开卡片”。最近收集显示当前服务器和账号绑定的任务，失败或结果未知时可明确重试；重试不修改原操作 ID 或请求体。主按钮立即进入保存状态，回执到达后聚焦“打开卡片”；亮暗主题和减少动态效果沿用系统设置。服务器访问权限被移除时显示“重新允许访问”，仅重新申请原服务器权限，保留会话和队列。

E2E 使用临时 Chromium profile 与内存 HTTP 协议 fixture，禁用 trace/HAR/video。加载构建后的真实 popup 文档（扩展标签页）、service worker、DOM 提取与网络路径。测试通过 Chrome 扩展管理页仅授权 同源 fixture 服务器/网页的一个具体 host，不改生产 manifest。选区验收在真实 DOM 选择文本，经可信 popup 消息进入真实队列和 HTTP；菜单注册、事件 handler 与元数据提取的连接另有单元测试。

本机 Chromium 1234 的原生 action 路径有环境限制：`Extensions.triggerAction` 在 headed/headless 最小复现中 SIGSEGV；`action.openPopup` 报浏览器窗口未激活。因此这组 E2E 不声称验证原生工具栏/操作系统右键菜单点击、activeTab 自动授予或原生权限气泡点击；该受控 fixture 本身也不等同真实 Java 数据库验收；独立的隔离全栈验收已另行通过。上述未覆盖的真实手势仍需在正常桌面浏览器补充人工验收。

## 后端连接

当前 worker 使用 `@dontskb/sdk` 与opaque设备授权，最长12小时、没有刷新凭据。`dontskb.java.v1.*` 前缀隔离连接、令牌与收集队列，既有Nest凭据/待发送队列原样保留，不会自动认领或发送到Java服务。令牌仅在已限制TRUSTED_CONTEXTS的扩展local中保存，不同步、不返回给popup或网页；退出移除该新会话。新连接需要重新授权。

页面元信息与主文快照映射到 `clientSnapshot`（`title`、`description`、`siteName`、`author`、`coverImageUrl`、`readableMarkdown`），用户补充 `entry` 与 `tags` 以及选区 `rawText` 与来源 `sourceUrl` 分别保存；不发送旧 `source`、`note`、`userTitle` 或 `browserPreview` 字段。返回的真实 `CaptureCreateResult.id` 用于打开收集卡片。共享限流与pending/slow_down遵循Retry-After，MV3 worker恢复时保留轮询截止时间。配置访问的是与确认页面同源的DontsKb入口（开发时为带Java API代理的Web端口）。
