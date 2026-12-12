# DontsApp Agent 的 Java 工程结构

[首页](../../../README.md) / [后端文档](../README.md) / 设计记录

> [!NOTE]
> **已实施设计记录**：本文提出的单轨执行、`TaskRunner`、`RunLease`、`WorkRef`、`ToolDispatcher` 及按能力拆分存储端口的主体方案已落地，正文保留当时的提案背景与拆解过程。现行模块结构、并发租约与运行配置以 [架构现状](../architecture.md) 和 [Agent 运行架构与实现](../agent-runtime.md) 为准。

2026-11-25 · 设计提案。以单一新契约替换现有 Agent 契约，Java、OpenAPI、Web、Flutter 和测试一起切换。

希望维护者可以直接回答三个问题：加一个工具要改哪里？一次运行为什么被判为“完成”？接手一个失去租约的任务，谁有权写回结果？目前回答这些问题，都需要顺着框架、worker 和数据库实现来回找。

**保留一个 `agent` Maven 模块，继续使用 AgentScope。把“这次工作怎样执行、怎样结束”交给应用层，把“第三方框架怎样完成一次调用”交给适配器，把“状态怎样原子提交”交给拥有这个用例的事务。** 沿用仓库既有的层内按功能分包约定。[模块决策 ADR 0013](../decisions/0013-consolidate-business-modules.md) · [后端架构约定](../architecture.md)

## 现在哪里难维护

按本地 `21413d486` 的 `backend/agent/src/main/java` 统计，共 524 个 Java 文件。下面四处直接影响修改范围，行数仅帮助定位。

| 源码事实 | 带来的具体问题 |
| --- | --- |
| `AgentScopeEngine` 共 793 行，既创建模型和 Harness、组装工具、消费 SDK 事件，也检查文章候选和作品能否收口。`AgentWorker` 另行选择文档工作流、检查设备会话并决定何时提交结果。 | 修改“已交付文件、仍有草稿”该怎样结束，必须同时理解 SDK 循环与 worker 的结束路径。[引擎](../../agent/src/main/java/com/donts/backend/agent/infrastructure/engine/AgentScopeEngine.java) · [worker](../../agent/src/main/java/com/donts/backend/agent/infrastructure/execution/task/AgentWorker.java) |
| `MybatisTaskStore` 共 957 行，承担会话快照、任务领取、预算、流、执行历史和材料读写。`TaskStore` 通过多层接口继承组合这些能力。现有架构测试要求一个适配器实现生产调用方依赖的这些接口。 | 调用方类型已经变窄，实际实现仍很难独立替换。增加一个材料查询，也可能牵动整个任务存储的装配和测试。[存储实现](../../agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/task/MybatisTaskStore.java) · [现有架构测试](../../backend-app/src/test/java/com/donts/backend/bootstrap/TaskCapabilityArchitectureTest.java) |
| `WorkspaceCheckpoints` 和 `AgentSkills` 分别返回定义在基础设施包中的 `ArchiveRestoreTarget` 和 `SkillMountTarget`。`SkillContentValidator` 直接调用 AgentScope 的 Markdown 解析器。 | 调整沙箱传输或替换解析器会影响应用层签名或校验测试。这三处可以独立修正。[检查点](../../agent/src/main/java/com/donts/backend/agent/application/sandbox/WorkspaceCheckpoints.java) · [技能服务](../../agent/src/main/java/com/donts/backend/agent/application/skill/AgentSkills.java) · [技能校验](../../agent/src/main/java/com/donts/backend/agent/application/skill/SkillContentValidator.java) |
| `AgentCaptureAiEnricher` 共 1,282 行，在一个类里处理收集卡片上下文、模型选择、回退、Tavily 调用及结构化结果解析。它实现的是收集模块的 `CaptureAiEnricher`。 | 修改标签解析需要装配模型执行依赖；复用联网能力时又容易把聊天任务的预算、审批、租约整套引进后台卡片处理。[收集增强实现](../../agent/src/main/java/com/donts/backend/agent/infrastructure/engine/capture/AgentCaptureAiEnricher.java) |

## 先定对象，再决定放在哪个包

