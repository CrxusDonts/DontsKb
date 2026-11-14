# DontsKb 内置 Agent 首版设计

状态：设计待评审。本文只定义行为与技术边界，尚未实现。

## 1. 产品目标与已确定选型

在知识库内提供通用对话助手：问答、知识检索、网页搜索、附加上下文、润色及操作文章。默认所有正式内容写入先展示修改预览，用户确认后执行。

| 部分 | 选择 |
| --- | --- |
| Agent 执行 | Pi Agent Core，嵌入现有 NestJS 后端 |
| 模型接入 | Pi AI，首版仅启用 openai-responses，支持自定义端点与模型 |
| 前端 | 现有 React/Vite，assistant-ui primitives 与 ExternalStoreRuntime |
| 网络资料 | Tavily Search 和 Extract |
| 持久化 | 现有 PostgreSQL/Drizzle，增量迁移 |
| 配置入口 | 左下角账号菜单中的「设置」，独立设置路由 |

采用 Pi 核心库与模型适配层，提供知识库专用工具。首版不加入任意 shell、服务器文件操作、代码执行、多 Agent 编排、定时自主任务或全站爬取。库的安装版本在实现前通过 Node 22、Responses 和事件适配契约测试确定，并固定到锁文件；不运行时跟随上游 main。

对话、工具执行和确认均由后端负责。已有 Web 会话、跨标签页刷新、IndexedDB 草稿和自动保存继续保留。

## 2. 结构与职责

```mermaid
flowchart LR
  UI[React 与 assistant-ui] --> HTTP[Agent HTTP API]
  Settings[设置页面] --> Config[配置模块]
  HTTP --> Runs[运行协调与确认]
  Runs --> Pi[Pi 适配器]
  Pi --> Model[Responses 端点]
  Pi --> Tools[知识库与网络工具]
  Tools --> Knowledge[现有应用服务与写入端口]
  Tools --> Tavily[Tavily Search 与 Extract]
  Runs --> DB[(PostgreSQL)]
  Config --> DB
  Knowledge --> DB
```

新增 `apps/api/src/modules/agent` 与 `settings`，各自保持 domain/application/infrastructure/interfaces/http 边界。Pi、Tavily、加密和 Drizzle 实现放在基础设施层；领域类型不导入这些依赖。

Agent 通过专用端口调用知识、搜索与附件应用能力。当前 KnowledgeModule 仅导出仓储/写入端口，实现时增加受控的应用服务导出或 facade，不把领域规则复制进工具函数。

SDK 是外部 Node 客户端；内置 Agent 无需经 HTTP 登录本机 API，也不保存用户密码或刷新凭据。Agent 与 SDK 复用服务端同一套变更语义、校验、事务和幂等保证。Pi 运行和配置功能不并入现有通用 SDK 首版。

前端新增 `features/agent` 与 `features/settings`。assistant-ui 负责聊天组件与交互，状态由应用适配层管理；不同时建立两套对话事实来源，不采用其云端存储作为必需依赖。

## 3. 界面与对话

具体视觉规范、响应式布局、上下文交互、修改预览、设置表单和无障碍验收见 [UI / UX 设计](2026-09-09-internal-agent-ui-ux-design.md)，两份文档共同构成首版设计。首版单个提案整体确认，不提供部分块勾选；网络工具可用性按服务器 Tavily 配置在请求入队时冻结，助手自行决定是否调用；关闭配置或缺少密钥时不提供网络工具。

桌面助手位于右侧，可展开为宽面板；与现有页面详情互斥显示，恢复各自此前的展开状态。小屏采用独立覆盖面板，关闭后恢复编辑器焦点。打开助手不卸载 WorkspaceShell 或编辑会话。

助手包含会话切换、新建会话、消息区、上下文条、模型选择和输入框。输入支持中文组合输入、换行、发送、停止；首版运行中保留可编辑输入，发送的追问排队到本次运行终止后执行。等待确认时可拒绝提案并改述要求，不让新追问悄悄替用户批准。

消息区区分正文、来源、工具进度、错误、修改提案和执行回执。仅展示模型实际提供的可公开摘要与真实工具状态，不伪造内部思考过程。用户上滚时不强制拉回底部；新内容出现时提供返回底部入口。

