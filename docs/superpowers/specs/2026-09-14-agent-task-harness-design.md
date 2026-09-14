# 基于 Pi AgentHarness 的知识任务架构

状态：2026-09-14 已完成首期核心接入，尚未提交或部署。高级任务材料与进度 UI 仍是后续范围。

## 1. 设计结论

内置助手采用 **Pi AgentHarness + 单个主 AgentLane + DontsKb 知识任务契约**。Pi 提供完整的执行与持久运行机制，DontsKb 提供知识工作目标、材料、质量检查和人工审批。直接按照官方 API 接入，不先设置“验证官方功能是否存在”的实验阶段，不再自行拼装通用 Agent Harness。

目标流程：理解要求 → 按需规划 → 检索/阅读/写作循环 → 检查任务结果 → 必要时继续 → 交付回答或提交修改预览 → 用户确认后核实回执。阶段可回退、可省略；简单回答没有额外规划模型调用。

本轮架构选择已经确定为 AgentHarness。实施中的适配测试用于保证 DontsKb 集成正确，不再承担路线选型。若出现官方文档未说明的真实阻塞，先报告具体差异再调整，不默认退回自建框架。

## 2. 官方资料与版本

按发布标签阅读官方资料；避免把 main 中的未来设计当成已发布能力。v0.85.1 标签没有后来补入的 Harness 说明文档，因此实现以该标签的发布说明、公共源码类型和实际发布包声明为准：