今天的几个核心类型能装下数据，却很少表达哪些操作合法。原 `ExecutionLease` 同时带着隔离令牌、历史、目标、模型和策略；原 `WorkingSetEntry` 有 13 个字段，文章、材料、提案共用一种形状；原 `AgentExecutionOutcome` 把答复、是否完成和受阻原因交给调用者拼装。建议直接替换这些类型。下面的名字是目标设计，代码为契约示意。[运行租约 `RunLease`](../../agent/src/main/java/com/donts/backend/agent/application/task/dto/RunLease.java) · [工作对象引用 `WorkRef`](../../agent/src/main/java/com/donts/backend/agent/domain/task/model/WorkRef.java)

### 任务自己判定状态转换

`AgentTask` 是任务的聚合根，只持有任务身份、当前目标修订、生命周期状态及当前运行的必要身份。它提供 `steer(expectedRevision, instruction)`、`resume(expectedRevision)`、`finish(lease, assessment)` 等有业务含义的方法。只有目标可引导且修订相符，`steer` 才产生下一修订，并标出应失效的待批提案。对已完成任务提出修改，由会话用例创建引用原交付的新任务。取消、已撤销设备、过期租约也有明确的结束路径。

并发事实由存储确认。应用用例在一个事务里载入并调用聚合，按原修订和 fencing 值条件更新，同时写入提案变化和会话事件。条件更新为零时回滚整个事务并重读状态。相同 `operationId` 的重发先查已经提交的操作结果。这样纯 Java 测试能证明“这个转换合不合法”，PG 测试能证明“两个执行者只有一个提交成功”。

把原来的大租约拆为两种寿命不同的数据：`RunLease` 只携带可信执行身份与隔离条件；目标、最近消息、可用引用和策略在准备运行时组成不可变输入。模型切换、历史折叠不会改变租约，数据库写操作也不需要拿到聊天历史。只有运行入口同时持有两者。

### 区分可以扩展的工具和种类有限的引用

工具会持续增加，适合用一个行为接口。DontsApp 自有工具实现 `ToolHandler<I, O>`，公开自己的名称、参数描述和执行方法 `ToolOutcome<O> invoke(I input, ToolCall call)`。发布工具定义和实际调度都调用 `inputSchema(readOnly)`，保证 SDK 和入参解码看到相同的动作范围。包含写操作的系统工具按同一张参数表生成查询视图，调度前仍单独复核授权。`ToolCall` 限于本次可信调用身份、执行期限与取消信号。材料、文章或沙箱等依赖由工具构造器显式接收。工具对象可以是单例，同一次运行才有的状态由调用传入。SDK 原生工具在绑定处适配，业务工具可以在没有 Harness 的测试中直接调用。把散落在名称常量、枚举和工具工厂里的重复定义收成一份工具描述；准入策略仍独立决定这次能用哪些能力。

会话引用的种类由产品控制，采用 `sealed interface WorkRef`。例如 `MaterialRef(sourceTaskId, materialId)`、`DocumentRef(documentId, revision)`、`OutputRef(outputId, version)` 分别承载打开对象必需的字段；卡片、提案和任务各有自己的变体。模型使用由服务器签发并限定在当前可见范围的短引用。应用按可信记录解析出变体，`OpenReference` 只在一处用穷尽的 `switch` 分派，再核对当前权限。新增文章工具不需要改分派；新增一种资源则由编译器指出缺少的分支。数据库与 OpenAPI 中可有明确的类型标签，Java 业务方法直接接收具体类型。

`ToolOutcome<O>` 同样是封闭的结果族。成功带业务值；已知失败带错误类别与诊断；等待决定带原调用和提案引用；结果未知带可查询的操作引用。失败后的策略由操作性质与该结果共同决定。只读失败可以重试，未知写入只能先核实原操作。SDK 回注、执行历史和 UI 投影从同一个结果派生。正文可写“Error”而正常成功，非零退出码也可以准确记录，消费方无需分析显示文本。工具结果描述一次调用；整个任务能否交付另有依据。

通用调用过程收在一个具体的 `ToolDispatcher` 里：按名称选定并解码工具，检查冻结能力与当前授权，为调用预留预算并登记开始，然后执行一次，将结果持久化并回给 SDK。它组合 handler 和已有的预算、执行历史端口。SDK 中间件只转接框架事件，同一预算和回执只有一处记账。恢复已批准的调用时，dispatcher 按原调用取回正式回执；若远端结果待核实，则返回原操作引用。这样 `OpenReference` 只实现读取，`PublishOutput` 只实现发布，二者无需各写一遍调用跟踪，也无需继承含有可选钩子的工具基类。