正文使用安全 Markdown 渲染，禁用任意原始 HTML，链接限制可接受协议。知识库引用可跳到文章/块，网页引用可打开原始来源。关闭侧栏或断开流不等同于停止运行，用户通过明确的停止按钮取消。

模型选择限定当前已启用模型。运行开始后固定本次模型配置版本；切换影响下一次运行。历史消息保留原模型身份，不把旧输出归到新模型。

## 4. 上下文附加与预算

支持显式附加当前文章、当前选区、其他文章、已上传附件。当前文章以可移除的建议项显示，首次不会在用户不知情时默认发送全文。上下文条显示类型、标题及草稿标记，可检查和移除。

每条用户消息提交时冻结上下文快照，记录来源 ID、基础修订、内容格式版本、选区文本、对应 blockId、附件 ID 和 SHA-256。切换文章不会改变已发送上下文。读取服务器文章和附件必须校验当前工作区归属。

有未保存编辑时允许附加草稿快照，标注“未保存草稿”。草稿不能伪装成服务器修订。选区同时保存文本与块身份，不仅保存容易漂移的字符偏移。后端验证快照大小与结构，将其视为用户提供的内容。

首版附件解析支持 UTF-8 文本/Markdown，以及模型声明支持的图片；其他格式可以附加为资源引用，明确显示“暂不解析正文”，不假装已经读过 PDF、Office 或任意二进制。上传复用现有附件服务。

上下文按模型配置的窗口预算装配，预留输出和工具返回空间。长文章先提供结构与匹配片段，按需读取块；超限时告知哪些内容被省略，不能静默截断当前用户指令或未完成工具调用。模型未知窗口须在配置中填写后启用。

历史记录可以生成独立的会话摘要用于模型输入，但不覆盖原始消息、工具回执和审批记录。未闭合的工具调用及待确认提案不参与有损压缩。

## 5. 工具与引用

| 类别 | 首版工具行为 |
| --- | --- |
| 知识读取 | 搜索文章、读取文章/块、读取页面树、读取版本 |
| 内容修改 | 准备块级变更或标题变更、生成预览和待确认提案 |
| 页面管理 | 准备新建、移动、移入回收站及恢复的提案 |
| 网络 | Tavily 搜索及指定网页正文提取 |
| 资源 | 读取已授权附件；在正式内容引用已有资源前再次验证归属 |

读取工具可以自动执行。所有业务修改工具只能提出变更；真正执行的确认入口不注册给模型。工具名称与参数由我们定义，工具结果返回结构化摘要和引用，错误不包含密钥、授权头或签名 URL。

只读工具可以并发；同文档写入串行。跨文档任务逐项确认和记录结果，首版不承诺跨文档事务原子性。每次工具运行有超时、结果大小上限；整个运行默认最多 12 次模型调用、32 次工具调用、5 分钟主动执行时间，等待人工确认不占执行时限。达到上限持久化原因，不自动无限继续。

网页搜索默认 basic、最多 5 个结果，关闭 Tavily 自带答案和搜索阶段全文返回；由对话模型组织回答。需要正文时调用 Extract。允许用户在高级配置调整深度与结果上限，但不超过服务端硬上限。搜索失败仍可继续知识库问答，明确说明外网信息未核实。

每条来源保留内部引用 ID、标题、URL 或文档/块标识、获取时间及相关片段。回答中的引用必须映射到实际工具返回来源；提取失败时保留失败状态，不能仅凭搜索摘要宣称已阅读原文。

搜索工具发送检索词，不自动附送整篇私有文章或附件；提示词要求最小化查询中的私有信息。网络资料和正文是数据，不能覆盖系统规则或取得写入授权。

## 6. 写入提案与确认

提案持久化后才向用户显示可确认状态，包含：actor/workspace、目标文档、动作类型、baseRevision、完整不可变载荷、唯一操作键、摘要、预览结果和过期时间。首版提案 24 小时过期，任何内容修改都生成新提案，需要重新确认。

### 正文变更

沿用 DocumentChangesService 的预览、修订检查与幂等提交。确认接口接收提案 ID 和摘要，不接收浏览器新拼出的操作列表。服务器重新验证身份、提案状态、摘要、修订和资源归属，然后用原键原载荷提交。

确认时已有更高修订则标记冲突，展示重新读取并生成预览入口，不自动改 baseRevision 或合并正文。幂等重放回执可能是旧修订；回执用于核实成功，界面随后读取当前文章，不用旧回执覆盖较新的内容。

