# 05-02 重新生成客户端、完整页与面板骨架

**工作树**：`/Users/donts/Desktop/DontsKb-redesign`，分支 `redesign`，开发服务器端口 5174，以 `VITE_AGENT_PREVIEW=true` 启动。

执行 [子项目 5 计划](../../superpowers/plans/2026-11-08-redesign-05-agent.md) 的 **Task 2**。先通读计划的 Global Constraints、范围边界与文件结构。

- 视觉稿：`docs/redesign/mockups/agent-components.html`、`docs/redesign/mockups/agent-settings.html`（上半部分）。
- 不改 Agent 设置面板（`agent-settings-page.tsx`、`agent-settings-surface.tsx`、`memory-settings.tsx`、`connection-settings.tsx`、`capture-permissions.tsx`）。
- 本地后端 Agent 关闭：组件行为用单测覆盖，浏览器验证用路由拦截。
- **前置第 1 步已由 Claude 完成（2026-11-09）**：8080 已用 `redesign-agent-auto` 的 JAR 重启，开发库已执行 V32 迁移，`GET /openapi.yaml` 含 `kind_resolved`。不要再重启 8080。直接从前置第 2 步（重新生成 api-client）开始，生成后先修复 `agent-center.tsx` 与测试夹具中因 `auto`、`requestedKind` 产生的类型错误，再与本任务的改动一起提交。
- 8080 的 Agent 已开启但没有配置模型，提交任务会返回 `AGENT_MODEL_UNAVAILABLE`。浏览器验证用路由拦截。