### 交付要求自己认识有效证据

同一任务的显式目标跨修订保留 `deliveryId`。以 `(task_id, goal_revision, id)` 保存每轮状态，恢复时只认当前目标可验证的成功记录。同一轮可以独立要求摘要、文件和文章保存。答复要求接受对应答复，文件要求接受正式发布记录，文章修改要求接受对应的编辑回执。下面以修改文章为例，体现业务规则具体放在哪里。

```java
record EditRequirement(UUID deliveryId, UUID documentId, long baseRevision) {
    EditRequirement {
        Objects.requireNonNull(deliveryId);
        Objects.requireNonNull(documentId);
        if (baseRevision < 0) throw new IllegalArgumentException("Invalid base revision");
    }

    boolean fulfilledBy(EditEvidence evidence) {
        return evidence instanceof SavedEdit saved
                && equals(saved.appliedTo());
    }
}

sealed interface EditEvidence permits PreparedEdit, SavedEdit {}
record PreparedEdit(UUID deliveryId, UUID proposalId) implements EditEvidence {}
record SavedEdit(EditRequirement appliedTo, long savedRevision, UUID operationId)
        implements EditEvidence {
    SavedEdit {
        Objects.requireNonNull(appliedTo);
        Objects.requireNonNull(operationId);
        if (savedRevision <= appliedTo.baseRevision()) {
            throw new IllegalArgumentException("Missing committed revision");
        }
    }
}
```

`SavedEdit.appliedTo` 从已提交的正式回执、对应提案和当时记录的交付项关联中重建。模型和前端只能提交意图。目标被引导后为新修订分配交付项身份，即使文档相同，旧回执也不能满足新要求。`TaskDelivery` 加载本轮要求和权威事实，逐项归集已满足项、待决定项和缺口。`TaskRunner` 消费这个判断决定补做、暂停、部分交付或完成；具体产品规则留在对应要求上。普通问答直接用答复要求即可，新增文件类型沿用文件交付要求。

审批也有可删的重复抽象。当前 `confirmDocument(..., Object content)` 同时检查 `ProposalKind` 和载荷的实际类型。把创建与编辑做成带类型的提案内容，由存储边界一次解码并校验。应用确认用例锁定提案后，分别将创建交给文章创建 API、将编辑交给带基准修订的编辑 API。用户回复与远程操作核实沿各自用例执行。权限、幂等和事务只在正式决定入口落实一次。[现有文档确认路径](../../agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/approval/MybatisApprovalStore.java)

## 包和职责落点

根包为 `com.donts.backend.agent`。树中列的是需要区分的职责；已有功能包继续使用，新的类随具体用例落地。

```text
interfaces/http/
  conversation, approval, execution, sandbox, ...   请求、身份、协议映射、SSE
application/
  conversation/    接受消息、确定引用对象、构造会话快照与工作集
  task/            受理、引导、排队、取消、领取、租约、预算
  execution/       执行一个已领取的任务、处理暂停、核实本轮交付
  capability/      准入时冻结工具、技能及授权范围
  material/        冻结证据、按来源及版本读取、登记阅读范围
  approval/        核实提案决定、协调正式业务写入与回执
  content/         文章候选、作品制作、校验与修订
  sandbox/         工作区输入、检查点、命令和产物
  skill, model, capture, mcp, tavily, memory, serviceconfig/
                   各自的用例、领域外 I/O 端口与应用数据
domain/
  task, mcp, memory, ...                           纯业务值与独立规则
infrastructure/
  execution/       worker 生命周期、并发控制、心跳、任务唤醒
  engine/          AgentScope Harness、模型流、工具绑定、SDK 断点桥接
  persistence/     按功能组织的 MyBatis 适配器、Mapper、Row、SQL
  sandbox, mcp, tavily, ...                        E2B、网络、文件传输等实现
```

`application.execution` 复用现有执行包。它可以调用任务、内容、材料、审批等能力；这些能力返回本功能的事实或值，不回调任务执行主流程。会话查询可以组合多个功能的只读投影。材料读取只依赖可信读取范围，不依赖整个会话查询服务。这样可以断开“会话读任务、任务又需要整份会话”的双向服务依赖。

