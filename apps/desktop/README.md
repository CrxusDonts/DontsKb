# macOS 客户端

Tauri 壳加载现有 Web 工作区并提供原生凭据、窗口和文件能力。共用 Web 的非 Agent 功能已接入 Java API；新 opaque 会话使用独立钥匙串命名空间，不读取或发送旧刷新凭据。线上 `https://kb.ddonts.com` 已切换到同仓 Java 后端，macOS 客户端自 `0.1.2` 起采用 Team `Q2K3CAKGG2` 的 Developer ID 证书签名并经 Apple 公证发布。

先按[开发指南](../../docs/development.md)启动 Java、Web 与 reader，再执行：

```sh
corepack pnpm desktop:local
```

本地脚本将 `DONTSKB_DESKTOP_API_ORIGIN` 设为 `http://localhost:8080`；debug 壳将网页入口映射到同主机5173。正式配置使用 HTTPS origin，不附加 `/api`、路径或凭据。完整桌面构建与发布前提仍参考 [macOS 桌面端](../../docs/desktop.md)，其中旧 Nest/刷新协议属于历史参考。

原生页面的公开博客地址通过服务端 `/api/v1/application` 取得。博客预览的可信父 origin 和预览资源边界见 [blog README](../../backend/blog/frontend/README.md)。本轮真实浏览器验收覆盖共用 UI，不能代替原生窗口、钥匙串、输入法或文件选择的物理设备验收；不据此宣称生产发行已完成。
