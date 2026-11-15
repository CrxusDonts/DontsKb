# 统一执行入口验收（任务 09-01）

历史编号说明：下文旧 Vxx 已并入当前 V1，SQL 链接指向当前基线；本记录仍保留当时的日期、SQL 背景与验收结果，不表示在新基线重跑。

日期：2026-11-10。工作树：`DontsKb-server-unified`，分支：`agent-unified`。
范围为[任务 09-01](../redesign/tasks/09-01-unified-harness.md)，仅执行统一 Agent 计划的任务 1。

## 实现结果

新任务显式或缺省使用 `agent`，`auto`、五种旧值、未知值均返回400。
历史五类型继续使用原 harness、工具、复核与完成条件。通用任务采用固定工具目录、设计第8节原文提示词，最多12轮；
普通文本输出仅按 `TaskPolicy.answerComplete` 的通用条件完成，不调用 `CompletionReviewer`。
待确认、取消、失租、目标修订与预算边界保留。通用任务的提案按工具名分发到原产品审批服务，并按目标修订隔离检查点。

新建页面工具与提案、思考事件、事件通知推送、前端和端到端脚本属于后续任务，未在本次实现。
没有重启8080、合并或推送；真实HTTP仅使用本次临时进程和随机端口。

## V33 最终 SQL

文件：[V33__agent_unified_kind.sql](../../backend-app/src/main/resources/db/migration/V1__initial_schema.sql)。

```sql
-- 先撤下旧约束，再把尚未解析的自动任务接入统一执行入口。
ALTER TABLE agent_tasks DROP CONSTRAINT agent_tasks_kind_check;
ALTER TABLE agent_tasks DROP CONSTRAINT agent_tasks_requested_kind_check;
UPDATE agent_tasks SET kind = 'agent' WHERE kind = 'auto';
UPDATE agent_tasks SET requested_kind = 'agent' WHERE requested_kind = 'auto';
-- requested_kind 仅保留历史投影，新任务不再显式写入或依赖该列。
ALTER TABLE agent_tasks ALTER COLUMN requested_kind SET DEFAULT 'agent';
ALTER TABLE agent_tasks ADD CONSTRAINT agent_tasks_kind_check
    CHECK (kind IN ('agent','answer','research','edit','collect','action'));
ALTER TABLE agent_tasks ADD CONSTRAINT agent_tasks_requested_kind_check
    CHECK (requested_kind IN ('agent','answer','research','edit','collect','action'));
```

迁移先撤下旧约束，再转换双列中的 `auto`，最后恢复收紧约束。
五种已解析历史类型不转换；`requested_kind` 列和历史投影保留，新任务不再显式写入，也不再用于幂等比较。

## 实际工具目录

`AgentToolCatalog.NAMES` 为以下10个不可变成员；引用工具类常量，不在目录重复字符串名称：

| 工具 | 权限 |
| --- | --- |
| `search_knowledge` | ALLOW |
| `read_document` | ALLOW |
| `read_document_structure` | ALLOW |
| `prepare_document_edit` | ASK |
| `read_capture` | ALLOW |
| `create_capture_note` | ASK，沿用受理前收集授权 |
| `list_connection_tools` | ALLOW |
| `query_connection` | ALLOW，仍须真实连接授权 |
| `list_connection_actions` | ALLOW |
| `prepare_connection_action` | ASK |

构建后的工具名集合必须与目录完全相等，缺项或多项都失败。
`plan_enter`、`plan_write`、`load_skill_through_path` 与宿主工具不属于统一入口。
历史研究路径仍保留原计划与可信技能。

## 删除与调整

删除类与测试：

- `infrastructure/engine/TaskKindResolver.java`。
- `application/task/dto/TaskKindResolution.java`。
- `TaskKindResolverTest.java`。

删除 `TaskStore`、`MybatisTaskStore`、`AgentMapper` 的 `resolveKind` 和引擎调用点，不再生产 `kind_resolved`。
删除持久化验收中的 `autoResolutionIsFencedDurableIdempotentAndNeverRepeatedAfterSteerOrResume`、
`failedResolutionEventRollsBackKindUpdate`、`expiredLeaseCannotPersistAutoChoiceOrEvent` 三个分类专属测试，
以通用完成与幂等验收替换；原有租约、回滚、过期、历史类型回归仍保留。
`EditHarnessTest` 去除自动分类前奏，保留历史编辑的 ASK、确认及回执恢复检查。
事件载荷及历史事件读取未删除，事件约束整理留给任务3。