持久化端口放在需要它的功能包 `port` 下，DB 行类型留在 `infrastructure.persistence.<功能>`。纯状态转换才放 `domain`。公开 HTTP DTO、应用用例的输入输出、框架消息各有归属；同一稳定数据形状已经满足调用方时直接复用。Spring 管理事务、生命周期和真正可替换的边界。一个类内部的解析、组装可用包内普通对象，避免把每个步骤都做成接口加实现。[Java 命名与分层规范](../coding-conventions.md)

## 一次请求如何穿过这些边界

| 谁 | 负责的决定 | 输出或交接点 |
| --- | --- | --- |
| HTTP 与会话用例 | 识别身份，接受并幂等保存消息；查询现状或关联一个任务。 | 只问状态时直接返回会话投影。执行请求交给任务受理。 |
| 任务用例 | 在准入事务内锁定会话，复用已有操作，保存目标、能力与预算快照。 | 提交后唤醒队列。worker 领取并取得含目标修订和 fencing 值的租约。 |
| worker 与执行用例 | worker 管线程、并发、心跳和取消。应用层执行用例选择普通 Agent 或已有文档工作流，负责本轮从开始到暂停或交付。 | 一般路径调用应用端口 `AgentEngine`；文档工作流返回待审草稿或既有业务回执。 |
| AgentScope 适配器 | 装配本次 Harness、绑定工具、保留流顺序和 SDK 断点，执行模型和工具循环。 | 返回应用定义的执行结果，例如候选答复、等待外部决定、已知失败或结果待核实。SDK 事件与异常在此翻译。 |
| 执行与任务用例 | 执行用例根据本轮要求核实相关交付；任务用例在最终事务中复查租约、目标修订、会话与停止状态。 | 原子保存本轮结果、状态和事件。晚到的旧运行不能覆盖新目标。 |

两处容易拆错。其一，**流式文本可以立即显示，用户目标何时达成由应用层决定**。原 `AgentExecutionOutcome.fromSettlement` 将内容候选状态映射成任务结果。建议把这段判断搬到 `application.execution` 的交付判断中，输入为本轮目标和经过核实的材料、产物或业务回执。引擎内部需要反馈给模型继续补做时，从同一判断取得“补哪一项”，不要再维护一份完成规则。[交付评估 `DeliveryAssessment`](../../agent/src/main/java/com/donts/backend/agent/domain/task/model/DeliveryAssessment.java)

其二，**一次引擎调用跨越多个模型回合，但数据库事务只包住一次需原子提交的状态变化**。等待模型、沙箱或用户时释放数据库事务。worker 持有取消句柄并保证关闭数据流；适配器保留原有打断、冲刷流和恢复调用点的顺序。框架回放时沿用原调用与审批回执，业务写入只执行一次。

建议将执行入口落为具体类 `application.execution.TaskRunner`。worker 领取任务后调用一次 `TaskRunner.run(lease, stream, control)`。运行中的服务端交付检查由 `application.execution.TaskDelivery` 负责，它读本轮已持久化的事实，给出可以交付、等待审批、需要补做或只能部分交付的判定。普通模型循环需要据此补做时，运行入口把本次检查回调传给引擎；引擎把补做意见送回原会话。最终由同一个 `TaskRunner` 要求提交流尾、复查身份并调用任务的原子收尾操作。worker 的清理逻辑释放句柄和并发槽。这样替换模型时，正式文章、文件和普通答复的判定都只有一个调用入口。这里的类名与签名是拟议落点。

## 现有类具体怎么拆

