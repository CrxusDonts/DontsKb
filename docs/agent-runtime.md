# 通用个人 Agent：任务、业务审批与个人设置

[文档导航](README.md) · [方案 A](superpowers/specs/2026-11-07-agent-redesign-design.md)

当前实现位于`backend/agent`，采用 AgentScope Java **2.0.5**、Java 25、Spring MVC。用户已于2026-11-15允许升级官方正式版，未保留SDK补丁或响应改写层。已有文字问答、本人知识研究及文章审批的任务链路；真实模型兼容性仍需按具体构建单独验收，当前不再保留阶段门禁或开发预览开关。旧 Pi Provider 已删除，不双写、不自动回退。阶段3接入文章和收集业务结果；阶段4接入只读 MCP、逐项审批的受控服务写入、确认记忆及共享客户端，其他边界见下文。

统一 Agent 的前端已按backend/ Java 契约适配，见[前端适配任务](redesign/tasks/09-04-unified-agent-frontend.md)。下文按类型装配工具、研究计划与完成自检的说明对应后端 `main` 及历史任务；新客户端的请求、事件与提案行为见“数据、安全与协议”。此适配不代表本地 8080 或生产后端已经切换。

## 简单问答与知识研究

默认文字问答不强制计划或额外自检请求，工具目录为空。任务解析为「知识研究」时装载原生 Plan Mode、可信 Skills 和知识只读工具。`plan_enter` / `plan_write` 的工作区适配器只接受当前执行的 `plans/PLAN.md`，计划进入 PostgreSQL，不开放宿主文件。研究始终只读，移除将计划转换为代码执行授权的 `plan_exit`。可信技能使用框架 `HarnessSkillMiddleware` 与固定打包的研究方法；禁用本地技能扫描、动态技能、自学习、shell、任意文件、任意 URL 访问和子 Agent；研究可使用后文显式授权的只读 MCP。

`search_knowledge` 调用知识模块公开搜索 API，owner 由服务端执行上下文提供。`read_document` 首次读取时调用公开一致快照及 Markdown 投影，将文章标题、revision、SHA256 和不可变正文保存为任务材料；后续读取固定到同一版本。用户可选择最多5篇显式上下文，在受理时冻结；单任务最多20份材料。网页或文章正文都是不可信数据，不能扩大权限。

普通知识/连接材料每条最多64KiB；Tavily完整网页提取材料每条最多1MiB，每任务累计仍为1MiB、最多20份；超过16KiB的材料在任务关联落库后经公开AssetUploadApi进入私有S3。工具按12,000 UTF-16字符分页，避开代理对；读取位置持久化为连续前缀，不能跳过未读页后冒充完整阅读。快照区分冻结字符数和实际读取字符数。材料查看接口不改变模型阅读记录。先完成全部显式材料的归属和大小检查，再受理任务；此时没有S3副作用。后台按持久材料ID准备稳定对象键，未知上传与元数据确认按原操作核实，失去租约也不改用新键创建副本。当前回答仍限64KiB，超限受阻，不静默截断。

## 完成检查

框架 `AgentResultEvent` 只是候选回答。provider 的 `stop` 表示正常文字结束；`tool_calls` 还必须出现实际工具调用块并进入允许目录；截断、过滤和缺失结束不能完成。

简单问答使用 `answer_presence_v1`。知识研究还要求当前目标revision、计划、实际读过的来源引用和成功的 `research_rubric_v1`：模型检查目标覆盖、材料依据、限制说明及未完成项。自检接收实际读取的材料正文，不只检查元数据；证据超过48,000字符时受阻，需缩小任务。此为模型自检，不能证明语义正确。

发现缺口后允许一次框架反馈补齐，所有额外模型请求仍预留同一预算；补齐前的草稿和检查追加到 `agent_completion_checks`。缺口仍在、预算不足或存储失败都不能完成。最终结果、完成检查、任务状态和事件同事务保存。

## 文章修改切片

选择「文章修改」才开放 `read_document_structure` 与 `prepare_document_edit`。模型准备不可变候选，不能调用正式确认入口。原生 Permission/HITL 把提案工具暂停到 ASK；提案保存来源完整原生正文、候选、语义计划、基准修订、目标 revision、digest 和30分钟有效期。超过16KiB的提案经稳定操作键进入私有S3；不把完整正文塞入SSE。

用户可检查修改前后全文、格式/属性和转换告警。确认只传提案ID、digest、客户端操作UUID；服务端再次检查当前与发起设备会话、owner、有效期、目标revision、资源归属和baseRevision。正式保存复用 `knowledge.api.KnowledgeEditApi` 的语义编译/CAS/历史/投影与不可变操作回执，和产品提案状态/操作记录同事务提交。文章版本变化会保留原提案并标记冲突，不修改原baseRevision，也不自动合并。拒绝、停止与过期只撤销尚未执行的提案；既成回执不会变成“未执行”。

确认一个提案只代表该次业务写入。没有其他待确认提案时，同一任务按原预算重新排队；Harness 通过2.0.4正式 `ConfirmResult` 和外部工具结果入口消费权威回执，继续剩余目标。最终还需回执存在、当前目标和 `business_receipt_rubric_v1` 检查通过，才完成任务。模型结束或首篇保存均不能代替全目标完成。业务完成自检使用当前目标下已批准变更计划的有界摘要、变化块身份及独立权威回执，不再重复携带修改前后全文或因其超过48,000字符硬阻塞。每项证据限制4,000个JSON字符，变更摘录最多1,000个UTF-16字符且避开代理对边界，变化块身份保留完整ID的有界前缀；截断及未复核整篇正文均带显式limitations。完整批准候选与回执仍原样持久化并可查；摘要自检不能证明全文语义正确。保留一次缺口反馈，研究证据的原边界不变。

未知确认结果先按原操作或提案查询；仍无法确定时使用原ID/digest重试，不重建写入命令。浏览器按origin/owner/文章/提案分别持久化未结操作；任何pending优先保护编辑会话，旧响应不能覆盖另一提案的pending。收到成功回执后重新读取最新文章，再由现有修订/草稿保护流程接收；不会拿旧回执中的候选直接替换当前正文。文章情境面板与Agent完整页使用同一会话/任务快照；附加上下文需要显式操作，只传已保存文章身份，不把本地未提交编辑当成服务器正文。确认前检查本机草稿，当前编辑器入口还会先协调保存。

本切片读取文章原生结构限64KiB，完整提案封套限4MiB；超限明确受阻，不截断。收集箱文字条目、卡片情境、连接目录与受控MCP、个人记忆已在后续切片接入，具体边界见下文。原生物理设备与真实外部服务验收仍未完成，生产能力开关保持关闭。

## 收集箱与提案调整

卡片详情中点击「问问 Agent」会打开绑定当前卡片的 `ContextAgentSidebar`（也可发起 `organize_capture` 任务），按 origin、owner 和卡片隔离会话及草稿。系统固定已保存的卡片修订；读取接口同时提供正文、追记（兼容聚合为 `note`）、快照主文、AI 摘要/图片说明与标签，链接若尚无快照正文可使用一次 Tavily Extract。网页读取失败时可以重试，也可以补充正文再整理。模型填写标题和正文，系统加入来源段落并准备「审阅草稿」。确认在知识库创建一篇新文章，卡片原文与追记可继续查看。

已有 Mermaid 或 draw.io 图块可从块菜单选择「让 Agent 改图」。系统协调编辑保存，提交 `replace_article_diagram`，固定文章修订与图块 ID。模型生成完整图源，系统渲染后将真实 PNG 交给支持图像的模型检查；通过检查的版本进入「审阅图表」，可以切换原图与修改结果。确认使用原修订保存，保留原图块 ID、文章标题和其余正文。版本冲突时可查看最新文章，再选中目标图发起任务。

