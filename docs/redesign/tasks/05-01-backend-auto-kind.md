# 05-01 后端 kind=auto（DontsKb-server）

**工作树**：`/Users/donts/Desktop/DontsKb-server-agent-auto`，分支 `redesign-agent-auto`（后端仓库，不是 DontsKb-redesign）。

执行 [子项目 5 计划](../../superpowers/plans/2026-11-08-redesign-05-agent.md) 的 **Task 1**。先通读计划的 Global Constraints 和 Task 1 的“设计（已定）”，再读后端仓库的 `AGENTS.md`、`docs/agent-runtime.md`、`docs/testing.md`。

- 设计要点：先判断类型并持久化，再沿用该类型原有的 harness、ACL、提案与完成校验；不要做“一个 harness 装全部工具”。
- 不重启 8080，不改 DontsKb-redesign，不合并 main，不推送。
- 交付报告列出：新迁移号、新事件名与载荷、OpenAPI 改动位置、每条验证命令的实际结果。