| 当前落点 | 建议的改变 | 行为约束 |
| --- | --- | --- |
| `AgentService`、`AgentController` | 会话创建、消息与快照归 `application.conversation`；提交、引导、取消和恢复归 `application.task`。Controller 直接注入需要的用例。 | 受理先识别幂等重放，再做有副作用的准备。仓库内消费者统一验证新 OpenAPI。 |
| `AgentWorker`、`AgentScopeEngine`、`HarnessFactory` | 将普通执行与文档工作流的选择收进 `application.execution`；保留一个应用执行入口。Harness 组装复用 `HarnessFactory`。引擎保留 SDK 运行循环、ASK 桥接和事件解释。 | 失败、撤销、暂停各有显式结果；保留现有模型请求边界的预算预留、会话复查和心跳。 |
| `MybatisTaskStore`、`AgentMapper` 及组合端口 | 优先分离会话快照、材料读写、执行记录三类独立访问。租约与终态写留在任务侧。按调用点收窄注入后再删除无调用方的组合接口。Mapper 随 SQL 的归属移动。 | 会话快照与消息游标保持同一一致性视图。带租约写入的“验证＋写入”处于同一事务。 |
| `MybatisApprovalStore`、`ApprovalService` | 将“谁可决定、是否与当前目标冲突、调用哪个正式业务 API、提交后是否续跑”的编排归入 `application.approval`。Mapper 负责锁、状态条件和持久化。 | 原锁顺序、幂等操作、文章或卡片写入、正式回执、提案状态、相应事件保持原子性。涉及远端写入时沿用操作记录与独立派发。[当前确认实现](../../agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/approval/MybatisApprovalStore.java) |
| `WorkspaceCheckpoints`、`AgentSkills`、`SkillContentValidator` | 先将跨边界使用的恢复描述、挂载描述分别归到沙箱和技能的应用契约。保留现有值校验与敏感字段脱敏。将 Markdown 解析放在技能适配器，文件数量、路径、大小与元数据规则留在应用校验中。 | 应用测试用中立的解析结果即可运行；适配器测试用真实 AgentScope 解析器覆盖格式兼容。 |
| `AgentCaptureAiEnricher` 与大型 `*Tools` | 卡片增强保留收集模块的公开接口；抽出纯结果解析，按需要复用模型和联网适配器，保留该入口自身的超时与回退。工具类按可独立变化的用例拆，例如候选读取、修订、申请应用。 | 每项工具使用当前契约的唯一名称；收集模块只依赖自己的公开契约。工具协议映射和内容业务规则可以分别测试。 |

存储拆分的第一个切口可以直接选 `ExecutionHistoryStore`。今天它已经有真实的读写调用方。将这几个方法与相关 SQL 交给 `MybatisExecutionHistoryStore`，带租约的写入在原事务内复用 `TaskFence`。完成调用方切换后，去掉旧组合继承对该端口的暴露，避免 Spring 同时发现两个实现。原来的 `TaskLifecycle`、`BudgetReservations` 等包内协作者只在职责随用例真正迁移时再动。

以 `WorkspaceCheckpoints` 为例，它原先依赖同时包含租约保护和历史记录的 `FencedExecutionHistory`。拆开后，跨多步且必须同事务的操作继续在同一个 `fenced(lease, ...)` 内完成；包内调用参与已有事务。普通查询可单独注入历史端口。这样既能拆掉接口的多重继承，也能继续用数据库验证“失租后不会写入一半”。[任务围栏 `TaskFence`](../../agent/src/main/java/com/donts/backend/agent/application/task/port/TaskFence.java)

## 新增工具的示例：打开会话里的已有引用

以产品方案中的 `open_reference` 为例，可以用一次代码评审核对这个结构是否成立。

1. **业务读取。** 在 `application.conversation` 解析本轮可见的带类型引用，核对来源任务、归属和版本。材料引用交给 `application.material` 分页读取；文章交给知识模块公开 API；工作区产物交给沙箱产物查询。复用已有的 `MaterialContentReader`。若缺少查询能力，只在所属功能补一个有真实消费者的方法。[现有材料读取](../../agent/src/main/java/com/donts/backend/agent/application/material/MaterialContentReader.java)
2. **框架接入。** 在 `infrastructure.engine` 增加对应工具绑定，定义输入 schema，把业务结果映射成模型可读内容、引用和结构化错误。每组内置工具显式参与装配。组装器按冻结快照取允许的工具，校验重名及缺失实现；一次运行的租约、快照、沙箱句柄只存在于本次绑定中。可复用的 Spring 单例不保存本次用户的上下文。
3. **能力与装配。** 工具实现负责定义工具，准入策略负责授权。单一工具目录拒绝重名和缺失实现，每项任务仅获准使用冻结的工具集合，恢复时也要检查当前权限。删除旧工具目录的版本选择分支。应用执行循环、worker、审批处理与 E2B 驱动无需新增该工具的专属分支。[能力准入](../../agent/src/main/java/com/donts/backend/agent/application/capability/CapabilityAdmission.java) · [当前目录校验](../../agent/src/main/java/com/donts/backend/agent/application/capability/TaskToolCatalog.java)
4. **回归。** 应用层覆盖类型、版本、分页、归属与不可访问的原因；绑定测试覆盖 SDK schema 和结果映射；隔离集成测试验证跨任务引用同一份材料、恢复后权限没有扩大。工具执行和历史记录消费同一份结构化结果。