## 验证

验证使用 Java 25.0.3 与仓库 Maven Wrapper，无真实模型密钥。最终命令及结果如下：

| 命令 | 结果 |
| --- | --- |
| `./mvnw -pl agent -am test` | 通过，含依赖模块共405项，0失败/错误/跳过 |
| `./mvnw -pl backend-app -am test` | 通过，含依赖模块共549项，0失败/错误/跳过 |
| `./mvnw -pl backend-app -am verify -Pagent-integration -DskipTests=false -Dit.test=AgentPersistenceAcceptanceIT,AgentExternalActionAcceptanceIT -Dfailsafe.failIfNoSpecifiedTests=false` | 通过，33项真实适配验收，0失败/错误/跳过 |
| `./mvnw -pl backend-app -am verify -Pintegration -Dit.test=UnifiedAgentIT -Dfailsafe.failIfNoSpecifiedTests=false` | 通过，3项真实JAR HTTP及迁移验收，0失败/错误/跳过 |
| `python3 scripts/check_docs.py` | 108篇文档，0个失效本地链接 |
| `git diff --check` | 通过 |

真实适配命令由本次临时驱动 `/tmp/run-unified-jdbc.py` 注入专用 PostgreSQL、Redis 和回环合成 MCP 配置；
容器名/数据库随机生成，驱动结束后只清理本次资源。最终日志保存在
`.local/verification/unified-0b3ee709ebff/jdbc.log`，没有读取日常数据库或 `.env`。

`UnifiedHarnessTest` 的6项快速回归覆盖10工具白名单和预算预留、越界拒绝、真实工具集相等、原文系统提示词、
ASK边界、读取直行、单次模型回答不复核与目标修订检查点隔离。
`AgentPersistenceAcceptanceIT` 同时运行 `edit/agent` 的文章确认回执与 `collect/agent` 的收集授权/撤销场景；
外部操作测试同时保留历史 `action` 回归与通用任务确认前不派发场景。

`UnifiedAgentIT` 使用 Testcontainers 的本次专用 PostgreSQL/Redis/S3 和随机端口的正式JAR：
实际HTTP验证缺省与显式agent的202、同操作重放、五旧值/auto/未知值的400、最终modelRequests=1、
没有kind_resolved；收集提案在确认前无条目，确认后恰有一条，重复确认不重复写入，恢复后完成且累计2次模型请求。
迁移用另一份本次空数据库先迁移至V32，写入auto和五种旧类型，再升V33，检查双列转换、历史不变与数据库真实23514拒绝。

失败到通过的证据：`TaskPolicyTest` 首先出现2失败/1错误，证明原默认与旧类型准入不符合新契约；
真实JDBC首轮33项中3个agent分支被旧kind守卫拒绝，扩展守卫后33项全部通过。
HTTP测试初版曾重复初始化基类已有测试账号、使用错误的收集标题列名；分别改为复用基类账号和实际 `user_title` 后3项全部通过。
没有未解决的测试失败。


## 实现裁定与限制

- 任务1排除 `prepare_document_create`；目录使用当前10个工具，不放占位工具。若提前装配不存在的工具会使集合断言失败。
- `KnowledgeTools` 原先没有工具名常量，先提取 `SEARCH` / `READ` 再由目录引用；保持现有名称和行为。
- V33 同时把 `requested_kind` 默认改为 `agent`，避免停止显式写入后，新任务历史投影错误显示 `answer`。
- 将三个提案入口的旧类型守卫扩展为接受 `agent`，并让其检查点按目标修订隔离；否则统一写入被拒绝或可能恢复旧目标的审批。
- 技能的任务脚本不能识别计划中的中文任务标题，按任务文件手动维护记录，执行范围仍限任务1。

独立静态审查未发现 Critical / Important / Minor 代码缺陷。后续可补同批混合读工具与多种写工具的恢复组合；当前未发现该场景的具体缺陷。
真实模型、真实外部MCP、前端引用链接行为和部署不属于本次证明。没有生产迁移或生产开关修改。