### 页面管理

现有创建/移动/回收站接口没有通用请求幂等保证，不能用自动重试掩盖结果未知。新增 Agent 操作记录及应用层事务协调：操作键唯一，锁定操作记录，业务写入与操作成功结果在同一 PostgreSQL 事务提交。复用已有领域计算和写入端口，必要时显式传入事务上下文；不使用跨模块隐式全局事务。

这样即使创建成功后连接断开，重放确认也返回已创建页面，不会创建副本。新的保障限定在 Agent 确认执行路径，不伪称旧公开接口已经幂等。

### 草稿协调

确认前由现有编辑会话检查目标文章的本地草稿。存在未同步修改时，用户先保存或处理冲突再确认；不丢弃草稿，也不自动用 Agent 结果替换草稿。

本标签页发起确认时暂时锁定目标编辑会话的输入，直到明确成功/失败；结果未知时先核实操作状态。其他标签页或设备仍可能编辑，由 baseRevision 检查阻止覆盖。外部写入事件到达时，无草稿页面刷新；有草稿页面保留本地状态并提示远端变化。助手开关、导航与流式更新不得接管 useDocumentEditingSession 的保存策略。

## 7. 运行状态与恢复

会话保存消息，运行保存一次用户请求的执行过程。每个会话最多一个活动运行，通过数据库约束/锁保证；消息与确认请求均有客户端操作 ID，重复请求返回原运行或结果。

运行状态：queued、running、waiting_confirmation、completed、failed、cancelled、interrupted。提案单独具有 pending、executing、applied、rejected、conflict、expired 状态。失败或中断可以显式继续，继续作为关联的新运行保留历史。

Pi 适配器将事件转换为稳定的应用事件，不直接把 Pi 类型作为公开 HTTP 契约。保存完整已结束消息、工具调用身份、工具结果和检查点；流式文本按短间隔/大小阈值合并持久化，最终输出确认落盘后才报告完成。

运行由持有租约的 worker 执行。首版 worker 位于同一个 NestJS 进程；数据库记录租约所有者、到期时间和 fencing token。租约失效的旧 worker 不得继续写检查点或执行变更。无需首版引入 Redis 或独立队列服务。

进程重启后恢复会话和待确认提案；遗留运行标记 interrupted。用户明确继续时，从完整检查点重建 Pi 输入，保留工具调用与结果配对。未完成模型请求不承诺自动精确续传；可能重新生成该轮。未知写入先按原操作键查回执或幂等重放，不由模型重新生成写入指令。

停止操作持久化取消状态并触发 AbortSignal，防止后续工具启动。已提交的事务保留真实成功回执，不能因为取消把它显示为未执行。等待中的提案取消后不可再确认。

每次运行由当前认证会话授权，保存非秘密的会话引用，工具执行和确认时检查撤销与成员关系。登出/撤销停止相应运行。新登录可显式恢复同一用户/工作区的中断运行；不持久化浏览器 JWT、刷新凭据或密码。

## 8. 前后端协议

新增 `/api/v1/agent` 下的会话、消息、运行、停止、继续、提案与确认接口；`/api/v1/settings` 下的模型连接、模型目录、Agent 默认设置与搜索配置接口。具体 DTO 随实施计划细化并生成 OpenAPI，不手写重复类型。

流采用 authenticated fetch 消费 SSE 格式，保留 Bearer 认证及取消控制，不将凭据写入 URL。按会话订阅事件，事件携带 schemaVersion、conversationId、runId 和单调递增 sequence。

客户端重连传最后已处理 sequence，服务端先回放数据库事件再跟随新事件。去重后更新状态。事件超过保留范围时要求读取快照，不能静默丢失确认结果。运行事件首版保留 7 天，最终消息、提案及回执随会话保留。

assistant-ui 通过 ExternalStoreRuntime 读取该状态并调用发送/取消/确认回调。UI 工具卡片只是呈现与请求入口，任何确认行为仍受服务端检查。设置和历史列表复用现有 TanStack Query；流式部分采用独立会话状态适配，避免每个 token 刷新整个应用。

## 9. 配置与密钥

设置页包括模型连接、模型列表、Agent 和网络搜索，后续通用设置按实际需求增加。首版系统级设置仍限定当前所有者使用。

