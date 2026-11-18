# 收集箱整理与文章改图实施方案

**目标**　从当前卡片到可审阅的新文章，从当前图块到可审阅的整图替换。两条流程都由用户确认，保存后直接给出文章入口。

**设计**　用 Agent 队列执行两种明确的交付目标。系统读取指定材料、验证模型交付、生成提案和处理正式保存。模型写正文、改图和看图。实施时按下文的任务编号逐项验证。

**基线**　`71897a57` 加主目录进行中的 Java 架构改动。架构调整已经使用 V4，本次任务字段由 V5 增量加入。沿用 Java 25、官方 AgentScope Java 2.0.5、Responses API、PostgreSQL、私有 S3、Tavily、E2B 和现有审阅组件。

## 交付取舍

当前「用 Agent 整理」会附当前卡片并发送一段固定提示。真实模型曾把已就绪的草稿停在对话里，修改工具说明后才出现审批卡。继续改提示可以提高成功率，但每次取材和提交审阅仍要等模型选工具。选定的方案是复用现有任务和审批，在两处明确入口直接提交交付目标。工作流的推进由 Java 控制，模型在需要内容判断的步骤参与。[收集箱入口](../../../apps/web/src/features/personal-agent/conversation/agent-conversation.tsx#L249-L264) · [会议记录实测](../../../backend/docs/verification/2026-11-15-agent-prompt.md#L49-L65)

首轮覆盖想法、文字摘录和网页链接，图片卡片可使用已保存的文字或用户补充的正文。文章改图覆盖已有 Mermaid 和 draw.io 图块，整图替换。图块菜单中的「让 Agent 改图」是本轮选定的入口。无结构化交付目标的对话继续走通用 Agent，已有的模型选择、租约、权限和执行上限适用于两条流程。

## 任务契约与执行边界

复用 `POST /api/v1/agent/conversations/{id}/tasks`，保留 `kind=agent` 和现有 `goal`、`operationId`、`expectedSelectionRevision`。新增可选 `workflow`。`goal` 是用户可读的要求。目标、取材方式和版本来自 `workflow`。

| `workflow.type` | 请求字段 | 受理后固定的输入 |
| --- | --- | --- |
| `organize_capture` | `captureId`、`captureRevision`、`sourceMode`。`sourceMode` 为 `auto` 或 `provided_text`。后者必填非空 `providedText`，沿卡片正文长度限制 | 卡片 ID、修订、种类、标题、原文、备注与来源链接。补充正文作为独立私有材料，保留用户提供的来源说明 |
| `replace_article_diagram` | `documentId`、`baseRevision`、`blockId` | 该修订的原生正文及目标块身份，图形类型由服务端从已保存内容识别。模型只读到原图源和有关上下文 |

- 已受理的 `operationId` 优先按原请求核实。请求摘要覆盖工作流字段、源修订和补充材料内容。同 ID 改目标或补充正文返回冲突。提交内容与核实摘要使用同一序列化约定。
- 输入归属、版本及目标图块有效性在受理时检查，校验失败保留用户输入。结构化入口只发送该目标和对应材料。后端从目标构造材料范围，拒绝同时提交额外文档、卡片或执行输入。模型派发前按最新已确认会话选择取模型。联网和渲染按任务受理时的服务绑定执行，并沿当前逻辑检查撤销。
- 增量迁移为任务增加 `workflow_input` 和 `workflow_checkpoint`。记录输入的材料引用、当前步骤、尝试身份和已成功的产物引用。原文、图片和草稿复用现有材料、作品和候选存储。检查点与其所引用的成功记录在同一个数据库事务提交，外部调用在事务外执行。模型、提取和渲染按实际尝试沿用现有计量和配额，读取已完成检查点不重复扣减。
- `TaskView.workflow` 和现有 SSE/快照提供只读 `type`、`step` 与目标引用。步进为 `read_source`、`draft`、`render`、`visual_review`、`prepare_review`，文章整理跳过图形步骤。等待确认、保存、失败和取消以任务状态及提案状态为准。图源、凭据、私有对象路径和内部操作标识留在对应受控存储。
- 模型调用复用 `SelectedTaskModel` 的派发、超时、取消和预算。每步只声明该步的结果 schema，接收一个完整输出，工具参数由工作流读取并校验。模型不负责提供业务 ID 或调写入接口。未正常结束的响应保留诊断，丢弃残缺参数。

## 收集箱整理成文章

用户从当前卡片打开「用 Agent 整理」，点击「开始整理」。会话和草稿按账号、站点和卡片隔离。提交结构化任务，侧栏显示实际进度。

| 步骤 | 系统做什么 | 模型做什么 |
| --- | --- | --- |
| 读取卡片 | `CaptureAgentApi` 返回真实 `kind`、`sourceUrl`、`rawText`、备注和修订，以受理版本保存材料。想法和摘录用已存文字，摘录来源保留为引用。用户补充的正文走单独材料，记为用户提供 | 无请求 |
| 读取网页 | 链接卡片 `auto` 模式从结构化 `sourceUrl` 发起一次已授权的 Tavily Extract，复用 URL 校验、超时和来源材料存储。保存提供方真实正文和读取范围。URL、预览说明和备注各有来源语义 | 无请求 |
| 写草稿 | 送入冻结材料和用户要求。将来源及读取范围写入候选的来源段落。用现有 Markdown 导入和原生正文校验准备创建候选 | `draft_capture_article` 返回 `{title, markdown}`，提炼实际要点，按用户要求组织。格式错误按具体诊断修订 |
| 交给用户 | 验证就绪后发布一个 `document_create` 提案，显示「审阅草稿」。确认后创建一篇文章并给出实际入口 | 无请求 |

取材失败时，只有链接且无正文的卡片停在读取步骤。展示「重试读取」或「补充正文」。后一个动作打开可编辑的正文输入，有已存文字或已读节选时预填。用户确认后按 `provided_text` 提交该卡片的新任务，保留已输入的整理要求。审阅稿标出该部分来自用户提供的材料，另列卡片来源 URL。材料超出模型窗口时提供同一入口，让用户选择范围。最终产物是新文章，原卡片仍可查阅。

## 给现有文章改图

用户在图块菜单选「让 Agent 改图」，在文章侧栏写要求。通过 `prepareAgentEdit` 等现有编辑会话入口同步文章并取已确认修订。同步中若目标内容变了，保留要求，请用户重新选图。正文写入的本地草稿保护继续由 `beforeExternalWrite` 处理。[文章编辑会话](../../../apps/web/src/features/documents/editing/use-document-editing-session.ts#L519-L535)

| 步骤 | 系统做什么 | 模型做什么 |
| --- | --- | --- |
| 读取原图 | 读已存原生快照，确认 `documentId + baseRevision + blockId`。取目标块完整源，附文章标题、相邻小节及必要术语。draw.io 私有源需要通过归属检查后读取 | 理解要求和图的上下文，保持原格式 |
| 生成新图 | 接收 `draft_replacement_diagram` 的 `{source}`，按目标块选 Mermaid 或 draw.io 校验与真实渲染。源码、预览和版本以服务器返回的作品为准 | 输出完整替换源码。对解析或渲染错误按位置修正整张图 |
| 看图 | 读取本次渲染的真实 PNG，以图片块送入当前支持图像的模型，请它对照原要求。将视觉结论绑定作品版本与源摘要，只有同版本检查通过才可审阅 | `review_diagram` 返回 `{verdict, issues}`。`verdict` 为 `pass` 或 `revise`，`issues` 指出文字难读、留白、遮挡、连线或遗漏。失败时据此出新图，再渲染再看图 |
| 审阅与保存 | 用 `replace_artifact` 生成同一 `blockId` 的 `document_edit` 候选。对比原生树确认仅目标图的源和配套预览字段变化。保留标题、其余正文、块身份和布局属性。审阅面板默认显示修改后的图，可切回原图。确认时核对原修订并事务提交 | 无请求 |

真实渲染、视觉检查和编辑器预览分别核实。审批区沿用文章主题，只展示一份可读图预览。渲染图片和图源放在现有作品能力里。选中的模型无法看图时在视觉检查处暂停，用户切换到支持图像的模型后继续检查现有图。对同一输入反复得到相同诊断时沿用无进展保护，保留上一次可用结果。[图形反馈与审批现状](../../agent-runtime.md#图像反馈和审批状态)

## 审批与失败恢复

```mermaid
flowchart LR
  A[系统准备材料] --> B[模型生成内容]
  B --> C[系统验证候选]
  C --> D[发布待确认提案]
  D --> E{用户决定}
  E -->|确认| F[事务写入文章与回执]
  E -->|拒绝| G[保留对话与草稿]
  F --> H[已保存并可打开文章]
```

1. **发布审阅。** 系统从当前候选读取已验证的版本、`digest`、目标修订和作品版本，为提案预留稳定 ID。超过现有 16 KiB 内联阈值的提案正文先按该 ID 幂等上传私有对象，核对正文摘要。上传在事务外，重试沿用同一对象。待附件就绪，在同一个围栏事务冻结提案、关联候选及作品、结束本次执行租约、置 `waiting_confirmation` 并发布事件。提案可重读后才出现可确认按钮。通用 Agent 的原生 ASK 路径复用原有调用恢复。
2. **确认准确内容。** 使用现有 `/api/v1/agent/proposals/{id}/confirm` 或 `/reject` 与原 `operationId`、`digest`。后端复核用户及设备状态、任务目标修订、提案有效期和文章 `baseRevision`。确认在现有 `confirmDocument` 事务写正文、历史、作品绑定、幂等记录与正式回执。同一事务完成工作流任务，答案和文章入口从真实回执生成。保存后的任务无需再次请求模型。兼顾两个设备同时确认及确认和取消竞争。
3. **重连对账。** 同一个任务快照渲染结果和恢复按钮。浏览器只在得到应用回执时显示「已创建」「已更新」。确认 HTTP 响应丢失时先读 `/api/v1/agent/operations/{operationId}` 和 `/api/v1/agent/proposals/{id}`。已应用就显示回执。仍待确认且原操作没有结果时，沿原 `operationId` 与 `digest` 重试同一确认请求。读取、生成和渲染的执行详情使用各步骤的稳定身份。

| 发生什么 | 保留与恢复 | 用户看到的动作 |
| --- | --- | --- |
| 已受理但响应丢失，或页面关闭 | 用原提交操作和请求摘要对账。恢复同一任务及进度，刷新后复用已存在的提案 | 「查看任务」 |
| 网页未取得可用正文 | 短暂失败沿原步骤重试，已经取得的材料直接使用。缺 Tavily 绑定时先配置，再用当前卡片新建任务，让新绑定实际生效 | 「重试读取」「补充正文」或「连接网页读取」 |
| 模型超时、参数截断或格式错误 | 已完成的取材、图源或渲染保留。模型输出没有成功记录时，在用户重试后开启该步骤的新尝试。校验错误返回字段路径和原因，修复复用原候选身份 | 「重试生成」或「重新检查图」 |
| 渲染或预览存储暂时不可用 | 从已保存图源重试渲染。提案正文上传中断按预留 ID 恢复，同一草稿只发布一次可确认提案 | 「重试预览」 |
| 换模型、撤销授权或停止 | 有效模型选择按下次派发生效。重新授权需要新绑定时从现有材料重开。停止由租约阻挡迟到结果，先完成的正式回执始终可查 | 「选择模型」「重新开始」或查看已有结果 |
| 文章被编辑、移动图块后修订变化，或图块消失 | 保留旧提案作为回看，CAS 拦住旧修订。重新发起读取的总是最新保存版，同 `blockId` 仍存在且类型匹配时才可重新生成。找不到目标时重新选图 | 「查看最新版本」「重新选图」 |
| 拒绝或提案过期 | 保留草稿。拒绝结束本次审阅，用户可带新要求重新准备。过期用显式「重新审阅」，核对原候选、来源权限、资产与基准后生成新提案，失效后的旧确认没有写入能力 | 「重新整理」「重新审阅」 |

恢复沿现有 `/tasks/{id}/resume` 与版本检查。在同一目标修订从最近成功步骤继续。`/resume` 按停止原因判断可重试步骤。过期时复用已校验候选并分配新提案 ID，提交前确认旧提案确已失效且文章修订一致。调整待审稿时先拒绝原提案，再带上修改要求重新提交。改目标和冲突后的「重新生成」从最新来源或文章版创建独立任务，原任务的 `/steer` 与 `PATCH` 对工作流返回冲突。审批准备前的 `proposalId` 仅作检查点身份，应用回执绑定实际提案、目标和修订。

## 实施拆分

下文 Java Agent 路径以 `backend/agent/src/main/java/com/donts/backend/agent/` 为根。实施顺序为 1 → 2 → 3、4 → 5 → 6。取材与改图在共用接口稳定后可分别开发，OpenAPI 和生成客户端集中更新一次。

### 1. 结构化输入与检查点

- [x] `AgentPersistenceAcceptanceIT#documentWorkflowRenewsExpiredReviewAndCompletesOnce` 检查卡片归属、旧修订和围栏。真实 HTTP 验收重放各次实际提交，核对原任务 ID，以及同操作 ID 改图块或补充正文返回冲突。
- [x] 在 `interfaces/http/conversation/dto/CreateTaskRequest.java` 加 `workflow`。实现 `application/task/dto/DocumentWorkflowInput.java` 及两个类型分支。由 `AgentService` 校验并规范化输入，任务幂等比较包含工作流摘要，`MybatisTaskStore` 落实受理及材料冻结。读取卡片与图块均用公开业务 API。
- [x] 增加 `V5__agent_document_workflows.sql`，新字段可空。`TaskRow` 与 `TaskView` 投影目标与进度。检查点由执行租约保护。中断后复用并复核已完成的材料、图或文章候选。
- [x] 同步服务端 OpenAPI 的 `AgentCreateTask` 与 `AgentTask`，并生成 Web 客户端。

### 2. 调度、验证和审批事务

- [x] `DocumentWorkflowExecutor` 将候选版本、摘要、预留提案 ID 和可选正文附件交给 worker 收尾。模型复用 `SelectedTaskModel`。`WorkflowModelOutputTest` 核验输出片段合并和未正常结束的响应。
- [x] 抽取 `DocumentCandidates` 的候选就绪、目标修订和作品版本校验。`ApprovalService` 在事务外准备私有提案正文。`AgentWorker` 在工作流收尾时复核会话活性，再围栏发布提案、结束租约。同一事务把任务置为待确认。大正文上传和渲染按稳定身份恢复。
- [x] 在 `confirmDocument` 使用实际回执完成工作流。复用 `AgentMapper` 的结果和任务状态写入，结果、回执及事件同事务提交。普通 ASK 保持按原调用身份复用框架恢复。
- [x] 定向验证旧租约、过期后原候选重审、确认响应丢失、真实回执及唯一写入。`ArticleDiagramWorkflowTest` 验证已渲染及已审阅结果的复用。
- [ ] 补充同一工作流提案的确认与取消竞争回归。

### 3. 收集箱整理后台

- [x] 扩展 `CaptureAgentApi.Snapshot` 及 `CaptureAgentFacade` 的读取投影，提供原始材料的种类和 URL。`KnowledgeMaterials` 用真实快照保存材料。工作流用 `TavilyTools` 核验、提取和冻结网页正文，记录实际调用详情。
- [x] 在 `infrastructure/engine/workflow/CaptureArticleWorkflow.java` 用冻结材料发起 `draft_capture_article`。在 `prepareV2` 前插入已知来源并准备新建候选。`CaptureArticleWorkflowTest` 与 `CaptureExtractTest` 覆盖文字、摘录、链接、补充正文、空正文与取材重用。

### 4. 文章改图后台

- [x] 在 `infrastructure/engine/workflow/ArticleDiagramWorkflow.java` 用 `DocumentArtifacts.prepareV2` 准备整图，复用附件归属校验和图片加载。将 `review_diagram` 的判定与具体版本绑定。`ArticleDiagramWorkflowTest` 覆盖渲染错误、视觉不通过后修正和重用已完成视觉检查。
- [x] 用 `DocumentCandidates.prepareV2` 及 `ArtifactReferences.edits` 编译 `replace_artifact`。真实 Mermaid 与 draw.io 验收比对正式回执的 `changedBlockIds`、保存前后修订、图块 ID、文章标题和原生正文。
- [ ] 在同一测试覆盖用户改了其他段落后确认、切到不支持图像的模型、旧图被删三种情况。核对冲突或暂停留在具体步骤，刷新、重试和重新审阅均继续校验权威版本。

### 5. 接入既有页面

- [x] 修改 `apps/web/src/features/personal-agent/conversation/agent-conversation.tsx`、`composer/agent-composer.tsx`、`personal-agent-api.ts` 及提交恢复。卡片提交带类型与修订，复用原草稿和待确认操作。
- [x] 扩展 `apps/web/src/features/editor/selection/block-controls.tsx`、`ask-agent-context.ts` 与文章和工作区上下文。通过 `prepareAgentEdit` 得到存档修订后准备图块目标，复用当前侧栏和菜单样式。
- [x] 在现有提案交互和 `messages/task-banner.tsx` 按状态给出主动作。创建稿审阅正文，改图稿只审阅目标图。保留服务端的真实工具输入、返回与失败原因。
- [x] 定向测试卡片目标及重新提交、图块菜单、编辑保存保护、提案切换和取消。真实 Playwright 验收待审提案刷新、原图切换、审批确认及保存后打开文章。Web 类型检查和 API 生成通过。

### 6. 真实模型与浏览器验收

- [x] 扩展 `backend/scripts/test_agent_sandbox.py` 的 `document-workflows` 场景。沿现有 MySQL 测试加载真实模型和 E2B，增加隔离账号的 Tavily 连接。脚本自建本次 PG、Redis 与 S3，浏览器从产品控件发起与确认。
- [x] 用同一个支持图像的 Responses 模型完成两条流程的主要用例。浏览器每次从对应页面控件发起，在独立会话审批，并记录首次可审阅时间。
- [x] 核对冻结 JAR、真实数据、浏览器状态、实际网页提取及图形渲染。保留修复前失败记录，并同步运行和测试文档。

### 定向验证命令

常规验证先跑受影响范围。数据库审批用例从 `agent-integration` 选取现有的 `AgentPersistenceAcceptanceIT` 方法。运行前提供本轮专用 PostgreSQL 和 Redis，打包前构建隔离的博客静态资源。[资源构建](../../../backend/blog/frontend/README.md)

```bash
(cd backend && ./mvnw -pl agent -am -Dtest=DocumentWorkflowInputTest,WorkflowModelOutputTest,CaptureArticleWorkflowTest,CaptureExtractTest,ArticleDiagramWorkflowTest,DocumentCandidateTest,CandidateApprovalBoundaryTest,ApprovalResumptionAuditTest -Dsurefire.failIfNoSpecifiedTests=false test)
DONTS_WORKFLOW_BLOG_ASSETS="$(mktemp -d)"
BLOG_BUILD_OUTPUT="$DONTS_WORKFLOW_BLOG_ASSETS" corepack pnpm --filter @dontskb/blog build
(cd backend && ./mvnw -pl backend-app -am -Pagent-integration -Dblog.assets.directory="$DONTS_WORKFLOW_BLOG_ASSETS" -Dit.test=AgentPersistenceAcceptanceIT#documentWorkflowRenewsExpiredReviewAndCompletesOnce -Dtest=WorkflowModelOutputTest -Dsurefire.failIfNoSpecifiedTests=false verify)
corepack pnpm --filter @dontskb/api-client backend:generate --source "$PWD/backend/backend-app/src/main/resources/static/openapi.yaml"
corepack pnpm --filter @dontskb/web test tests/unit/features/personal-agent/composer/agent-conversation.test.tsx tests/unit/features/editor/block-controls.test.tsx
corepack pnpm --filter @dontskb/web check
```

## 真模型验收用例与证据

复用[真实图文模式](../../testing-and-environments.md#真实-java-验收)的环境和已配置凭据。Web、模型、Tavily、E2B 渲染均使用本次验收的真实链路。先核实模型确实支持图像、Tavily 能读取选定公开页面、模板能渲染两种图。凭据只从明确私有配置读取，报告记录配置身份和模型版本时脱敏。缺环境的场景标为未验收。

```bash
python3 backend/scripts/test_agent_sandbox.py --client-root "$PWD" \
  --scenario document-workflows --real-model --model-supports-vision --real-e2b \
  --env-file "$DONTS_AGENT_ACCEPTANCE_ENV_FILE" --runs 3
```

| 样例 | 操作与断言 |
| --- | --- |
| 已有文字的会议记录卡片，一轮 | 从详情「用 Agent 整理」发起，草稿准确保留议题和行动项。确认前零正式文章，确认后只生成一篇。查后台确认没有联网调用，保存后卡片原文和备注与开始时一致 |
| 真实网页链接卡片，三轮 | 优先使用已有验收的 Magpie 链接，经本次预检选择能取得正文的固定公开网址。预先记录两个可从来源核对的正文事实。每轮只做一次正文提取，草稿的事实与来源范围准确。刷新后同一提案仍可审。批准后只创建一篇。至少一轮模拟确认响应丢失，用原提案核实并刷新，确认没有重复创建 |
| 已有 MySQL Mermaid 文章，三轮 | 种入原图和图前图后段落。从原图菜单输入「把 MySQL 图改成紧凑的四层垂直布局，中文标签，只改这张图」。核对模型收到真实 PNG，文字可读、连线清楚，浅色预览使用浅底，窄屏和深色可阅读。审批后读取原生内容，`changedBlockIds` 只能包含原图块；正文、标题及其他块逐项比对。刷新可打开保存后的文章 |
| 已有 draw.io 文章，一轮 | 用真实渲染完成整图替换，实际预览新图源。确认前后比对块 ID、类型、源与 PNG 版本配对，其他正文和图块布局属性一致 |
| 普通对话，一轮 | 问「一句话回答 1+1 等于几」，答案正确，零工具、零提案。用之前 MySQL 新建图文的验收入口单次验证通用 Agent 原有 ASK 和批准多轮路径 |

**通过口径**　正常样例从用户入口独立到达可审阅状态。模型无需人工补提示、手填引用、手动继续或代替模型写内容。正式落库内容与用户批准的候选一致。用任务、提案、正文三个权威记录和浏览器刷新后的状态证明保存。现有文章只更新目标图。浏览器报告附审批前后、最后一条答复与文章入口，以及图表在实际正文宽度下的截图。登录凭据、trace 和 HAR 按仓库验收规则保护。

**效率对照**　同模型、同输入记录首次可用预览耗时、模型派发数、提取数、渲染数、修正原因和正式写入数。无修正的整理目标是 1 次生成请求，改图目标是 1 次生成加 1 次看图，审批后都是 0 次模型请求。对照 `71897a57` 的网页整理入口和附文章的通用对话改图。旧流程停在中途时，记录到达的阶段、阻塞原因和耗时。11 月 15 日网页整理的两次 50–56 秒是历史参考，同环境对照用于判断提速。[网页实测](../../../backend/docs/verification/2026-11-15-agent-web-reading.md#L21-L34) · [MySQL 正式确认实测](../reports/2026-11-15-agent-current-only-cleanup.md#冻结制品与主流程)

### 本地验收记录

2026-11-18 在隔离 PostgreSQL、Redis、S3 和真实 Chromium 上使用 `tencent/hy4`，网页读取用真实 Tavily，图表用真实 E2B 渲染。以下目录位于 `backend/.local/sandbox-tests/`，各轮报告包含实际任务、提案和正文验证结果。

| 用例 | 验收结果 | 运行目录 |
| --- | --- | --- |
| 网页整理三轮 | 各 1 次网页提取及 1 次模型请求。一轮丢弃确认 HTTP 响应后，由原操作核实为已保存，只创建一篇文章 | `f2dd08c58074`、`b21111e5deb5` |
| 已有文字的收集卡片 | 1 次模型请求，零联网，保存了原有行动项，卡片修订及原文一致 | `4f1f8b99977c` 的 `note-1` |
| MySQL Mermaid 改图三轮 | 每轮 1 次生成加 1 次带真实 PNG 的视觉检查。浅色文章及窄屏深色审阅留有截图。每轮只增加一个文章修订，图前后段落不变 | `f6dacf4a21ae`、`217947d0fa54` |
| draw.io 整图替换 | 1 次生成加 1 次带真实 PNG 的视觉检查，保存后源图及预览更新，原图块身份、位置和宽度一致 | `f6dacf4a21ae` 的 `drawio-1` |
| 普通问答 | 正确回答 1+1，1 次模型请求，零工具及提案 | `69ea34740d13` 的 `chat-1` |

数据库专项验证了旧租约拒绝发布、过期提案不得写入、同一候选重新审阅以及确认后零模型请求。通用 ASK 验证使用原有的候选及恢复回归。旧流程同环境耗时对照和通用 ASK 的真实模型浏览器回归留待单独执行。