两条流程复用任务队列、最新确认的模型选择以及既有审批权限。V5 将目标和阶段检查点保存到任务。前端可以刷新后查看同一提案，继续执行时复用已完成的取材、草稿或预览。用户确认后，正文、正式回执和任务完成状态在同一事务提交，最后的答复和文章入口由回执生成。提案拒绝后可从原入口重新发起，过期可重新审阅。确认结果未知时按原操作和提案核实。

通用 Agent 也可以请求在收集箱新建未发布的文本卡片。`capture.api.CaptureAgentApi` 复用收集模块的幂等创建、归属检查和不可变创建回执，普通收集创建接口不开放任何来源伪造字段。材料按独立的卡片 ID、修订和摘要保存。

没有授权时，原生ASK暂停为不可变`capture_note`提案，卡片预览标题与正文前三行，可展开全文，确认与卡片/回执在同一业务事务提交。有授权时，同一原生调用仍经过服务端授权检查与事务回执；工具执行不直接完成用户目标。授权绑定owner、会话、发起设备会话、`create_capture_note/new-inbox-text`范围，最长一小时，可撤销；只用于授权之后受理的任务。其他登录会话不会继承，文章修改不能借用此授权。

文章和收集卡片均可打开共享情境侧栏。附加当前内容需要显式操作，使用已保存身份；创建/修改回执后重新查询业务数据。文章提案的「调整要求」只向当前会话草稿追加“请调整：”并聚焦，不发送或确认。用户选择“引导当前任务”并显式发送后，才推进目标 revision、撤销尚未应用的旧提案并保留审计、用量和已提交结果；新的候选重新确认，不能改写旧提案或自动套用新 baseRevision。

## 服务连接与个人记忆

设置支持创建连接、探测目录、查看风险分类、逐项授权、撤销工具授权及撤销连接。目标只来自部署侧配置的精确profile，默认HTTPS；只有显式本地测试profile可用回环HTTP，不启用STDIO或宿主程序执行。密钥使用独立、带版本的AES-256-GCM主密钥加密，AAD绑定owner与连接，仅返回是否配置。浏览器不持久保存连接凭据。

研究仅可执行部署侧`read-tools`明确列举的只读MCP工具。服务操作另需`write-tools`部署契约、设备提案权限和每次独立审批；未满足者在目录中可见但禁止启用，不以`readOnlyHint`降级。收集低风险授权是独立的本地业务能力。连接授权绑定设备、工具和一小时有效期，任务受理时冻结允许范围和目录摘要；执行前、初始化后及HTTP实际派发前重新校验；只读证据写回亦复核权限，外部写入的既成回执按事实保存。目录向模型提供真实description和inputSchema。初始化探测成功不代表全部工具已实测。

MCP使用2.0.4正式`McpAsyncClientWrapper/McpTool`及其0.17.2 SDK；传输沿用Apache5安全连接策略，为实际socket固定已校验IP，保留Host/SNI/证书验证，拒绝私网、跨源、代理及重定向。原始响应每次最多512KiB、最终文字/目录64KiB、参数16KiB、网络绝对期限20秒；阻塞网络与鉴权/JDBC在有界虚拟线程/专用scheduler隔离。SDK和框架原始日志关闭，只记录产品安全状态。MCP证据进入冻结材料与S3，同一callId绑定规范输入，恢复重用原材料；不能混用旧SHA与新响应。

个人记忆默认关闭，只保存用户主动确认的稳定事实和偏好。支持查看来源会话/时间、纠正、撤销和清空；CAS与操作UUID处理冲突和未知响应。服务端拒绝常见凭据与签名URL，撤销同时清除正文及旧操作回执中的正文。2.0.4已废弃旧`LongTermMemory`接口；实现使用原生Harness `MemoryGetTool`和只读虚拟`WorkspaceManager`，不打开宿主文件或SQLite。每次provider请求实时读取PG确认内容，临时注入而不写入框架checkpoint；纠正/撤销不会由旧框架记忆副本重新注入。已经生成的回答及用户自己写过的历史消息仍属于会话历史，删除记忆不会删除这些业务记录。

共享Web客户端提供桌面及移动视口的发送、排队、引导、停止、材料、审批及设置。原生桥复用同一认证fetch、流式Response和AbortSignal，入口与工作区统一，不再需要开发预览环境变量。Android debug构建与不同浏览器登录会话的共享快照不等于真机、物理输入法、原生软键盘或屏幕阅读器验收。

## 经审批的外部服务操作

任务解析为「服务操作」（`kind=action`）时装载 `list_connection_actions` 和原生 ASK 的 `prepare_connection_action`。当前操作任务仅列目录与准备提案，资源身份和基准版本须来自明确输入；尚未在同一操作任务中开放外部资源只读查询。部署侧必须在 `write-tools` 声明工具风险及 `receipt-tool`，后者必须位于只读白名单；探测目录还须具有所需操作、输入摘要、资源与版本字段。只有契约满足时目录才出现服务端标记 `x-dontskb-action`。设备授权范围为 `proposal-only-connection`，仅允许提出申请；低风险、内容修改和高风险远程操作均逐项展示不可变提案并由用户确认。远端 `readOnlyHint` 不参与授权，研究工具仍只读。

批准内容包含连接、工具、风险、资源、`baseRevision`、全部参数及目录/部署契约摘要。模型参数最多12KiB，整个提案最多16KiB并内联PG；超限拒绝，不在审批事务内调用S3或MCP。参数不得夹带操作ID、输入摘要或凭据字段。服务端以提案UUID作为稳定远程 `operationId`，以规范输入计算 `inputHash`，客户端确认UUID只用于本地确认幂等，不替换远程操作身份。

确认接口仅提交本地操作并返回 `executing`；独立、有界后台worker领取PG租约和fencing后，使用2.0.4正式 `McpTool` 派发已批准参数。外部网络调用不跨数据库事务。等待会话锁后重新读取任务与租约，实际HTTP派发前再次鉴权；不能凭锁等待前或MyBatis一级缓存中的旧状态继续写入。首次外部执行从原任务预留一次工具及60秒；后台同时最多2项，外部操作租约60秒。

远程适配器必须提供按 `operationId` 幂等、按 `baseRevision` 原子冲突检查及权威回执查询。执行和查询返回文本JSON：`operationId,status,inputHash,targetId,revision,resultHash`；状态为 `applied/rejected/pending/not_found`。应用校验原操作与输入摘要，成功还须匹配目标、结果修订和SHA256。此部署契约需要真实服务单独验收，不能让任意MCP工具因字段齐全就被视为拥有原子提交保证。

工具写请求进入实际HTTP派发边界后丢响应、超时或进程/租约中断进入 `unknown`。派发前预算耗尽、身份/连接/授权拒绝或初始化失败则持久化为 `rejected`，保存无凭据原因，并把当前等待任务置为可继续的 `blocked`；不得伪造未知远端结果。对已拒绝提案核实只返回终态，不派发、不消耗核实预算；可单独拒绝并显式申请新预算。已发生写入的只读核实失败仍保留unknown，不能误称远端未执行。用户「按原操作核实服务结果」调用 `POST /proposals/{id}/reconcile`，只查询原操作，绝不重新派发写入；`not_found` 仍保持未知。核实请求UUID及digest在浏览器持久化，断网后沿用原ID。每次显式核实授权一个独立、最多60秒的只读请求预算，不清零原任务用量；累计核实用量可在任务快照查看，每项操作最多20次外部派发。原任务预算不足时，已核实回执仍保留，后续模型执行需既有「继续任务（新预算）」授权。

执行中或未知的提案阻止目标引导与任务续跑，避免另起命令掩盖未决操作。停止在派发前阻止写入，远端已提交后到达的真实回执仍保存，已取消任务不会因此重新排队。回执只证明该项操作，任务仍需原生外部结果恢复和当前目标完成检查。连接撤销、权限变化、目录或部署契约变化会阻止新的派发，不能自动降级或重试写入。

## 排队、引导、停止与恢复

