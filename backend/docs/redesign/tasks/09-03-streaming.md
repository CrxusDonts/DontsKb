# 09-03 思考过程与实时推送（DontsKb-server）

**工作树**：`/Users/donts/Desktop/DontsKb-server-unified`，分支 `agent-unified`。前置：09-02 已提交。

执行 [统一 Agent 计划](../../superpowers/plans/2026-11-10-unified-agent.md) 的**任务 3**，并读设计文档第 7 节。

## 要做的事

- 新迁移 V35：`agent_events_kind_check` 增加 `thinking_delta`；历史 `kind_resolved` 行改为 `activity` 后从检查里去掉 `kind_resolved`。
- `AgentScopeEngine.consume` 识别思考增量，调用新的 `tasks.thinking(lease, text)`。思考文本单独累计，上限 65536 字节，超出后停止记录但任务继续，不写入回答字段。
- 新建 `EventSignal`：按会话一个通知通道，用 `ConcurrentHashMap`，不引入新依赖。事件落库成功后发信号。
- `AgentEventsController.observe`：发完积压后等待信号，最多 15 秒；收到立即续读，超时发心跳。删除 `Thread.sleep(1000)`。连接结束时注销等待。
- 思考和回答都用 `EventPayload.text`，不新增载荷字段。

## 不要做的事

- 不改 24 秒连接窗口。
- 不动前端仓库。
- 不重启 8080，不合并，不推送。

## 验收

计划任务 3 的三条测试都有对应用例并通过。`./mvnw -pl agent -am test` 与 `./mvnw -pl backend-app -am test` 都通过。

交付报告写明：思考事件的产生位置、`EventSignal` 的等待与注销方式、观察者时延测试的实测数值。

**提交信息：** `feat(agent): 实时推送事件并展示思考过程`