## 哪些约束用测试守住

| 边界 | 可执行的验收 |
| --- | --- |
| 依赖方向 | 用 ArchUnit 禁止 `application..` 依赖本模块的 `infrastructure..`；将已识别的两处依赖迁出后启用全量规则。让 AgentScope SDK 类型只出现在明确的适配包内。保留仓库已有 domain、HTTP、业务模块公开 API 与宿主进程限制。[现有架构规则](../../backend-app/src/test/java/com/donts/backend/bootstrap/ArchitectureTest.java) |
| 存储与装配 | 替换当前要求单一适配器实现所有能力的断言。架构测试检查业务调用方只引用本用例所需端口；Spring 装配测试检查实际注入点能唯一解析；PG 测试检查锁、幂等和快照语义。保留适配器按端口命名的规则。[存储命名测试](../../backend-app/src/test/java/com/donts/backend/bootstrap/AgentStoreNamingTest.java) |
| 执行与审批 | 不启动真实模型即可驱动应用执行用例完成、暂停、恢复和部分交付。SDK 契约测试单独覆盖 ASK 恢复、流顺序、取消与错误翻译。PG 集成测试验证旧租约拒写、重复确认只写一次、流尾与终态顺序一致。[框架恢复测试](../../agent/src/test/java/com/donts/backend/agent/FrameworkResumeTest.java) · [持久化验收](../../backend-app/src/test/java/com/donts/backend/integration/AgentPersistenceAcceptanceIT.java) |
| 外部能力 | 沙箱与渲染继续共享 E2B 传输和生命周期；复用现有沙箱架构约束。收集增强的解析、回退和调用代价用本入口的用例验证。[沙箱依赖规则](../../backend-app/src/test/java/com/donts/backend/bootstrap/SandboxRuntimeArchitectureTest.java) · [收集增强测试](../../agent/src/test/java/com/donts/backend/agent/infrastructure/engine/capture/AgentCaptureAiEnricherTest.java) |

## 一次切换到新契约

| 旧设计 | 替换方式 |
| --- | --- |
| `ExecutionLease` 同时携带租约与模型输入；`TaskStore` 多重继承一组上下文接口 | 替换为小租约、不可变运行输入和用例实际消费的端口；迁移全部调用点，删除组合接口及其装配断言。 |
| `WorkingSetEntry(kind, …)`、`CandidateSettlement(status, reason)`、`AgentExecutionOutcome(answer, goalSatisfied, blocker)` | 分别切换为封闭引用、逐项交付判断和运行结果。数据库行与 SDK 值各在边界转换一次。 |
| 多版工具目录、旧工具别名、两种入队路径和旧响应形状 | 替换 Java、服务端 OpenAPI、生成客户端、Web 与 Flutter 的调用和契约测试。正式业务审批继续有专用入口。运行时只装配当前协议。 |

旧 Agent 历史按会话处理。能直接映射到新结构且关系完整的记录可以一次性导入；需要重建上下文、猜测引用或恢复旧 SDK 断点时，可以直接删除该会话及其专属任务、消息、事件、工作集与检查点记录。允许新 Agent 从空会话列表开始。历史保留不构成设计或上线前提。

切换时先停止旧执行者接收新任务，收尾在途运行并关闭尚未执行的待审提案。已经派发、结果未知的写入单独保留核实所需的操作标识、目标及状态，避免误重放。正式文章、收集卡片、用户附件及其业务回执仍由各自模块管理；已有业务对象使用的资源引用和文件继续有效。数据库结构通过新增增量迁移切换，运行时只读写新格式。

评审时用三个改动检验抽象边界：新增一个只读工具，只涉及它的实现、显式装配和准入策略；新增一种交付要求，只增加该要求及其可信证据来源；把存储实现拆开后，重试、跨设备并发和过期租约仍通过原子性测试。