运行中默认创建排队任务，不改变当前目标；排队目标可按baseRevision编辑或撤销。只有显式「引导当前任务」才记录新的目标revision。旧执行被停止，旧revision不能提交片段、材料、计划、框架状态或结果；新执行使用同一任务和既有材料。引导不扩大工具范围、不重置预算。

每次授权最多12次模型请求、32次工具调用、300秒主动执行；请求和工具在真正执行前持久预留。任务详情展示累计用量及授权轮次。停止先为 `stopping`，执行确认停止后 `cancelled`；断线或关闭页面只停止观察。

重启的过期执行进入 `blocked/execution_interrupted`，保留材料、计划、片段和预留，不自动重发未知模型请求。用户显式「继续任务（新预算）」才创建新的预算轮次；操作UUID幂等，累计用量不清零。框架会话按task稳定存储，当前run调用通过fencing适配读取/更新同一JDBC断点，旧worker不能覆盖。同目标修订的编辑继续消费已确认回执，不重放正式业务写入；编辑目标被显式引导到新revision时，旧原生ASK断点只保留审计，新revision使用独立框架断点，产品材料、回执及累计预算保留。

## 数据、安全与协议

V21保存会话、任务、执行、事件、结果和非秘密模型绑定；V22增量加入研究材料、目标操作、阅读位置、授权预算轮次与完成检查，V23新增附件幂等准备记录，V24加入不可变提案、确认操作日志和待确认状态；V25增加收集授权与卡片材料，V26增加个人记忆，V27/V28增加MCP连接、权限快照、调用审计及规范输入指纹。V29增加受控外部操作、提案状态和租约，V30增加独立核实预算及累计用量。`JdbcAgentStateStore`独立commit，不等于业务事务；关闭自动建表。Redis仍使用既有Redisson/Sa-Token，不保存权威任务。

后台最多2个任务、每会话1个活动任务。虚拟worker和专用有界Reactor scheduler隔离JDBC，Servlet不等待模型循环。30秒租约/fencing保护所有提交。任务冻结owner与发起设备会话的不可逆引用，不保存Bearer；运行前、模型/工具边界及运行中检查会话撤销。Jackson2/3分别配置，不替换公共mapper。模型与连接重定向及自动重试关闭。

公开API统一为 `/api/v1/agent`，JSON使用 `{code,desc,data}`；静态Java OpenAPI生成客户端：

| 接口 | 行为 |
| --- | --- |
| GET `/models` | 非秘密绑定及配置可受理状态，不代表模型实测 |
| GET/POST `/conversations` | 最近50个本人会话、幂等创建；返回本人具体任务/待确认提案的 attention 入口，不赋予会话完成状态 |
| GET `/conversations/{id}/snapshot` | 一致快照：会话元数据、`messages`、`references`（可见 `WorkRefSummary`）、`tasks`（含 `deliveries`、`sourceRef`、`triggerMessageId`/`parentTaskId`/`reworkOfTaskId`）、计划、材料元数据、结果和 `sequence` |
| POST `/conversations/{id}/messages` | 统一幂等消息入口（`operationId`）：按 `action`（`auto`/`new_task`/`steer`/`resume`/`status_query`）统一承载新建任务、显式引导、续跑授权、状态查询与修改澄清；支持类型化 `contextRefs`、版本化 `targetRef` + `rework`、本地文件（`executionInputs.inputAssetIds`）、`skillIds`（最多 5 项）、固定 `workflow` 与 `expectedSelectionRevision` |
| GET `/conversations/{id}/references` | 归属隔离的会话工作引用列表（文档/收集/材料/产物/提案/消息 `WorkRefSummary`），供定位引用版本与定向修改/返工 |
| PATCH `/tasks/{id}` | 编辑排队目标；operationId、baseRevision、instruction |
| POST `/tasks/{id}/cancel` | 请求停止或撤销排队 |
| GET `/context-documents?q=…` | 本人活动文章候选 |
| GET `/tasks/{id}/materials/{materialId}?offset=…` | 归属隔离的冻结材料分页 |
| GET `/tasks/{id}/workspace` | 归属隔离的任务工作区只读聚合（输入资产、工作区产物、文件树与终端命令日志） |
| GET/POST `/skills` | 查询内置与本人技能列表（支持 `enabled`/`q` 筛选）；按标准 `SKILL.md` 创建自定义技能（可附带 `references/*` / `scripts/*`） |
| GET/PUT/DELETE `/skills/{id}` | 查看内置或本人技能详情、按 `baseRevision` 乐观锁更新或删除本人技能 |
| PATCH `/skills/{id}/enabled` | 启用/停用内置技能偏好或本人技能 |
| POST `/skills/import` / `/skills/inspect-url` / `/skills/import-url` | 导入本地 `.md`/`.zip` 技能包（支持 GitHub Download ZIP），或解析并导入 GitHub 仓库（`owner/repo`、仓库根地址、`/tree/`、`/blob/`）、公开 `.zip` 与 `SKILL.md` 直链 |
| GET `/proposals/{id}` | 归属隔离的不可变完整候选与回执 |
| POST `/proposals/{id}/confirm` | digest与operationId确认；不接收客户端重构操作 |
| POST `/proposals/{id}/respond` | digest与operationId提交 `user_input` 结构化确认回复或跳过，并唤醒任务继续执行 |
| POST `/proposals/{id}/reconcile` | digest与幂等操作UUID；仅核实原外部操作回执 |
| POST `/proposals/{id}/reject` | 拒绝不可变提案 |
| GET `/operations/{operationId}` | 按原确认操作核实权威结果 |
| GET `/conversations/{id}/events?after=…` | authenticated fetch SSE（`schemaVersion: 2`，支持 `taskId` 可空的 `message` 事件与 `delivery` 交付状态更新），凭据只在头部 |

SSE先读快照再按同一单调 `sequence` 续传；重复去重、缺口重同步，拒绝非 `schemaVersion: 2` 事件。7天增量保留边界或未来游标返回409，最终结果不依赖增量。连接25秒且重新鉴权，最多64观察者。客户端提前断开触发 `AsyncRequestNotUsableException` 由 `ApiErrors` 单独在 DEBUG 级别忽略，已提交或 `text/event-stream` 响应不再尝试序列化 `{code,desc,data}` JSON 错误包。

Web `features/personal-agent` 只消费 Java 生成协议。完整页 `/agent?c=<会话 id>` 的当前会话由 URL 决定；仅在没有 `c` 时，将旧的 origin/owner 会话选择缓存用于初始跳转。`WorkspaceShell.sidebarContext` 承载按今天、昨天、过去 7 天、更早分组的历史列表，保留标题搜索、最近活动排序；不按任务状态筛选会话。普通会话只显示标题，活跃任务和待你确认事项以可操作提示显示。主区顶栏高 46px，对话区最大宽 680px；用量弹层合计当前会话任务的模型请求数、工具调用数与执行毫秒数。

除设置页外，外壳支持 ⌘J 开关 340px Agent 面板；窄屏沿用外壳 Sheet。原生壳报告的底部安全区与键盘重叠高度用于对话容器底部避让，不把浏览器模拟当成真机验收。面板与完整页使用同一 `AgentConversation`，展开携带相同 `c`，文章页展开仍经过离开保护。输入法组合期间忽略快捷键与 Escape。选区工具条通过 `AskAgentContext` 打开面板，将选区保存为芯片并绑定原页面；不自动发送、不覆盖已有草稿，结果未知时等待原操作核实后再插入。发送时每行选区加 `> `，空一行后接用户输入，所在页面作为上下文；页面与收集卡片合计最多 5 个。