- [v0.85.1 Release](https://github.com/earendil-works/pi/releases/tag/v0.85.1)：发布版本与变更。
- [AgentHarness 公共 API](https://github.com/earendil-works/pi/blob/v0.85.1/packages/agent/src/harness/agent-harness.ts)：create、lane、accept、drive、watch、hooks 与恢复类型。
- [Session/Storage 公共类型](https://github.com/earendil-works/pi/blob/v0.85.1/packages/agent/src/harness/session/types.ts)：commit、entries、values、lists、usage 与查询契约。
- [Skills](https://github.com/earendil-works/pi/blob/v0.85.1/packages/agent/src/harness/skills.ts)、[摘要](https://github.com/earendil-works/pi/blob/v0.85.1/packages/agent/src/harness/compaction/compaction.ts)：资源调用与原生压缩实现。

2026-09-14 registry 的 pi-agent-core/pi-ai latest 均为 0.85.1，项目固定和本地安装版本也是 0.85.1。用户允许升级；实施时查询最新稳定发布，阅读对应 changelog、同步固定兼容版本。没有新版则不改依赖；不以升级为理由延迟架构实现。

已发布公共类型明确包含操作图、lane runtime、lane.watch/watchSession 与 usage；Pi 没有提供 DontsKb 所需的 PostgreSQL 后端、知识库搜索和现有 Langfuse 产品投影：

| 官方边界 | 本项目处理 |
| --- | --- |
| watchSession 与 lane.watch 已发布 | 首期执行只使用 main lane；公共进度 UI 后续接 lane.watch |
| 官方搜索未实现 | 保留现有知识库搜索与会话搜索 |
| 官方完整 telemetry 未实现 | 保留现有 OTel/Langfuse 适配，从已提交事件与用量账本生成观测 |
| PostgreSQL 分区后端是未来设计 | 实现官方 Storage 契约的普通 PostgreSQL 适配，不引入分区方案 |
| v4 存储格式仍可能变化 | 新存储记录 piVersion/storageVersion，固定版本；升级写显式转换，不让旧 session 被新格式静默重解释 |
| 单写入拥有者由宿主管理 | 保留 DontsKb 会话租约和 fencing；Harness 不替代跨进程所有权 |

## 3. 架构分工

```mermaid
flowchart TD
    UI[助手界面] --> Host[DontsKb 会话宿主与任务服务]
    Host --> Harness[Pi AgentHarness]
    Harness --> Lane[main AgentLane]
    Lane --> Loop[Pi 模型与工具循环]
    Loop --> Knowledge[知识工具与工作材料]
    Loop --> End[before_run_end：结果检查]
    End -->|具体缺口| Loop
    End -->|建议稿就绪| Proposal[现有不可变提案]
    End -->|回答满足要求| Answer[交付回答]
    Proposal --> Confirm[用户确认]
    Confirm --> Writer[现有业务写入与回执]
    Harness --> Session[Pi Session]
    Session --> PG[PostgreSQL Storage 适配]
    Writer --> Task[任务状态与完成事实]
    Host --> Task
```

| 对象 | 权威职责 |
| --- | --- |
| DontsKb Conversation | 所有者、工作区、列表、标题、归档和历史 UI |
| Pi Session | 执行会话的消息树、队列、操作状态、摘要、用量账本 |
| main AgentLane | 当前上下文路径、模型配置、一个活动 operation |
| Pi operation | 一次运行、摘要或导航的可恢复执行；终止不等于业务完成 |
| DontsKb Task | 用户目标、范围、完成条件、材料引用和业务结果 |
| DontsKb Proposal/Receipt | 不可变预览、人工确认、正式写入与幂等证明 |

一个 Conversation 绑定一个新引擎 Session，初期只使用 main lane；多个 Task 在其中顺序进行，一个 Task 可跨多个运行与用户反馈。lane 不是任务数据库，也不等于多 Agent。

## 4. 直接复用的 Pi 能力

| 需求 | 官方能力 | DontsKb 补充 |
| --- | --- | --- |
| 接收与执行分离 | lane.accept + lane.drive | HTTP 幂等受理、Run/operationId 关联和调度 |
| 正常收尾前检查 | before_run_end 返回 followUp | 目标覆盖、交付物和回执检查 |
| 运行入口与请求上下文 | before_run、systemPrompt、transform_context、entryProjectors | 用户范围、冻结材料、可信工作方法 |
| 任务工具 | AgentHarnessTool、toolContext、invocation | 知识工具与权限、内容编译 |
| 工具重放 | replay safe/never、稳定 invocationId、memo | 每类工具的明确重放政策和业务幂等 |
| 历史与恢复 | Session entries/values/lists、operation 状态机 | PostgreSQL 后端和宿主独占所有权 |
| 长上下文 | 原生 compaction、保留尾部、overflow 恢复 | 任务目标与未完成事项的保留规则 |
| 工作方法 | resources.skills、loadSourcedSkills、formatSkillInvocation、lane.skill | 三类可信知识工作方法及按需读取工具 |
| 用户中途输入 | steer/followUp/nextRun 持久 inbox | 新任务与调整当前任务的产品语义 |
| 快照与流 | lane.watch、reduceLaneSnapshot | 公开 DTO、SSE、UI 状态与脱敏 |
| 用户停止 | requestAbort(expectedOperationId) | 权限与任务状态映射 |
| 进程卸载 | harness.close | 所有权释放；不把卸载误当用户取消 |

删除上一版“turn_end 检查 + 应用反馈队列 + shouldStopAfterTurn + 自己拼接 continue”的设计。before_run_end 会把反馈与继续运行一同持久化，应用不再维护第二份模型反馈队列或恢复状态机。

## 5. 一次知识任务的流程

### 5.1 接收任务

保存用户原始消息和冻结上下文，记录任务目标来源；通过受理记录分配稳定 UUIDv7 operationId，再调用 lane.accept。只有 Pi 已受理，或应用已持久化明确的排队状态，HTTP 才返回相应成功回执。受理过程崩溃时通过 operationId 查询并完成映射，不无条件重复 prompt。

普通新问题创建新任务，等待前一任务的活动运行结束；显式“继续/调整”关联原任务。不通过自动分类器把用户新问题误判成追加授权。任务目标包含原始请求、交付类型（回答/建议稿/正式修改）、范围引用、完成条件和目标 revision。模型提出工作分解，不能扩大用户授权；不清楚的重要交付差异才询问。

### 5.2 按需规划与执行

简单问答直接进入 Pi 循环。多材料综合或多步骤修改通过任务工具记录简短工作清单与缺口，随后主 Agent 自主选择搜索、阅读、写作或检查。第一期仅一个 Agent，工具先保持 sequential。

工作方法采用可信 Skills：知识问答、内容修改、研究整理。启动时只提供方法目录，模型需要时通过 load_work_method 读取指定方法内容；显式预设任务可以在空闲 lane 用 lane.skill 发起。不要在活动运行中调用 lane.skill 开启第二次运行。Skills 提供方法和质量标准，不是强制固定流水线。

### 5.3 结果检查与继续

在 before_run_end 读取当前 Task 及候选结果：有具体缺口且预算允许时返回 followUp，Pi 将反馈与下一轮衔接持久化；满足要求、等待人确认或无法继续时不追加反馈。每个正常完成边界最多给出两轮修正反馈；以 operationId + 当前 tip/候选 revision 记录幂等检查决定，重入同一边界不多计次数。

该 hook 仅在正常结束边界调用，异常、取消或摘要失败需要独立状态映射。官方普通 hook 异常可能被忽略，**不能靠抛出 before_run_end 错误阻止业务完成**：缺少成功检查记录的 Pi completed operation 仍是业务结果未核实，Task 不得自动完成。

确定性检查包括目标 revision、交付物存在、引用归属、必要步骤失败和写入回执。语义覆盖由明确 rubric 自检，记录为模型判断，不声称程序证明了文章正确。简单纯回答可由结束检查处理，不强制额外 submit 工具往返；有工作清单或修改要求的任务提交结构化候选结果。

### 5.4 交付与确认

回答目标：检查通过后 completed。仅要建议稿：预览就绪可完成任务，明确尚未保存。要求正式修改：提案就绪为 waiting_confirmation，Pi operation 可以正常结束，人工等待不保留模型活动时间。用户确认后，现有写入路径生成权威回执，任务服务核对所有必要结果再完成。

继续调整生成新目标/成果 revision，绑定既有提案快照；旧版本回执不能完成新版目标。冲突与过期显示需重新生成；用户拒绝为 cancelled，除非同时明确要求调整。

## 6. 状态、预算与工作材料

Task 状态：active、waiting_input、waiting_confirmation、completed、blocked、cancelled。reading/drafting/checking 是展示阶段，不驱动固定流程。Pi completed 只表示执行结束；Task completed 要有对应目标 revision 的检查结果或回执。

保留每次用户授权 Run 的 12 次模型请求、32 次工具调用、300 秒活动执行上限。摘要、重试、内部反馈同样记入预算；进程重启不重置计数，暂停时不累计活动时间。预算在实际 Models/provider 请求适配与工具执行适配处持久化预留，不能仅放在会忽略异常的 before_request hook。未知模型请求可能已经计费：保留预留额度及未知用量说明，不当成免费。用户明确继续才创建新的授权执行预算，Task 总用量持续累计。

工作状态分两种：

- Task 是业务权威，单独领域表保存目标、状态、验收和引用；不复制 Pi operation、消息树和队列。
- 任务材料是 evidence/note/draft 的追加版本，先做最小文字材料；大型成果按 ID 分页读取，正文最终仍走现有内容格式与提案。note 只保存工作事实，不保存隐藏推理。

证据由真实读取结果产生：绑定 document revision、contextId 或网页来源，模型不能把笔记标成核验引用。材料初始限额：每任务 100 条、每条 64 KiB、总计 1 MiB；单页 12,000 字符。资源归属、保留引用、会话删除与备份纳入现有管理。

Pi 原生摘要负责控制历史窗口；transform_context 只做有界、请求级投影，不每轮改写全部历史。任务目标和最新进展可从 Task 重新读取，在需要时追加当前版本上下文；避免每轮在历史头部插入变化摘要破坏前缀缓存。压缩不删除完整历史，也不丢失不可替代的冻结草稿。

## 7. 存储与宿主适配

实现官方 Storage 的 entries、values、lists、usage ledger 及查询/commit 契约，使用普通 PostgreSQL 表。Pi 定义 operation 状态与命名空间，适配器只做事务、序号、索引、查询和生命周期，不重实现状态机。应用不得写保留的 pi.* 控制地址。

原子 commit 必须覆盖同批 entry/usage/value/list 操作，按序分配 session-wide seq；不能把临时 pending 数据与正式 entry 同时保留。索引至少覆盖 session+id、session+namespace+key+seq、父链、session+seq；首期采用递归父链查询与有界分页，不承诺官方未来分区性能。

宿主继续拥有每会话独占租约，所有后端写入检查 fencing；失去所有权关闭旧 Harness 并阻止其结果提交。接管前停止旧驱动，不能把数据库 fencing 当成阻止所有外部副作用的保证。不同会话可由不同宿主处理，单会话初期单 main lane。

工具政策：只读工具声明 safe，读取结果仍带版本；提案/材料创建初期声明 never 并以 invocationId 做业务幂等，在未知结果时由回执查询恢复。后续只有确认整项重放安全才改 safe。provider toolCallId 可能重用，不能作为跨轮唯一幂等键。Pi 不承诺外部 exactly-once；正式写入继续只在用户确认路径进行。

关闭网页只断开观察；关闭 Harness 不写取消；用户停止显式 requestAbort；重启后由宿主读取 open operations 并 drive 同一 operation。技术重试由 Pi 处理，宿主只根据等待结果安排下一次 drive，不另写重试循环。恢复不会增加预算，明确取消的任务不会自动重启。

## 8. 模型连接、事件与破坏性切换

通过 pi-ai Models 注册当前兼容 Responses 连接，所有普通请求、摘要和重试复用现有 safe-provider-fetch 与加密凭据解析，禁止旁路到默认网络客户端。一个 Run 冻结 provider/model 配置；lane 既有配置不会被 create 的 seed 覆盖，空闲接受下一次任务前明确应用新的绑定。

lane.watch 提供快照再订阅，服务端用官方 reduceLaneSnapshot 维护运行投影；Web 只消费 DontsKb 公共 DTO，不依赖 Pi 内部类型。run_end/compaction_end/run_suspend 分开映射；SSE 断线从 lane 快照恢复。Langfuse 保留运行与审批分 trace，Pi usage ledger 映射用量，不重复累计现有事件的 token。事件监听失败不能回滚 Pi 已提交事实，UI/任务投影必须能通过 snapshot/result 重建。

所有会话的新请求直接使用 Harness。旧 checkpoint 不导入、不读取、不双写，也没有旧引擎回退；旧消息仍可作为产品历史显示，但不会自动进入新模型上下文。已有提案与正式写入回执继续由业务表处理，因为它们是用户确认事实，不是旧模型运行状态。

格式 4 不稳定带来升级成本，因此新表记录 piVersion/storageVersion；不匹配时明确拒绝继续写入。后续升级采用新增迁移或显式转换，不静默重解释已有 Harness 数据。

## 9. 实施与验收范围

第一阶段：接入 Harness、PostgreSQL、Models、lane.watch 与现有知识工具，保持审批和用户体验；同时打通最小任务完成检查，避免只交付一次底层替换。

第二阶段：加入可信工作方法、复杂任务进展、证据/草稿材料和完整上下文策略。

第三阶段：依据实际任务质量再引入独立评审、独立读取并行或研究子 Agent；均不作为本计划隐含内容。

实现时测试我们的适配边界：事务与归属、重复受理、未知工具结果、取消与恢复、冻结上下文、确认回执、模型传输和 UI 快照。无需复制 Pi 自己整套操作状态机测试，也不安排前置可行性项目。

模型评估采用 12 场景：简单问答、核验引用、草稿总结、长文分页、局部润色、三文综合、联网冲突、提案调整、版本冲突、参数修复、提前结束、重启恢复。旧/新使用相同模型与合成材料，每场景 3 次；检查完成质量、越界、引用、token、耗时与恢复。业务安全项全部通过；简单任务模型调用中位数不增加；复杂任务成功次数较旧基线提高后逐步启用。小样本是发布判断材料，不声称统计显著。

详细安排见[实施计划](../plans/2026-09-14-agent-task-harness.md)。