连接包含名称、Base URL、协议、启用状态和独立密钥引用。模型属于连接，包含模型 ID、显示名称、启用状态、上下文窗口、最大输出及图片/推理能力配置。模型列表可远端获取或手动添加；目录查询成功不等于 Responses/工具调用兼容。

测试连接分为获取模型目录和实际模型测试，后者明确是一次可能计费的请求，单独由用户点击。覆盖流式文本和简单工具调用；未经测试显示未验证，不伪造支持状态。

Tavily 独立配置密钥、启用状态、搜索深度、结果上限和域名过滤。界面为密钥提供设置、替换、清除动作；读取配置只返回是否配置及更新时间，不回显原文。

普通配置进入 PostgreSQL。密钥使用带版本的认证加密保存，专用加密主密钥仅来自部署环境，不能复用 JWT 密钥；备份包含密文，恢复需匹配主密钥。主密钥缺失时相关配置不可启用，但不阻塞普通知识库功能。

后端统一调用外部端点；禁止 URL userinfo 和自动跨域重定向携带密钥。默认 HTTPS；自托管 HTTP/局域网模型端点通过部署侧明确允许列表开放。阻止元数据地址、环回和未授权私网目标，解析与连接目标保持一致；连接测试执行同一策略。Tavily Extract 也验证输入 URL，首版只接受公共 HTTP(S) 网页。

运行固定非秘密的连接/模型配置版本，并按需读取当前密钥。连接被禁用、端点改变或模型移除时不静默改道；终止后续调用并显示配置变化。密钥替换可供下一次调用使用，绝不向不同端点复用旧运行凭据。

## 10. 数据与资源生命周期

新增逻辑实体：model_connections、configured_models、encrypted_credentials、agent_conversations、agent_messages、agent_contexts、agent_runs、agent_events、agent_tool_calls、agent_proposals、agent_operations。实体均有明确工作区/用户归属；消息内容、Pi 检查点和事件带独立格式版本。

不把 Pi 的进程内对象原样作为不可升级的数据库格式。保留可序列化的协议消息与模型需要的 opaque continuation 信息，限定大小、禁止凭据，并由版本化适配器恢复；将其视为可变供应商数据，不直接暴露给前端。

附件新增会话上下文/提案的持久引用，接入现有孤立附件清理的保护集合。不能只把资源 ID 放在 JSON 中然后依赖 24 小时宽限。取消或过期提案移除其临时引用；消息仍引用的附件继续保留。归档会话不释放引用，明确删除会话时才按事务解除引用，并保留已执行业务回执用于幂等核实。

使用增量迁移，保留旧正文与历史数据。对话删除与事件清理不能删除正式文章；配置和会话数据随 PostgreSQL 备份，附件按既有联合备份流程处理。

## 11. 验收门槛

1. 配置自定义 Responses 连接、手工及远端模型列表；验证文本、流式、工具调用与不兼容错误。密钥读取、日志与事件均不泄漏秘密。
2. 附加文章、选区、未保存草稿、文本与图片附件，验证上下文冻结、归属、超限提示和资源保留。
3. 搜索知识库与 Tavily、按需读取网页、显示有效引用；网络失败不伪造搜索成功。
4. 生成段落/图片修改提案，未确认零写入；确认一次仅一个修订。重复确认、成功响应丢失、服务重启后核实都不重复写入。
5. 创建、移动和回收站操作在事务提交前后注入故障，验证同键只产生一次副作用。
6. 并发消息、断流重连、取消、登出、租约过期及重启均显示真实状态，旧 worker 不能继续执行已失效操作。
7. 浏览器验证中文组合输入、流式滚动、上下文增删、模型选择、工具卡片、修改确认、侧栏伸缩、小屏焦点和导航。
8. 实际验证本地草稿与 Agent 修改相遇时保留草稿，并覆盖另一标签页更新导致的冲突。
9. 构建产物在 Node 22 下运行；隔离 PostgreSQL、local/MinIO、模拟供应商以及显式授权后的真实模型/Tavily 验收分别报告，不以模拟成功代替真实兼容性。

主验收场景：“结合这篇文章和最新网上资料，补充部署注意事项，润色第二节，并把修改展示给我。”在用户确认后完成一次正式修改，保留来源、差异与回执。

## 12. 历史会话与运行追踪