统一助手消息经 `POST /conversations/{id}/messages` 受理，不再使用旧 `POST /conversations/{id}/tasks`、`POST /tasks/{id}/steer`、`POST /tasks/{id}/resume` 与 `task.kind` / `task.outcome`；前端不推断类型，也不显示类型菜单或“已判断为…”提示。`linkedTaskId = null` 的会话消息（如普通答复 `answer`、状态答复 `status_reply`、修改目标澄清 `clarification`）直接与任务按时间交错呈现，不挂载任务进度条或横幅；工具 `open_reference` 支持按精确 `WorkRef`（文章、收集卡片、跨任务材料、带版本号的产物、提案或消息）读取引用内容。SSE `kind_resolved` 已退役，收到时要求重同步；`thinking_delta` 仅按事件顺序追加至该任务的活动记录，不覆盖回答或任务快照。处理记录中的“思考过程”可展开回放，默认保持收起；只展示实际收到的摘要事件，没有摘要则不展示摘要正文。

完整页与面板共用消息、四种内嵌提案卡片与任务横幅。文章修改提供最多 12 行的增删预览、基准版本、有效期和独立全文对比；新建页面复用文章差异卡片，显示“新建《标题》”，不显示基准版本，对比左侧为“（新页面）”；只有正式回执到达后才显示“已创建新页面”和指向回执 `targetId` 的“打开文章”，同时刷新文档与侧栏树。新建提案自身的 `targetId` 为创建操作号，不作为已有文章做草稿检查或加写入锁。服务操作展示连接与操作名、风险标签及全部参数，长值可展开；收集提案展示标题和正文前三行，并可展开完整正文后确认。当前公开提案接口不返回收集标签，服务风险由 `beforeMarkdown` 的风险行读取，完整参数来自 `afterMarkdown` 的 JSON；未知风险明确显示“风险未提供”，不从操作名称推断。

只有用户点击确认按钮才写入；文章确认仍调用编辑器协调保存与本地草稿检查，并沿用外部写入锁。结果未知提供“核实结果”：未结审批重试原 `operationId/digest`，未知外部操作使用持久化的原核实操作号调用只读核实入口。已应用、拒绝、过期和执行中隐藏确认与拒绝按钮，冲突保留全文对比入口。每张提案的状态与持久键独立，不继承另一张提案的未知操作。会话草稿及未知受理操作仍按 origin/owner/conversation 隔离。

排队、受阻、超限停止和已停止横幅位于对应用户消息下方。排队编辑沿用原目标冻结与核实逻辑；受阻可显式继续任务并使用新预算。`payload_too_large` 说明回答大小超限；`agent_budget_exhausted` 只说明执行预算用尽，当前公开契约没有具体耗尽维度，不能根据跨预算累计用量推断。

会话目录使用 PostgreSQL owner 隔离的 `attention` 事项投影，不再提供任务状态筛选或三个聚合计数。提示包含具体 taskId/proposalId：任务为排队/运行/停止，审批仅为当前目标修订下未过期且待用户决定的 pending 提案。executing/unknown 不属于待你确认。当前会话从实时任务快照计算提示，其他会话目录在前台每15秒刷新。搜索范围仍为最近50个会话。首次使用只显示“还没有会话”，不展示无效搜索；搜索无结果提供清除操作，读取失败单独显示重试，不与空库混淆。列表不常驻显示实现上限。

`WorkspaceShell` 与 `WorkspaceAppFrame` 共用一级导航组件，文章离开前仍经过原草稿/保存保护。Agent 设置直达 `/settings?section=agent`，复用既有设置分类、标题与响应式外壳；记忆、服务连接、收集授权以页内标签呈现，已访问标签保持挂载以保留未发送表单。授权页显式选择本人会话，来源会话与返回路径只接受已校验本地值；敏感凭据不进入路由。无模型配置继续显示真实不可用状态。此次修复见[导航与设置一致性报告](superpowers/reports/2026-11-08-agent-workspace-consistency.md)。

文章差异使用 `diff@8.0.4`，上下文 3 行、总文本 200,000 字符、最大编辑距离 5,000 和 80ms 计算边界；超界明确提示查看全文。预览超出 12 行时由用户展开；完整前后文、原生正文与格式告警继续可查，文字差异不能代替原生正文核对。全文对比及参数弹层关闭后恢复触发按钮焦点；卡片挂载不抢占输入框焦点。

空状态三类入口只填入任务草稿，不自动发送；入口绑定目标会话并在消费后清除，已有草稿不会被覆盖。关键活动仅反映实际冻结与阅读记录，以及真实当前动作，不伪造逐工具历史、并行子任务或耗时。此次视觉核对与验证见[审批与会话样式落实报告](superpowers/reports/2026-11-07-agent-design-completion.md)。

## 本地验证与边界

可通过 `/agent` 访问当前界面。模型、Tavily/E2B 的 Key 与模板由当前账号设置管理；部署环境只保留基础设施配置，不提交私有 dotenv。在 `backend/` 目录运行：

```sh
python3 scripts/test_agent.py --client-root /absolute/path/to/DontsKb
```

统一Agent当前文章工具已分离“准备候选”和“请求批准”。新建支持真实Markdown或原生正文，错误诊断回到模型，修正后由当前候选版本/digest请求确认；正式回执仍来自Java。Web复用现有只读编辑器显示原生标题、样式、分栏、表格和代码，解析失败禁用确认；审批中的HTML默认暂停，用户主动运行后才启动隔离预览。

`apps/web/scripts/agent-rich-content-acceptance.mjs`通过真实Java/PG/Redis/S3/SSE检查错误→修正→系统拒绝旧候选→正式批准→回执与刷新恢复，包含桌面/390px浅深截图；仅模型传输合成，不拦截业务API。服务端入口：`python3 scripts/test_agent.py --client-root /absolute/path/to/DontsKb --scenario rich-content --skip-jdbc`，其中skip-jdbc要求先完成专用数据库/适配测试和JAR构建。既有`agent-acceptance.mjs`也已改为统一agent提交。

已接入format_text、块包装/转换、列表、分栏和表格便捷语义操作，服务端编译为既有正式内容操作后冻结。`read_block_source`读取已保存块的真实源码并冻结为任务材料；`prepare_document_artifact`校验和准备Mermaid、draw.io、HTML；`inspect_document_artifact`检查报告和完整源分页。draw.io支持新建与整图替换，保留全部页，不提供cell编辑。

新/替换作品必须引用当前目标READY作品；模型不能自行填写资产ID绕过证明。Mermaid和draw.io使用固定断网运行包实际渲染PNG；业务服务器始终不执行HTML脚本，账号未配置E2B时HTML仅核实结构和外部资源声明，已配置E2B时可通过离线E2B Playwright（`render.cjs`）渲染有界PNG回传模型视觉自检（不受账号公网开关影响）。提案卡展示全部页、按需完整源码和校验限制；审批中的HTML默认暂停，主动运行才创建既有隔离预览。私有源码/PNG沿统一鉴权资产客户端，预览失败禁用确认并允许重试。正式确认把作品绑定、正文CAS、历史资源与回执放在同一事务。

后端实际图形准备需要配置固定镜像身份`BACKEND_AGENT_ARTIFACT_RENDERER_IMAGE`；缺环境返回unavailable，不能伪造已渲染。

