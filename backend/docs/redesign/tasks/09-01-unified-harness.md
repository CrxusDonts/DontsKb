# 09-01 统一执行入口（DontsKb-server）

**工作树**：`/Users/donts/Desktop/DontsKb-server-unified`，分支 `agent-unified`。

执行 [统一 Agent 计划](../../superpowers/plans/2026-11-10-unified-agent.md) 的**任务 1**。先通读 `docs/superpowers/specs/2026-11-10-unified-agent-design.md` 全文和计划的全局约束，再读 `AGENTS.md`、`docs/testing.md`。

## 要做的事

- `TaskKind` 增加 `AGENT("agent")`。`fromCode` 接受 `agent` 和五种旧值，`auto` 与未知值同样抛 `INVALID_INPUT`。
- `TaskSubmission.normalize`：缺省类型为 `agent`；传入 `auto`、五种旧值或未知值都拒绝（400）。旧值只留在历史数据里。
- 新迁移 V33：`agent_tasks` 的两个 kind 检查改为允许 `agent` 加五种旧值；把已有 `kind='auto'` 或 `requested_kind='auto'` 的行更新为 `agent`。
- 新建 `AgentToolCatalog`，集中列出设计文档第 3 节的全部工具名，引用各工具类里已有的常量，不写字符串字面量。
- `TaskExecutionMiddleware`：`lease.kind()` 为 `agent` 时只放行目录内工具，其余保持原判断。
- `HarnessFactory.agent(...)`：装配目录中全部工具，读取类 ALLOW、写入类 ASK，系统提示词用设计文档第 8 节原文，构建后断言工具集合恰好等于目录。
- `AgentScopeEngine`：`agent` 走新入口。删除 `TaskKindResolver` 及其调用和测试，不再产生 `kind_resolved` 事件。
- `TaskLifecycle`：`agent` 类型只按 `TaskPolicy.answerComplete` 判断完成，不进入 `editComplete`、`researchComplete`，不调用 `CompletionReviewer`。

## 不要做的事

- 不改五种旧类型的执行路径。
- 不实现 `prepare_document_create`（任务 2）。
- 不改事件推送（任务 3）。
- 不重启 8080，不合并，不推送。

## 验收

`./mvnw -pl agent -am test` 与 `./mvnw -pl backend-app -am test` 都通过。

交付报告写明：V33 的最终 SQL、`AgentToolCatalog.NAMES` 的实际成员、删除了哪些类和测试、每条验证命令的结果。

**提交信息：** `feat(agent): 用统一工具集取代按类型分派`
