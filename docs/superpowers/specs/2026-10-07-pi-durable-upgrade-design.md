# Pi 1.0.4 持久运行升级设计

## 目标与授权范围

用户明确要求同时升级 DontsKb 的 Pi 运行代码和 PiAgent 在线文章。升级固定采用正式发布的 1.0.4，不采用滚动 main。此变更属于执行底座迁移，保留现有产品行为；本轮不包含提交、推送或生产部署。

## 当前问题

现有 `pi-agent-core@0.85.1` 提供实验性的 AgentHarness、Session、lane 和 typed Write。1.0 从该包移除了这些接口，不能仅修改版本号。新的官方持久底座为 `@earendil-works/pi-durable`，模型访问仍由 `pi-ai` 提供，取消上下文由 Chord 提供。

## 方案

继续复用官方持久执行机制，迁移至 Pi Durable 1.0.4；不在应用中重新实现模型/工具循环。固定相关直接依赖版本，保留既有 AgentEngine 应用边界。

| 原职责 | 新接入 |
| --- | --- |
| 一段对话的 Pi Session/main lane | 独立 Storage 上的 Harness/root Conversation |
| Run operationId | Submission requestId，仍使用应用 Run ID |
| accept/drive/getResult | submit/wait/查找已有 Submission |
| transform_context | GenerationTask 请求钩子与可信提示区段 |
| before_run_end | GenerationTask 结束钩子及持久 memo 决定 |
| invocationId | Durable tool task 的稳定 ID，结合对话身份形成业务键 |
| lane.watch 与运行事件 | Conversation watch 与 Durable events，投影至既有应用事件 |
| typed Write PostgreSQL | Durable 原子 StorageWrite PostgreSQL 提交日志 |

### 持久化与历史

新存储通过官方 MemoryStorage 的验证和查询投影承接 Durable Storage 契约。PostgreSQL 保存追加的原子提交记录、存储版本、单调序号和身份分配信息。提交必须锁定本会话的存储头与权威 Run，并校验租约、fencingToken、Run 状态和预期序号；数据库事务成功后才能更新可见的内存投影。重新打开时按提交序号重建投影。此方式与官方 JSONL 的日志投影方式一致，启动成本随会话历史增长；本轮不额外实现一套归一化查询引擎。

数据库采用新增增量迁移，删除已获授权舍弃的旧 Pi 执行表。用户明确允许舍弃历史执行记录，并要求不保留胶水兼容层。新增迁移删除旧 Pi 执行表，新运行时从新存储开始；不转换旧会话、旧 checkpoint 或旧 operation。迁移终止旧 running/queued Run 并失效其写入所有权；waiting_confirmation 保留，以继续确认既有业务建议稿。Task、材料、建议稿和正式正文不删除。

### 业务与执行边界

- Task、材料、建议稿、正式正文及 applied receipt 保留现有业务权威。
- 每次请求重新投影可信 Task 状态与材料索引，原生 compaction 不代替业务存储。
- 普通请求和摘要继续使用 safeProviderFetch、动态密钥读取和单 Run 模型预算。
- 工具保持顺序执行；读取工具安全重放，写入工具继续使用稳定业务身份和回执。
- 完成检查仍由应用决定，同一持久边界重入返回同一决定；缺项反馈最多两次。
- 用户主动停止取消运行；观察者断开不取消持久工作。进程结束留待下一宿主恢复。
- 模型/工具步骤、用量与最终回答映射至现有事件，持久化失败不能伪报成功。
- 不修改公开 HTTP 契约或产品交互，不将运行时 Task 和业务 Task 合并。

## 考察过的替代路线

1. 保留 0.85.1：无法满足本次升级请求。
2. 只换至内存 Agent 再自建恢复：重新承担执行状态机与工具恢复，偏离复用官方 Harness 的方向。
3. 官方 Pi Durable：采用此方案；其 API 仍标为实验性，因此固定版本并以契约回归覆盖接入。

## 验证

先保留升级前测试基线，再以真实 Durable 和模拟模型传输验证接入。关键检查包括：多轮历史、重复 requestId、结束反馈后的最终回答、可信任务更新、稳定工具身份、安全/不安全重放、用户取消、宿主关闭恢复、事件落库失败、旧执行状态清除与业务数据保留、PostgreSQL 提交原子性和过期写入者拒绝。

数据库验证仅在本轮创建的隔离 PostgreSQL 测试环境使用显式 TEST_DATABASE_URL；不连接日常或生产库。运行受影响单元/HTTP/集成测试、API 类型检查、生产产物检查、边界检查和 diff 检查。

## 文章

沿用“先大纲、再正文、最后图”的写作顺序。文章统一以 Pi 1.0.4 的公开接口解释机制，删除 DontsKb 0.85.1 的版本对照与实现专章，改成通用应用接入与交付边界。保留来源、实验性标识和能力限制；使用自身 CLI 的 prepare/preview/commit 更新，保存备份并读回核对。

## 依据

- https://github.com/earendil-works/pi/releases/tag/v1.0.4
- https://github.com/earendil-works/pi/blob/v1.0.4/packages/agent/CHANGELOG.md
- https://github.com/earendil-works/pi/blob/v1.0.4/packages/durable/README.md
- 实际 npm 1.0.4 包的公开类型与实现；现有 `docs/agent-runtime.md` 与应用边界。