`tests/e2e/redesign/agent.spec.ts` 使用合成会话与页面，拦截全部 `/api/**` 请求，未脚本化请求直接中止并使测试失败，无需账号密码、8080 或真实模型。覆盖思考回放、新建页面提案与回执链接、流式脚注、序列缺口重同步、排队编辑、受阻继续和响应式截图。先按[开发指南](development.md#已运行后端与-redesign-工作树)启动 5174 Agent 预览，再运行：

```sh
cd apps/web
corepack pnpm check && corepack pnpm test
E2E_BASE_URL=http://localhost:5174 corepack pnpm exec playwright test tests/e2e/redesign/agent.spec.ts
```

入口自建本次 PostgreSQL/Redis/S3，以显式TEST_DATABASE_URL验证真实迁移、JDBC、JAR、HTTP/SSE和浏览器；模型端是明确合成服务，不能替代真实模型、MCP、物理输入法、手机软键盘或屏幕阅读器验收。当前受控写入见[外部服务操作报告](superpowers/reports/2026-11-07-agent-mcp-writes.md)；[阶段1记录](superpowers/reports/2026-11-07-agent-stage-one.md)为历史切片。


旧 Nest/Pi 执行与迁移已从当前源码退役；历史记录仅通过 Git 查看，不是启动或恢复入口。见 [客户端与后端边界](client-backend-boundary.md)。

普通对话发送后立即显示自己的消息。客户端用操作 ID 将本地回显、HTTP 回执与服务端事件合并；连续发送相同文本仍是两条独立消息。自然语言请求可用 `Prefer: respond-async` 在用户消息入库后取得 HTTP 202，后台生成的结果可通过事件流或刷新会话查看。

## 模型服务设置

在「设置 → 模型服务」添加服务商，可选 OpenAI Responses 或 Google Gemini。每个服务商保存一份基础地址和密钥，其下的模型分别设置标识、显示名、图片能力和输出限额。可以添加多个相同协议的服务商。同一模型名在不同服务商下可独立选择。默认模型用于新会话，归档默认模型时须选择替代模型。更换服务商的端点或协议需要重新填写密钥。

账号默认只用于新会话。已有会话通过输入区显式选择模型，服务端以选择revision确认；普通消息受理时固定本轮回复所用的模型，即使紧接着切换模型，这条消息仍用发送时的选择。已有任务按各次请求派发时确认的选择执行，审批后生成和继续任务也遵循此规则。切换不修改目标revision、原提案、业务回执或本轮用量。页面根据实际在途绑定表达待下次生效，不把浏览器本地选择当作保存成功。

会话输入框显示当前模型的名称。展开菜单后按服务商分组，同一服务商下的同名模型会显示区分信息。

未初始化选择的空会话显示账号默认模型；显式清除的选择不回退默认。选择后立即显示目标模型。保存期间可以继续选模型、发送消息和编写下一条草稿。客户端按用户操作的顺序提交切换和消息，消息携带对应的模型选择修订。网络失败或回执缺失只沿原操作和参数自动核实一次，恢复页面的未决操作同样核实；仍失败时在选择器内标出“切换失败”，通过菜单重试原操作。当前项带勾选标记，普通 pending 不生成独立警告横幅。连续点击不会并发提交模型切换，迟到读取仍不能覆盖更高修订。

配置写入采用操作UUID与配置/目录revision，未知结果保留原操作和参数；不同操作分别保存不含Key的恢复记录。刷新后需重新输入原Key才可核实带Key的未决保存。明确冲突保留输入，明确不可用的初选允许重新选择，未知结果及operation_conflict不会丢掉原操作。新会话可原子提交initialModelSelection，任务提交携带expectedSelectionRevision；过期配置拒绝后保留草稿。保存配置不代表已验证提供方连接。

## 当前执行、上下文与恢复切片

新轮次默认主动执行60分钟、128次模型请求、512次逻辑工具调用和1,048,576输出token预留上限，由服务端冻结策略管理；高级设置只能在部署边界内调整。正式ASK恢复不重复扣同一逻辑调用，实际尝试另计；未知输出用量保守保留预留，切换模型不清零。没有策略快照的历史任务保留原限制。

当前官方Responses返回的整数用量无法证明未发生转换溢出，因此统一按未知处理并保留每次输出预留，不用它显示可信消耗或退还额度。默认每次16384、总计1048576时最多可预留64次，实际还受其他限制约束；任务详情展示未知次数与保留的预留。

近期历史最多12轮/24000字符，工作集最多16对象/8KiB，只保留真实读取、材料、提案状态、回执与未完成解释。工作集和实时个人记忆作为数据注入，不能授权工具；编辑前仍要重读当前修订。同目标恢复使用原冻结版本，不重复注入历史；新目标不能把旧目标正文冒充本次说明。

模型上下文可按冻结能力折叠较早的只读结果，完整原字节先保存PG或私有S3再返回resultRef；最近四次结果、文章基准、审批、正式回执、未知写和图片保持完整。read_execution_result每页最多16KiB，S3以固定块摘要验证范围读取，旧无块摘要行首次完整校验后CAS回填。128KiB是软目标；纯文本已知窗口只做明确标注的近似判断，多模态/未知窗口不虚称精确计数。旧能力目录不增加reader。

流式内容按独立消息保存，单消息仍限64KiB；历史过程消息不再累积到一个64KiB总串。快照的messageHistory首页与GET `/api/v1/agent/tasks/{id}/messages`的游标绑定固定sequence，后续SSE的messageId/message_closed按ID合并，保留跨目标历史；旧partialText投影已退役，只消费按ID保存的当前消息与历史。UI在执行详情中按需读取历史，不重复当前回复或最终答案。

观察使用authenticated fetch，不把凭据放入URL。服务端15秒内发心跳、单次观察最多24秒；客户端30秒无数据会取消半开读取并按快照/sequence重连，不停止后台任务。初次读取失败、断线与重试加载互斥呈现，已提交内容仍可阅读。定向、专用PG及浏览器证据见[第三批报告](superpowers/reports/2026-11-15-agent-tools-third-slices.md)；流式分段、跨JVM恢复、多模型组合、三次真实图文任务及各冻结构建边界见[第四批报告](superpowers/reports/2026-11-15-agent-tools-fourth-slices.md)。

## 标准 Agent Skills 与按需 E2B 代码沙箱

旧的「代码作品 / 个人代码技能（CodeArtifact / CodeSkill）」全链路已彻底退役；系统统一采用标准 **Agent Skills（`SKILL.md` + 附带 `references/*` / `scripts/*`）** 体系，由 `HarnessSkillMiddleware` 与 `load_skill_through_path` 驱动，**普通对话与 E2B 沙箱任务均可直接装配使用**：

输入区预取当前账号的技能目录，技能按钮和 `/` 菜单共享结果。搜索、勾选和移除在本地立即生效。

- **内置只读技能**：由 `BuiltInSkillCatalog` 显式清单加载（`builtin:knowledge-synthesis`、`builtin:data-analysis-chart`、`builtin:technical-writing`），支持按账号开关启用偏好（`agent_skill_preferences`），不可编辑或删除，用户技能不可与其重名。
- **我的技能管理**（「设置 → Agent → 技能」）：支持表单模式 / 原始 `SKILL.md` 模式切换与附带文件筛选管理；支持直接粘贴 GitHub 仓库链接（仓库根地址、`owner/repo` 简写、`/tree/` 与 `/blob/` 路径）经 `POST /api/v1/agent/skills/inspect-url` 扫描预览后再一键/批量安装完整技能目录（通过 `codeload.github.com` 归档抓取，自动发现 `skills/*`、`.claude/skills/*`、`.agents/skills/*` 等目录并保留全部附带文本与脚本，自动忽略二进制/非文本文件；复用 `McpEndpointPolicy` 防 SSRF，禁止私网、重定向与代理）；也支持本地 `.md`（≤ 512 KiB）/ `.zip`（≤ 6 MiB，兼容 GitHub Download ZIP）上传。单账号最多 50 个自定义技能、简介 ≤ 2048 字符、单技能最多 500 个附带文件、单文件 ≤ 512 KiB、总计 ≤ 10 MiB（远程归档抓取上限 32 MiB），更新采用 `baseRevision` 乐观锁。存储结构经 [V2 增量迁移](../backend/backend-app/src/main/resources/db/migration/V2__agent_skill_r2_bundle.sql) 由旧内联 `files_json` 拆分为轻量 `file_manifest`（≤ 256 KiB）与私有 R2/S3 `bundle.zip` 资产（`bundle_asset_id`/`bundle_sha256`/`bundle_size`，≤ 6 MiB；`AssetSkillBundleStore` 附带 32 MiB / 64 条目有界进程内 LRU 缓存），列表、任务冻结与读取 `SKILL.md`/`list()` 不触发对象存储读取。
- **任务挂载与沙箱投影**：任务受理时自动冻结全部已启用技能以及 Composer「+ → 使用技能」显式勾选的 `skillIds`（最多 5 个；若勾选已停用技能则仅本次任务临时启用并优先加载）。使用 E2B 沙箱时采用**按需懒挂载**：沙箱首次打开（`SandboxSkillProjector.projectInitial`）仅挂载内置技能、显式勾选技能（`pinned`）与打开前已通过 `load_skill_through_path` 访问过的技能（单次初始投影上限 1,000 文件、24 MiB 未压缩字节），其余冻结技能仅在 `<available_skills>` 中暴露索引；任务中途通过 `load_skill_through_path` 访问其余冻结技能时，由 `UserSkillRepository` 经 `DemandSandbox.notifySkillAccessed` 在 I/O 门控下触发单技能增量挂载（`SandboxSkillProjector.mountSingle`，不隐式创建未启动沙箱）。远端由固定脚本 `mount_skills.py` 严格投影至只读目录 `/home/user/workspace/skills/<name>/`（目录名严格为技能名 `<name>`，不含 `_dontskb-agent-skills-v1` 后缀）并维护 `skills/.manifest.json`（`<name> -> sha256`）：同会话复用 `idle` 沙箱时摘要一致的技能直接跳过重传，过期旧目录在 `pruneStale=true` 时清理。当账号开启 `allowInternet=true` 时，用户技能由服务端签发 60 秒短时只读预签名 GET（`AssetApi.presignRead`，URL 不入接口与日志），由 E2B 直连 R2/S3 拉取 `bundle.zip` 并核验 SHA-256；`allowInternet=false`（或内置技能、预签名不可用）时平滑回退为服务端内联 ZIP 传输，全程不扩大网络或正式业务写入权限。

代码沙箱能力位于 `backend/` Java 后端，不设置“代码沙箱”开关；Agent 按需调用，首次实际文件/执行操作才启动远端 E2B 环境，普通回答零实例。沙箱控制面与会话传输启用 HTTP/2 `pingInterval` 保活，幂等只读 `GET` 查询具备有限退避重试；恢复打开前先核查不存在未确认命令再申请远端实例。若 `POST /sandboxes` 在请求发出前失败则直接释放 owner 槽位；若请求已发出但未获确认，核实窗口以 45 秒 `creationSettleAt` 为界，发现并击杀（404 核实）原操作实例后立即释放槽位，仅在明确清空原操作槽位后允许一次安全重试，禁止隐式重建未核实实例。Composer 支持通过 `+` 菜单或拖拽上传本地文件（直传私有资产，单文件最多 6 MiB、每任务最多 5 个），写入 `executionInputs.inputAssetIds`；与显式勾选的 `skillIds` 独立并存、互不覆盖。任务快照/SSE 共用 Java 生成类型，推送 `sandbox_state`、`workspace_checkpointed`、`workspace_output`、`sandbox_command` 并按 sequence 续传，下载沿统一 opaque 鉴权，不在 URL 中传 Key。

Agent 不再保留阶段门禁；后端执行能力由实际部署配置及授权决定。执行服务缺项不显示全局 composer 警告，仅在需要执行的任务里说明阻塞。接口与行为以生成的 `packages/api-client/backend-openapi.yaml` 为准；任务详情与工作台按 `not_started`/`creating`/`running`/`idle`/`closing`/`closed`/`failed`/`unknown` 显示事实。浏览器窄屏不代表真机/物理输入法/原生壳验收。

按需执行移除旧 `sandbox.enabled` 协议及快照授权位；旧字段严格拒绝，不转换历史请求。草稿使用 v2 协议键，旧 v1 记录原样保留，不自动迁移或重放。首次实际使用激活更高预算，原用量累计，文章/MCP 正式写入仍须原审批。


## 会话历史与事项定位

会话是可持续交流的容器，任务状态不提升为会话状态。`GET /api/v1/agent/conversations` 与快照内的会话对象以 `attention` 替换 `activeTasks` / `pendingApprovals` / `completedTasks`。每个入口包含 `kind`（`task` 或 `approval`）、`taskId`、`proposalId`（任务入口为 null）、`title`、`status`。服务端同一 owner 隔离查询投影排队/运行/停止任务，以及当前目标修订下未过期、仍待用户决定的 pending 提案；executing/unknown 不属于待用户确认事项。无新迁移。

Web 保留标题搜索、最近活动排序及今天/昨天/过去 7 天/更早分组。点击标题打开会话；点击单项提示直接定位，多项提示通过菜单选择具体任务或提案。`/agent?c=<conversationId>&task=<taskId>&proposal=<proposalId>` 保存定位，URL 不含凭据。客户端等待匹配的会话快照及侧栏/菜单关闭，再在对应任务内滚动并聚焦内容容器，不聚焦或自动触发写入按钮。重复点击可重新定位；流式更新不抢焦点或将目标拉到末尾。“回到最新”清除定位。失效目标提供返回会话的提示；已处理提案仍可定位原记录。

选中会话的提示来自当前任务快照，随认证 SSE 更新；其他会话沿用 15 秒列表刷新。提案确认/拒绝继续使用既有审批和回执流程；历史提示不增加授权，也不绕过 owner、设备会话、digest、过期或修订校验。


## 对话中的执行过程

等待模型时使用带轻量旋转动效的“思考中”，工具执行时显示当前工具的可读动作；正文开始流式输出后使用回答光标，不再叠加“等待模型响应”占位。遵循系统减少动态效果设置。执行过程默认折叠，停止后以实际用时作为入口（优先使用当前预算轮次 `executionUsage.activeMillis`，缺省回退至累计 `task.activeMillis`），不使用“处理记录”栏目名；展开后按需查看调用步骤、思考过程、计划与执行详情。连续相同动作合并展示次数，更早步骤可显式展开，原始工具标识放在单步详情内。不展示零来源计数，不在会话中添加回执实现说明或重复的“已调用”标签。

消息区域沿用工作区 tokens、字体和轻量缩进，不使用独立的大卡片样式。停止入口只保留在 composer；排队撤销、审批、受阻恢复沿原有操作。长正文在展示层按句分段，保留代码、引用与 Markdown 原文复制。现有 activity 事件只有当前动作，不携带逐调用返回结果，不能据此显示单次成功或失败。此处展示不等同于改进模型工具循环质量。

本轮实现、红绿测试与浏览器边界见[对话样式验证](superpowers/reports/2026-11-14-agent-message-polish.md)。

## 原生流式进度与模型摘要偏好

模型设置增加“显示推理摘要”，默认关闭，只对提供方明确支持的模型启用。服务端将 `reasoningSummary` 随不可变模型版本保存，实际发送 Responses `reasoning.summary=auto`；不支持时正常报错，不自动降级重发。API Key 无需回显或重新填写。

原生模型开始与工具调用片段会及时更新任务阶段。`currentAction=preparing:工具名` 表示正在生成该工具的调用参数，前端显示“正在准备：…”；它不增加工具调用次数，也不进入已经预留的执行尝试记录。完整 JSON 通过服务端校验后才允许执行，准备进度不等于成功、批准或正式业务回执。

回答文本与原生推理摘要逐段到达，最终 raw reasoning 元数据不再被转换成看似实时的思考文本。authenticated fetch、快照/sequence续传和错误重同步保持；刷新时当前准备阶段来自权威快照。当前入口不需要预览开关。

## 对话执行时间线

Web 的 Agent 交互按执行中、待审批、已完成和中断恢复组织。执行中说明与工具项按时间交错，单项输入/返回按需展开；当前模型回复用 `currentText` 独立展示，不把早前各轮说明拼入当前正文。完成后收起过程，突出最终回答和已有业务结果入口。计划、审批、排队/引导、composer 的唯一停止入口和跨端恢复沿原有业务流程。展开步骤会暂停跟随滚动，避免读取详情时被自动拉到末尾；可显式回到最新。

backend/ Java 后端新增执行项摘要与详情，Web 复用统一 opaque Bearer 客户端。`activity.payload.executionItem` 推送有 ID/revision 的安全摘要；`GET /api/v1/agent/tasks/{id}/execution-items` 用游标分页读取，`/{itemId}` 按需读取有界脱敏的输入和输出。同工具的独立调用不合并丢失结果；只在框架 callId 相同的再次派发上保留 retryOf。`completed` 仅表示该工具已返回，正式写入仍由审批与业务回执判定。缺少结束记录且原运行失租的调用显示结果待核实。

历史 activity 没有记录输入/结果的部分不补造；非文本返回不内联 SDK 对象或私有签名 URL，作品仍使用已有作品卡。工具输入最多4096 UTF-16单元、文本输出最多16384；说明正文按已有任务预算有界，截断可见。不会执行返回的 HTML 或把日志当成新指令。

实现与本轮实际验证见[Agent 对话交互报告](superpowers/reports/2026-11-14-agent-conversation-interaction.md)。

## 图像反馈和审批状态

作品准备及 `inspect_document_artifact(view=preview,page=1)` 将当前账号的真实渲染 PNG 作为 AgentScope 图片块交给模型。服务器先核实附件归属、类型、字节数与租约；每批最多4页、合计8MiB，不向模型提供私有附件 URL。源码和摘要视图不重复读取图片。渲染成功与模型的视觉判断分别保留，模型仍须判断文字、背景、布局与连线是否合理。图片块可能随框架执行状态持久化，产品权威文件仍在私有对象存储；工具日志不内联 Base64。

正文已经展示原生 Mermaid 时，审批不重复显示作品缩略图、像素尺寸或成功校验说明；源码和实际错误仍可展开。隐藏重复缩略图仍保留附件加载检查，资源不可读时禁用确认并提供重试。文章放大查看器使用工作区 surface token，浅色为浅色画布，深色随主题切换。

`apply_document_candidate` 的执行项按相同 owner、task、goalRevision 与 callId 关联权威提案。未决为 `waiting_confirmation`；已应用且有正式回执才为 `completed`；拒绝、过期、取消、冲突分别保留实际提案状态；真实未知结果仍为 `unknown`。SSE、摘要、详情与刷新使用同一投影，审批卡变化会刷新已展开的执行记录。普通工具失租仍沿原有未知结果语义。

## 向用户确认（Human-in-the-Loop）

当关键信息缺失或存在多种合理方向且会明显改变结果时，Agent 可调用允许直达的 `ask_user` 工具（1~4 个结构化问题，支持单选/多选推荐项与补充文本；底层基于 AgentScope 2.0.5 原生 `ToolBase` 与 `ToolSuspendException("waiting_user_input")` 外部执行挂起）。工具先在 `agent_proposals` 中写入不可变 `kind=user_input`、`expires_at = 24h` 的提案再触发 `RequireExternalExecutionEvent`，随后引擎以 `ApprovalRequiredException` 干净暂停并进入 `WAITING_CONFIRMATION`（若持有 E2B 沙箱，保持最多 5 分钟 `idle` 热驻留）；执行项 `ask_user` 同理关联该提案，在未回复时投影为 `waiting_confirmation`（「等待用户回复」）。参数校验失败或超过任务提问上限时仅向模型返回 `ToolResultBlock.error` 而不挂起任务。

用户在对话内直接提交答案或选择「跳过，由助手决定」时，前端携带幂等 `operationId` 与提案 `digest` 调用 `POST /api/v1/agent/proposals/{id}/respond`（`user_input` 不可通过 `/confirm` 提交，但可通过 `/reject` 取消任务）。后端在同一会话锁和事务中校验必填、单选唯一性与自定义输入许可后保存 `response jsonb` 与 `user_input` 内部回执，重新排队唤醒任务，由 `ApprovalResumption` 将包含选中标签与补充文本的结构化 `ToolResultBlock` 回注到原挂起调用点并继续同一 ReAct 执行循环；此类问答提案不写入工作集产物列表，也不计入文档/收集写入完成证据。

真实推理模型曾将8192个输出 token 全部耗于推理而返回 `response.incomplete/max_output_tokens`。当前 Responses 策略改为16384输出 token、low 推理努力、总请求180秒（读写空闲90秒）；不完整终止仍拒绝执行残缺参数，不自动降级模型或 API，不自动重放工具。具体实测和人工介入见[反馈修复报告](superpowers/reports/2026-11-14-agent-visual-feedback-fixes.md)。

会话首次读取期间展示加载状态；读取失败时保留已有消息，并在会话范围提供重新同步。切换账号或会话后，旧范围的快照与迟到操作提示不会覆盖当前视图。任务通过结构化 `deliveries[]` 表达逐项交付状态：前端先呈现已交付回答与可打开的结果/产物（结合 `deliveries[]` 区分正式交付与 `草稿`），随后在存在未完成项或阻塞时展示紧凑缺口横幅（列出未满足交付项、`reason`、`nextAction` 及继续任务入口）。若任务携带 `sourceRef`，对话与产物画布展示可点击的“正在修改/基于《标题》vN”引用徽标，并支持“修改这版”与“质量返工重写”（经 `targetRef` + `rework` 提交至 `/messages`）。

文章提案在对话中先显示摘要，通过“查看并确认”进入同一审阅区域；情境侧栏在原面板内切换，完整页使用右侧审阅面板。新建查看正文，修改可在正文与差异间切换；确认结果未知时保留原操作号，附件无法读取时阻止确认。附件可达探测读取首个数据块，不代表已核验完整文件，正式写入仍由服务端校验。

## 审批恢复与作品收口（2026-11-15）

当前模型工具 `apply_document_candidate(candidateRef)` 表达执行所引用的精确候选。AgentScope Java 2.0.5 在执行前通过原生 ASK 暂停；产品建立不可变提案，用户在界面确认后由正式业务事务完成保存。Harness 恢复原调用，TOOL 结果按同一 callId 返回权威 `status` 与完整 `receipt`；只有 `applied` 表示业务写入已经持久化。暂停期间没有“已保存”返回，发起调用本身也不构成批准。框架不重复执行业务写入，模型负责解释原调用的实际结果。

工具只保留这一执行语义，不再注册请求审批的旧名称或另加审批事实 SYSTEM 分支；动态业务回执仍是工具数据。产品权限、owner/设备校验、digest、baseRevision、正式事务及操作回执继续独立于框架状态。

作品按同一 owner、任务和目标修订收口。只有当前目标已有正式绑定作品且没有其他待处理作品时，历史上显式放弃的中间稿才不再单独阻塞。仅放弃不能完成目标；待核实、准备中、需修正、尚未绑定的就绪作品仍保留对应阻塞。对未绑定图稿最多给模型一次检查用途、绑定或显式放弃的反馈，不自动删除、批准或重派操作。这是技术状态检查，不等于证明自然语言目标中的每个独立作品诉求均已满足。

## 工具服务设置

「设置 → 连接与授权」管理本人 Tavily/E2B 的启用状态、API Key 及 E2B 模板。Key不回显，只在输入表单/请求内存短暂持有；留空保留，清除需明确操作。未知保存沿原operation重试，修订冲突读取最新版后再单独确认。可用提示仅代表本地配置完整，不代表真实供应商连通性。任务绑定启动时的版本，停用后阻止新调用但允许清理旧沙箱。模型只使用个人页面配置，未配置时没有环境模型回退。

E2B 分组另提供「允许沙箱访问公网」（`allowInternet`）开关，默认关闭（离线隔离），Tavily 禁止开启。开启后在行内显示风险提示，服务端仅放开沙箱出网（如安装依赖或拉取公开数据），仍强制禁止公网入站（`allowPublicTraffic: false`）、启用 `secure: true`、不传递业务凭据，且 `E2bArtifactRenderer` 的图表与 HTML 视觉渲染始终强制离线。`GET /api/v1/agent/sandbox/capabilities` 返回 `internetEnabled` 反映当前生效状态；清除 E2B Key 时联动重置该开关。

「出站代理」（`outbound_proxy`）统一按账号控制非模型外部出站请求是否经由自托管 Cloudflare Worker（[ops/cf-proxy](../ops/cf-proxy/src/index.ts)）中继转发：开启且配置有效 HTTPS 地址与访问密钥后，技能导入（`/fetch`）与收集网页快照/封面图（`https://` via `/fetch`）、以及 E2B 运行面/控制面、Tavily 搜索/研究与非回环 `https://` MCP 远端调用（via `/proxy`，使用独立 `X-Proxy-Authorization` 代理头避免与上游 `Authorization` 冲突，并钉住代理域名 DNS 且不跟随代理跳转）均通过该出站代理转发；关闭则退回服务端直连。Gemini 服务商可以单独启用此代理。启用后，模型推理通过 Worker 的 `/proxy` 转发，代理故障时请求失败。Responses 模型与 R2/S3 读写走直连。


## Agent 结果与会话入口

文章保存成功后，以文章图标、实际标题和保存状态组成紧凑入口，点击标题打开回执对应的文章。“文章操作”菜单中的“查看本次变更”仍打开原审阅界面；关闭审阅后焦点返回菜单触发按钮。待确认、冲突与结果未知沿用各自的原有动作。

会话按本地日期分组：今天默认展开，其余默认折叠。进入会话时展开它所在的分组，手动折叠状态按 API origin 与用户隔离保存在本地；列表更新保持用户选择。搜索临时展开匹配分组，清空搜索后恢复此前状态。

回答由 Java Agent 的角色提示词约定：先说明用户目标的实际结果，内部引用、参数和回执字段留在执行详情；用户要求排查时提供相关证据。前端直接呈现模型回答。回收站从账户菜单进入，既有 `section=trash` 地址继续可用，设置分类列表不再重复提供入口。

## 产物画布与沙箱文章桥

完整页 `/agent` 在桌面视口（`≥1024px`）采用左对话 + 右侧 `WorkspacePane` 双栏画布，支持指针拖拽与键盘调宽并按本地偏好持久化；无输入文件、产物或待审提案时保持安静居中单栏，任务产出文件、附带本地文件或点击提案审阅时自动展开，用户手动收起后同一任务内不再强行弹回，顶栏按语义分组展示 `产物 · N` / `审阅 · N` / `文件 · N` 入口按钮。窄屏（`<1024px`）切换为右侧 `Sheet`（视口缩至移动端时自动保护对话区不被模态遮挡）。文章页与收集箱的 ⌘J 340px 情境面板保持不变。

`WorkspacePane` 顶栏展示沙箱状态与离线/可联网徽标、多任务切换及三个视图：
- **产物**：顶部横滑切换工作区产物与待审文章提案，结合 `deliveries[]` 优先排列正式交付产物并标注版本号（`vN`）与 `草稿` 徽标（调试脚本折叠至「文件」）。支持 HTML 隔离预览/源码切换（复用 `HtmlPreview`：`sandbox="allow-scripts"`、`referrerPolicy="no-referrer"`，默认加载文件中引用的受支持 HTTPS 静态资源，可在预览内关闭）、PNG/JPEG/WebP/GIF 与通过 `<img>` 惰性渲染的 SVG 预览（不内联 DOM、支持缩放与浅/深/跟随主题底色及 SVG 源码）、Markdown 阅读/源码、CSV/TSV 有界表格（512 KiB / 200 行 / 50 列上限）与代码高亮（256 KiB 有界截断），超限或二进制文件提供下载原文件入口。底部操作条提供下载、复制、「修改这版 / 质量返工重写」（绑定版本化 `targetRef` + `rework` 回填至输入框）与「写入文章」（选择产物版本和文章目标，显式发送后生成待审草稿）。完整页的文章提案通过外部宿主内联审阅，保留原草稿保护、协调保存、外部写入锁与 `Escape` 焦点回归。
- **文件**：折叠展示本地上传文件、关联文章、收集卡片以及 `/outputs`、`/inputs`、工作区脚本与只读文件树（窄屏转为文件选择下拉）。
- **终端**：独立查看终端命令日志，呈现命令摘要、耗时与退出码语义徽标。

从产物创建文章草稿时，输入区显示文件及版本。向既有文章插入内容时，还需选择目标文章及其已保存修订。提交消息会冻结来源，模型可直接读取图片或文本摘录。新任务启动沙箱时，可以在输入目录读取原文件。草稿通过现有文章审批提交，确认后才写入。

Composer 支持 `+` 菜单与拖拽上传本地文件（单文件上限 6 MiB、每任务最多 5 个），直传私有资产并在草稿中保留待发送文件芯片，提交时写入 `executionInputs.inputAssetIds`；同时支持通过 `+` 菜单「使用技能」选择最多 5 个标准 Agent Skills 挂载至 `skillIds`（均受 `frozenInput`、引导与固定工作流保护）。服务端将本地文件按清洗后的可读文件名投影至只读 `inputs/files/`（保留安全扩展名、重名消歧，拦截路径穿越及 `.env`/`.ssh` 等敏感名），关联文章同步提取内嵌 `assetImage` 至 `_assets/`；任务中途新读取的文章或收集卡片支持增量同步，模型也可显式调用 `sync_materials_to_sandbox` 刷新 `inputs/manifest.json`。

命令检查点与任务收尾自动扫描 `outputs/` 及工作区脚本（单文件上限 6 MiB、每任务最多 32 个），按 `sha256` 去重写入私有 S3 资产并推送 SSE `workspace_output` 与 `sandbox_command` 事件；模型也可调用 `publish_workspace_output(sandboxPath)` 将指定文件立即发布到右侧工作台。前端按需读取 `GET /api/v1/agent/tasks/{id}/workspace` 聚合输入、产物、文件树与命令日志。

沙箱与文章支持双向桥接：`prepare_document_artifact` 新增 `ArtifactKind.IMAGE`（仅接受 `sandboxPath`，经 `ImageIO` 校验像素与格式后入库私有资产并生成原生 `assetImage` 块），`mermaid`/`drawio`/`html` 同样支持经 `sandboxPath` 直接读取沙箱文件；当账号已配置 E2B 时，`kind=html` 会调用离线 Playwright（`render.cjs`）渲染有界 PNG 回传模型视觉自检。新建与编辑文章分别支持 `prepare_document_create(format=markdown, markdownSandboxPath=...)`（解析 `![alt](dontskb-artifact:<ref>)` 拼接原生块）与 `prepare_document_edit` 的 `insert_markdown_from_sandbox` 操作；所有正式文章写入仍必须经过不可变提案与用户确认，不绕过审批或 CAS。

任务正常结束或等待审批暂停时，后端将活动 E2B 实例转入 `idle` 热保活（最长 5 分钟，不超过原实例期限，仍受单账号唯一槽位约束）。同会话内且 `templateId`、`credentialVersion`、`allowInternet` 一致的后续任务直接复用远端实例免重建；切换会话、变更配置或超时则主动驱逐并由回收器清理。沙箱 `UserSkillRepository` 直接注入完整 `SKILL.md` 正文与目录提示，`TaskExecutionMiddleware` 在派发 `load_skill_through_path` 前预激活沙箱挂载；`execute` 默认 60s（上限 180s），超时按可恢复退出码 `124` 记录而非锁定未知命令；检查点经 `snapshot_if_changed.py` 按指纹条件打包并跨已终态命令复用物理归档。

前端工作台 E2E 位于 `apps/web/tests/e2e/redesign/agent-workspace.spec.ts`（全 Mock API，覆盖 1440px 分栏、富预览器、提案内联审阅、本地上传、暗色模式与 375px 抽屉）；需要 PostgreSQL/MinIO 容器的集成测试及需 `TEST_REAL_E2B=true` 的真实 E2B 远端验收需单独启动对应环境执行，详见[E2B 代码执行与可复用作品](../backend/docs/features/agent-sandbox.md)。