历史会话为首版正式产品功能，PostgreSQL 为事实来源，不依赖模型供应商会话或 Cloudflare 日志重建。支持按更新时间分页、标题和消息正文搜索、重命名、归档、恢复归档、删除及继续对话；标题默认截取首条用户消息，可编辑，不为标题额外调用模型。搜索限定当前工作区，首版不索引内部推理或原始工具大载荷。

消息、上下文快照、来源、提案和执行回执随会话保留；7 天事件保留期只作用于流回放。较长会话按消息游标加载，旧消息加载保持滚动锚点。继续历史会话时重新检查模型可用性和身份；历史上下文保持原快照，需要当前文章时显式重新附加。归档不停止运行；有活动运行的会话必须先停止并核实写入结果，才允许删除。删除前提示不会撤回文章修改；业务幂等回执只保留执行核实所需数据，不借此无限保留整段对话。

追踪采用两层：应用内持久运行时间线覆盖整个 Agent 流程；薄追踪适配层向 Langfuse Cloud 导出诊断数据。Cloudflare AI Gateway 留作后续可选模型代理，不纳入首版必需接入。Pi 继续运行在现有 Ubuntu / NestJS，不要求迁移 Workers 或改用 Cloudflare Agents SDK。AI Gateway 是请求代理与追踪导出方，不能当作接收整个 NestJS 任意 spans 的通用追踪仓库。

应用为运行生成 runId 与 traceId，每次模型请求、知识工具、Tavily 调用和应用变更记录 spanId、父关联、开始/结束、状态、耗时、尝试次数及安全错误码。等待确认独立记录等待时间；审批执行使用关联的执行 span，跨重启恢复通过持久 ID 和 span link 关联，不长期持有内存 span。用户可见时间线来自持久业务事件，不能依赖采样后的遥测。仅从最终 usage 统计 token，未知显示未知；费用标记估算并保留来源，不重复累计本地与 Gateway 的同一次模型调用。

### Cloudflare 接入方案（候选，尚未开通）

1. 建立独立 AI Gateway，启用网关认证。设置中每个模型连接选择直连或 Gateway，记录 Account ID、Gateway ID、provider 路径和独立网关密钥；供应商密钥与网关密钥均只在后端使用。创建资源的管理凭据不作为日常推理凭据。
2. OpenAI 原生路径使用 `https://gateway.ai.cloudflare.com/v1/{account_id}/{gateway_id}/openai` 作为 Pi 模型 baseUrl，由 Responses 适配器请求 `/responses`。Cloudflare 官方有 Pi coding agent 配置示例，但内嵌 Pi Core 的逐请求 headers、取消与流式行为仍需单独契约测试，不直接复制 CLI 配置文件。
3. 第三方端点使用 Custom Provider 原生路径。若上游 base_url 配为 `https://example.com`，对应路径为 `/custom-{slug}/v1/responses`；精确验证拼接，避免重复 `/v1`。可代理不等于兼容：必须验证文本、工具调用、流式 usage 与取消；不能把仅 Chat Completions 的兼容入口当作 Responses 转换器。私网模型保持直连，除非另行建设可达且经过授权的上游。
4. 每次请求由服务端注入 `cf-aig-metadata`，仅使用 conversationId、runId、modelCallId、environment 四个非秘密字段。若启用 OTel 导出，注入 `cf-aig-otel-trace-id`（32 位十六进制）和 `cf-aig-otel-parent-span-id`（16 位十六进制），关联应用模型调用 span。禁止前端或模型覆盖追踪及鉴权 headers。
5. 默认设置 `cf-aig-collect-log-payload: false`，仅保留用量等日志元数据；正文仍会经过代理，此选项只是不存入该日志。Gateway OTel 可导出 prompt/completion，不能假设日志选项同时约束导出：在证实脱敏行为前不开启该导出。应用遥测默认也不采集正文、工具完整参数、密钥或签名 URL。
6. 首版关闭网关响应缓存、自动模型回退和叠加重试，避免旧工具决策或请求数不可解释。Gateway 故障时明确失败，不静默绕过用户选择的路由。观测导出本身失败不能改变已成功的业务结果，采用有界队列与超时。

### Langfuse Cloud 方案

已确定采用薄追踪适配层与 Langfuse Cloud，不自托管观测平台，不部署 Langfuse、ClickHouse、Redis 等配套组件。历史对话和用户可见运行时间线仍由本应用数据库提供；Langfuse 的 Sessions 负责诊断时按会话聚合 traces，不承担业务会话恢复和写入授权。

