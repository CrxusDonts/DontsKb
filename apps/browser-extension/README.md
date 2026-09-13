# DontsKb 浏览器扩展

Chromium Manifest V3 扩展；最低 Chrome 120。当前提交提供设备授权、可信会话存储和持久收集队列；当前页/选区提取与保存交互由后续任务接入。

```bash
corepack pnpm --filter @dontskb/sdk build
corepack pnpm --filter @dontskb/browser-extension build
corepack pnpm --filter @dontskb/browser-extension test
corepack pnpm --filter @dontskb/browser-extension test:artifact
```

开发者模式加载 `apps/browser-extension/dist`。服务器填写 HTTPS 首页 origin，例如 `https://kb.example.com`，不填 API 路径；HTTP 仅允许 localhost/loopback 开发地址。API 与授权页面需位于同一 origin。点击连接时仅申请该服务器 `origin/*` 的访问权限，再由设备授权页面确认。服务访问不会申请所有网站的永久权限。

Manifest 包含 `activeTab/contextMenus/scripting/storage/alarms` 五项权限。`alarms` 用于后台休眠后恢复授权与队列；可选 host 声明允许用户选择自托管地址，但实际只在用户点击连接时申请精确服务器 origin。无静态 host 权限、`<all_urls>` 或持久 content script。

后台独占 SDK 客户端。`storage.local` 先设置 `TRUSTED_CONTEXTS`，存配置、SDK 刷新记录、临时设备授权以及队列；访问 JWT 仅在 `storage.session`，该 API 不存在时才使用内存。退出取消轮询，清除会话两处记录并尽力服务端撤销，保留未完成收集。队列按服务器和首次发送账号绑定，账号不匹配不会重放；同操作的请求体保持冻结，发送后崩溃按 unknown 恢复。未知结果自动尝试最多三次，保留数据等待后续显式重试；最多保留 200 个任务，满时只淘汰最旧的成功回执。

Chrome Web Locks 分别串行化认证生命周期、SDK 刷新、队列存储更新与发送，退出使用 epoch fencing 丢弃旧响应。设备授权每个 alarm/事件最多发起一次有界请求，最短 30 秒轮询，保存 deadline/interval/failure count；浏览器启动会重建 watchdog。

消息协议是严格判别联合：`GET_STATUS`、`START_LOGIN`、`LOGOUT`、`CAPTURE_CURRENT_PAGE`、`GET_JOB`。只接受扩展自己的确切 popup URL，网页/content script 与其他扩展不能调用；状态与错误不返回 device/access/refresh 凭据或原始异常。`CAPTURE_CURRENT_PAGE` 接收共享生成契约对应的经校验输入，正式提取交互在下一任务接入。

图标 PNG 从 `apps/web/public/favicon.svg` 以 Chromium 原尺寸栅格化，尺寸为 16/32/48/128；使用项目正式品牌图形。
