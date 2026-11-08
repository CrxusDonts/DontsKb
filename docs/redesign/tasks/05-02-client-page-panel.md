# 05-02 重新生成客户端、完整页与面板骨架

**工作树**：`/Users/donts/Desktop/DontsKb-redesign`，分支 `redesign`，开发服务器端口 5174，以 `VITE_AGENT_PREVIEW=true` 启动。

执行 [子项目 5 计划](../../superpowers/plans/2026-11-08-redesign-05-agent.md) 的 **Task 2**。先通读计划的 Global Constraints、范围边界与文件结构。

- 视觉稿：`docs/redesign/mockups/agent-components.html`、`docs/redesign/mockups/agent-settings.html`（上半部分）。
- 不改 Agent 设置面板（`agent-settings-page.tsx`、`agent-settings-surface.tsx`、`memory-settings.tsx`、`connection-settings.tsx`、`capture-permissions.tsx`）。
- 本地后端 Agent 关闭：组件行为用单测覆盖，浏览器验证用路由拦截。