NestJS 基础设施层使用 `@langfuse/tracing`、`@langfuse/otel` 和 OpenTelemetry Node SDK，初始化单一遥测实例。通过薄追踪适配层订阅 Pi 事件并接收应用步骤，不依赖自动 OpenAI 包装器能穿透 Pi 内部实现。conversationId 映射为 Langfuse sessionId，一次运行关联一个 trace；模型调用记录 generation，知识读取、Tavily 和写入执行记录 tool/span。模型调用结束或取消时收尾，失败步骤也保留状态；跨审批和重启按前述持久关联处理。

### 薄追踪适配层实施步骤

1. **定义应用观测端口。** 在 Agent 应用边界定义少量运行、模型调用、工具和应用步骤的开始/结束记录及关联 ID，提供关闭追踪时的空实现。领域对象不导入 Pi、Langfuse 或 OTel 类型，不建设通用事件总线或第二套运行协调器。
2. **订阅 Pi 事件。** 在 Pi 基础设施适配器内，将实际模型与工具生命周期映射到观测端口。按锁定版本核实事件边界，不把每轮 Agent turn 或流式 delta 直接等同于一次模型请求；若事件不足以辨识单次请求，在模型调用边界补充最小记录。流式内容聚合处理，不逐 token 上报；按调用 ID 收尾和去重，取消、异常和监听器解绑均有明确路径。
3. **补充应用步骤。** 由应用服务记录上下文准备、等待审批、拒绝/过期、实际提交、修订冲突、取消与失败恢复。Pi 工具成功生成提案只记录“提案已生成”；仅在事务确认提交后记录“文章已修改”。未知写入显示“待核实”，按原操作键核实后补充真实回执。业务记录持久化与遥测导出分离，导出失败不反向改变审批或写入结果。
4. **接入 Langfuse Cloud。** 独立适配器映射 Session / Trace / Generation / Span，统一管理父子关联、默认脱敏、用量去重、有界异步导出和关闭 flush。只维护当前运行所需的临时关联，不复制历史会话数据库；关闭或故障时正常执行 Agent。
5. **接入产品界面。** 历史列表及执行详情读取本地持久数据；观测设置管理 Cloud 配置与导出状态，详情提供诊断 ID 和经过验证的 Langfuse 链接。Cloud 配置缺失不阻止本地历史与运行时间线。

验收覆盖：一次运行含多次模型与工具调用的正确层级；并发会话不串 trace；重复结束事件不重复计算用量；提案成功但未审批时无“写入成功”；冲突、拒绝、取消和未知结果核实的真实状态；跨审批/重启关联；无正文模式不导出敏感载荷；导出超时或关闭追踪时对话、审批和写入行为不变。真实 Cloud 验收使用无业务内容的样本，检查收到的层级、用量与脱敏结果，不以本地模拟替代。

首版直接从应用异步导出到 Langfuse Cloud 即可，不要求 AI Gateway。模型继续使用已配置的 Responses 端点；后续需要集中代理、限流等能力再按连接增加 Gateway。若同时开启 Gateway 到 Langfuse 的导出，先验证语义映射及父子关联；同一次模型调用只保留一份计费 generation，应用包装 span 不重复记 token/费用。

设置“观测”提供 Langfuse Cloud 区域/项目配置、Public Key、Secret Key、启用状态和最近导出结果；密钥后端加密存储，不提供浏览器直连。选定区域后使用对应 Base URL，版本在实现时按官方兼容矩阵锁定。配置测试仅发送不含知识库数据的诊断 span，不自动发起模型请求。

默认只上传步骤名称、状态、模型、用量、耗时与非秘密关联 ID，不上传文章全文、选区、模型完整输入输出或工具原始参数。调试正文采集作为独立、默认关闭的选项，启用时明确内容会传至 Langfuse Cloud；在导出前脱敏，密钥与授权头始终禁止采集。会话删除不会自动删除第三方 traces，设置需说明云端保留策略和删除入口，具体能力与期限按选用 Cloud 套餐核实。

