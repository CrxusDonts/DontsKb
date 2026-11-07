# Android 客户端构建

共用 Web 功能接入 Java API。Agent 的共享页面现含发送、排队、引导、停止、材料、审批、收集授权、记忆与只读连接设置，生产开关仍关闭；开发预览使用 `VITE_AGENT_PREVIEW=true`。本轮完成 Android debug 构建与流式桥单元检查，未做 Android 真机验收或公开发行。

使用现有 Web 工作区与 Tauri Android 壳。登录凭据由原生安全存储保存，公开博客预览不会取得应用凭据。

`DONTSKB_MOBILE_API_ORIGIN` 指定编译进原生桥的 Java API origin，默认 `https://kb.ddonts.com`。`DONTSKB_MOBILE_WEB_ORIGIN` 指定可嵌入的公开网页 origin；省略时与编译 API origin 相同。构建入口校验该地址并生成临时、权限为 0600 的 Tauri 配置，只把这个精确 origin 加入 `frame-src`；其余 CSP 保持原有规则。构建成功或失败后都清理本次临时配置。正式构建只接受 HTTPS；debug 构建可显式使用回环 HTTP。服务器 `/api/v1/application.webOrigin` 必须与实际网页入口及该构建配置一致。

隔离本地调试示例：

```sh
DONTSKB_MOBILE_API_ORIGIN=http://localhost:8080 DONTSKB_MOBILE_WEB_ORIGIN=http://localhost:5173 corepack pnpm --filter @dontskb/mobile mobile:build:debug --config src-tauri/tauri.local.conf.json
```

本地配置仅额外允许 `http://localhost:5173` 与 `http://127.0.0.1:5173` 作为网页 frame，且仅启用明确的本地 API 网络能力。真实设备还需要已有的网络映射或可达开发地址；构建成功不等于物理设备上的分享、输入法、文件保存或预览验收。

Astro `APP_ORIGINS` 需显式包含实际原生父 origin（按平台为 `tauri://localhost`、`http://tauri.localhost` 或 `https://tauri.localhost`），并保持预览 nonce/source 检查。公开构建资源需允许 opaque iframe 跨 origin 加载。配置规则测试可执行 `corepack pnpm --filter @dontskb/mobile exec node --test tests/preview-config.test.mjs`。

Agent 浏览器与跨登录会话证据见[切片报告](../../docs/superpowers/reports/2026-11-07-agent-stage-four.md)。模拟键盘 overlap 只验证布局，不证明真实软键盘与物理中文输入法。
