# 派生子 Agent：可观测、可控与按需详情

[首页](../../README.md) / [文档中心](../README.md) / Agent 设计

父任务在需要将独立调研或审阅工作并行拆分时，通过 `delegate_tasks` 派生单层子 Agent。交互稿见 [DontsKb · 子 Agent 交互设计](https://stitch.google.com/projects/15938231251672752113)（[桌面运行态](https://stitch.google.com/projects/15938231251672752113?node-id=a3a123c863e34058a9a88b8ce665f3a9) · [失败诊断态](https://stitch.google.com/projects/15938231251672752113?node-id=a61df11e618044b1928f6b1f030f0d50) · [窄屏与迷你面板完成态](https://stitch.google.com/projects/15938231251672752113?node-id=ea749c68b6ab4d8190df125e62c28246)）。

## 核心原则：推轻摘要、拉全详情

1. **主会话零噪音**：主会话 SSE（`GET /api/v1/agent/conversations/{id}/events`）不广播子 Agent 的逐 token 思考流、正文流或工具入参/返回正文，也不写入主事件表的细粒度过程。仅在子任务状态切换或单步工具起止时，通过既有 `task` 摘要同步极轻量的 `AgentDelegatedTask` 字段（`role`、`status`、`currentActivity`、`iterationCount`、`toolCallCount`、`traceVersion`、`durationMs`、`errorCode`、`errorMessage`）。
2. **点开才按需拉取**：只有当用户在 Web 或 Flutter 客户端点击某张子任务卡片进入侧栏/抽屉详情时，才调用 `GET /api/v1/agent/tasks/{id}/delegated/{childId}?afterStep={n}` 读取完整目标、传入背景 `context`、按步骤记录的轨迹、关联冻结材料和不截断的完整正文。运行中停留在侧栏时，仅监听主 SSE 中该子任务的 `traceVersion` 变化增量拉取 `afterStep` 之后的新步骤，不额外占用 SSE 连接；未打开详情时零额外请求。

## 后端执行与容错边界

- **原生事件直驱**：`DelegateTasksTool` 直接通过 AgentScope `ReActAgent.streamEvents(...)` 驱动子 Agent，替代不透明的 `SubAgentTool` 包装，实时记录思考摘要、工具调用步和耗时，并按 `AgentResultEvent` 核验终态。
- **合理超时与轮次**：单子任务超时按 `min(父任务剩余时间, max(300s, 模型单次请求超时 × 2))` 封顶 600s，并显式透传 `modelExecutionConfig`；迭代上限为 **12 轮**。
- **分类错误与日志**：所有失败与取消均打结构化 `log.warn`，并映射为明确 `errorCode`（`timeout`、`max_iterations`、`budget_exhausted`、`model_gate_timeout`、`model_error`、`empty_result`、`cancelled_by_user`、`parent_cancelled`、`internal_error`）和脱敏中文 `errorMessage`。
- **弹性配额**：单次 `delegate_tasks` 调用最多 3 项并行；单个 `goalRevision` 累计最多 9 项；唯一指纹仅约束 `running` / `succeeded` 状态，允许失败或取消后重派同一目标。
- **防静默截断与上下文折叠**：子 Agent 完整正文超过 4,000 字时写入 `ExecutionResults` 得 `fullResultRef`，回传父 Agent 的 JSON 显式携带 `truncated: true`、`fullResultRef` 与 `totalChars`，侧栏详情接口直接读出全文（上限 64KiB）。子 Agent 开启 `ToolResultProjection` 并装配 `read_execution_result`，避免多页长文撑爆上下文。
- **只读工具边界**：仅在父任务 `CapabilitySnapshot` 交集内开放只读、零审批工具：`search_knowledge`、`read_document`、`read_capture`、`search_references`、`open_reference`、`read_execution_result`。仍禁止写入、审批、Tavily 外网、MCP、沙箱执行与嵌套派生。
- **运行中单停**：`POST /api/v1/agent/tasks/{id}/delegated/{childId}/cancel` 经归属校验后标记数据库状态并触发进程内 `ActiveDelegatedRunRegistry` 取消信号，仅停止该子任务，不影响兄弟子任务与父任务继续汇总。

## 跨端 UI / UX 规范（Web & Flutter 对齐）

- **主对话区（左 / 主流）**：2~3 行紧凑卡片，依次展示角色标签、状态徽章、等宽 `轮次 · 耗时`、单行截断 `goal`、实时一行 `currentActivity`（或失败保留材料提示 / 完成一句预览），以及行内轻量动作（运行中 `单停` / 失败 `重试`）。点击任意卡片在右侧分栏（桌面）或抽屉/二级页（窄屏与 `⌘J` 面板）打开，选中卡片高亮边框。
- **右侧工作区 `subagents` Tab（Web `WorkspacePane` & Flutter `AgentWorkspacePane`）**：
  - 顶部同批切换带横向列出同轮全部子任务芯片，支持侧栏内横切与「定位到对话」。
  - 头部展示完整 `goal`、默认折叠的 `传入背景 (context)`、状态指标与局部按钮（`停止此子任务` / `带此目标重新委派` / `基于此结果追问` / `复制全文`）。
  - 失败态首屏置顶温和暖错色诊断横幅（明确错因、已保留的冻结材料说明、重跑动作与折叠技术诊断）。
  - 轨迹复用现有 Cuelark（Web）与原生时间线（Flutter）组件；完成且有产出时轨迹默认折叠让位给完整 Markdown 正文，运行中与失败态保持展开。
  - 底部「已冻结材料」芯片点击直接切换至工作区 `文件` Tab 预览对应冻结材料。