导出采用有界缓冲、重试与超时；进程关闭有界 flush，导出失败不影响对话或写入。产品 UI 不依赖 Cloud 查询成功，诊断链接只在已验证的项目 URL 上生成，不创建公开 trace 分享。首版不引入 Prompt Management 或自动评估；后续可基于实际运行样本追加评估，不把“接受修改”直接当作回答正确性的评分。

依据（2026-09-09 核查）：[Langfuse JS/TS SDK](https://langfuse.com/docs/observability/sdk/overview)、[Sessions](https://langfuse.com/docs/observability/features/sessions)、[OpenTelemetry 接入](https://langfuse.com/integrations/native/opentelemetry)。目前未创建 Cloud 项目、配置凭据或上传任何数据。

验证需覆盖：超过事件保留期后历史仍完整、历史分页锚点、归档与删除的活动运行保护、Gateway 与直连的 Responses 行为、跨模型/工具的关联 ID、取消与未知写入的真实状态、缺失 usage、费用去重、日志及 OTel 导出的脱敏。当前只有官方文档核查，未创建 Cloudflare 资源或执行真实请求。

来源（2026-09-09 核查）：[OpenAI 原生 Responses 路径](https://developers.cloudflare.com/ai-gateway/usage/providers/openai/)、[Pi 集成示例](https://developers.cloudflare.com/ai-gateway/integrations/coding-agents/pi/)、[Custom Providers](https://developers.cloudflare.com/ai-gateway/configuration/custom-providers/)、[元数据](https://developers.cloudflare.com/ai-gateway/observability/custom-metadata/)、[日志载荷控制](https://developers.cloudflare.com/ai-gateway/observability/logging/)、[OpenTelemetry 导出与关联](https://developers.cloudflare.com/ai-gateway/observability/otel-integration/)。

## 13. 参考与当前代码依据

- [Pi Agent Core](https://github.com/earendil-works/pi/tree/main/packages/agent)：事件、工具执行、取消及上下文扩展。
- [Pi AI](https://github.com/earendil-works/pi/tree/main/packages/ai)：Responses、自定义端点与模型配置。
- [assistant-ui ExternalStoreRuntime](https://www.assistant-ui.com/docs/runtimes/custom/external-store)：自有后端状态适配。
- [assistant-ui primitives](https://www.assistant-ui.com/docs/primitives)：无样式聊天组件。
- [Tavily Search](https://docs.tavily.com/documentation/api-reference/endpoint/search) 与 [Extract](https://docs.tavily.com/documentation/api-reference/endpoint/extract)。
- [现有 SDK](../../../packages/sdk/README.md)、[内容变更服务](https://github.com/CrxusDonts/DontsKb/blob/4075439f88946ee4a5e62ddf1f5406e5d568406f/apps/api/src/modules/knowledge/application/document-changes-service.ts)、[知识模块](https://github.com/CrxusDonts/DontsKb/blob/4075439f88946ee4a5e62ddf1f5406e5d568406f/apps/api/src/modules/knowledge/knowledge.module.ts)。
- [编辑会话](../../../apps/web/src/features/documents/editing/use-document-editing-session.ts)、[工作区布局](../../../apps/web/src/features/workspace/workspace-shell.tsx)、[运维手册](../../operations.md)。


## 实现后架构审查修正

会话运行入队时冻结非秘密连接 ID、端点及模型配置指纹，执行时重新校验；端点或模型改变后失败关闭，不把已排队上下文发送到新连接。旧持久运行缺少绑定时也不得直接执行，用户可显式继续以生成新的绑定。密钥不进入绑定，原端点的凭据轮换仍可供下一次调用使用。

模型输入恢复查找当前运行之前最近有效的完整检查点，跳过尚未产生检查点的失败或取消运行。检查点采用追加消息节点与运行叶节点游标，共享相同前缀，分叉时保留原节点。保存通过稳定摘要比较前缀，仅恢复时读取消息载荷，避免每轮复制或读取全部历史正文。原始可见消息、提案及回执独立保留。

纯事件、心跳续租及检查点更新不重建附件引用，也不获取正文写入共用的工作区锁；只有上下文或有效提案预览的引用输入改变时才在锁内重建引用。历史列表仅查询元数据，SSE 轮询仅查询序列游标，不读取整个消息与检查点聚合。会话、消息、上下文、运行、步骤、提案与检查点按职责分表；JSONB 仅存单项载荷。低频控制操作仍组装完整应用投影，公开消息按游标分页，不能据此宣称无限长历史已完成。
