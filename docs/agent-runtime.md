# 通用个人 Agent：任务、业务审批与个人设置

[文档导航](README.md) · [方案 A](superpowers/specs/2026-11-07-agent-redesign-design.md)

当前实现位于同级 `DontsKb-server/agent`，采用 AgentScope Java **2.0.4**、Java 25、Spring MVC。已有文字问答、本人知识研究及文章审批的任务链路；真实模型兼容性仍需单独验收，生产 `backendCapabilities.agent=false` 保持关闭。旧 Pi Provider 通过独立且永久关闭的 legacy 开关隔离，不随新 Agent 开关恢复；不双写、不自动回退。阶段3接入文章和收集业务结果；阶段4接入只读 MCP、逐项审批的受控服务写入、确认记忆及共享客户端，其他边界见下文。

统一 Agent 的前端已按独立后端 `agent-unified` 契约适配，见[前端适配任务](redesign/tasks/09-04-unified-agent-frontend.md)。下文按类型装配工具、研究计划与完成自检的说明对应后端 `main` 及历史任务；新客户端的请求、事件与提案行为见“数据、安全与协议”。此适配不代表本地 8080 或生产后端已经切换。

## 简单问答与知识研究

默认文字问答不强制计划或额外自检请求，工具目录为空。任务解析为「知识研究」时装载原生 Plan Mode、可信 Skills 和知识只读工具。`plan_enter` / `plan_write` 的工作区适配器只接受当前执行的 `plans/PLAN.md`，计划进入 PostgreSQL，不开放宿主文件。研究始终只读，移除将计划转换为代码执行授权的 `plan_exit`。可信技能使用框架 `HarnessSkillMiddleware` 与固定打包的研究方法；禁用本地技能扫描、动态技能、自学习、shell、任意文件、任意 URL 访问和子 Agent；研究可使用后文显式授权的只读 MCP。

`search_knowledge` 调用知识模块公开搜索 API，owner 由服务端执行上下文提供。`read_document` 首次读取时调用公开一致快照及 Markdown 投影，将文章标题、revision、SHA256 和不可变正文保存为任务材料；后续读取固定到同一版本。用户可选择最多5篇显式上下文，在受理时冻结；单任务最多20份材料。网页或文章正文都是不可信数据，不能扩大权限。

材料每条最多64KiB、每任务总计1MiB，条数收紧为20；超过16KiB的材料在任务关联落库后经公开AssetUploadApi进入私有S3。工具按12,000 UTF-16字符分页，避开代理对；读取位置持久化为连续前缀，不能跳过未读页后冒充完整阅读。快照区分冻结字符数和实际读取字符数。材料查看接口不改变模型阅读记录。先完成全部显式材料的归属和大小检查，再受理任务；此时没有S3副作用。后台按持久材料ID准备稳定对象键，未知上传与元数据确认按原操作核实，失去租约也不改用新键创建副本。当前回答仍限64KiB，超限受阻，不静默截断。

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

收集整理任务只能读取本人已保存卡片并新建未发布纯文字条目，不覆盖或归档已有卡片，不添加附件或纯URL。`capture.api.CaptureAgentApi`复用收集模块的幂等创建、归属检查和不可变创建回执；Agent不能访问收集模块内部仓储。普通收集创建接口不能自报`source=agent`，此来源仅由上述正式业务API生成。材料以独立`captureId`冻结revision、原文/备注与SHA，不能冒充文章材料。

没有授权时，原生ASK暂停为不可变`capture_note`提案，卡片预览标题与正文前三行，可展开全文，确认与卡片/回执在同一业务事务提交。有授权时，同一原生调用仍经过服务端授权检查与事务回执；工具执行不直接完成用户目标。授权绑定owner、会话、发起设备会话、`create_capture_note/new-inbox-text`范围，最长一小时，可撤销；只用于授权之后受理的任务。其他登录会话不会继承，文章修改不能借用此授权。

文章和收集卡片均可打开共享情境侧栏。附加当前内容需要显式操作，使用已保存身份；创建/修改回执后重新查询业务数据。文章提案的「调整要求」只向当前会话草稿追加“请调整：”并聚焦，不发送或确认。用户选择“引导当前任务”并显式发送后，才推进目标 revision、撤销尚未应用的旧提案并保留审计、用量和已提交结果；新的候选重新确认，不能改写旧提案或自动套用新 baseRevision。

## 服务连接与个人记忆

设置支持创建连接、探测目录、查看风险分类、逐项授权、撤销工具授权及撤销连接。目标只来自部署侧配置的精确profile，默认HTTPS；只有显式本地测试profile可用回环HTTP，不启用STDIO或宿主程序执行。密钥使用独立、带版本的AES-256-GCM主密钥加密，AAD绑定owner与连接，仅返回是否配置。浏览器不持久保存连接凭据。

研究仅可执行部署侧`read-tools`明确列举的只读MCP工具。服务操作另需`write-tools`部署契约、设备提案权限和每次独立审批；未满足者在目录中可见但禁止启用，不以`readOnlyHint`降级。收集低风险授权是独立的本地业务能力。连接授权绑定设备、工具和一小时有效期，任务受理时冻结允许范围和目录摘要；执行前、初始化后及HTTP实际派发前重新校验；只读证据写回亦复核权限，外部写入的既成回执按事实保存。目录向模型提供真实description和inputSchema。初始化探测成功不代表全部工具已实测。

MCP使用2.0.4正式`McpAsyncClientWrapper/McpTool`及其0.17.2 SDK；传输沿用Apache5安全连接策略，为实际socket固定已校验IP，保留Host/SNI/证书验证，拒绝私网、跨源、代理及重定向。原始响应每次最多512KiB、最终文字/目录64KiB、参数16KiB、网络绝对期限20秒；阻塞网络与鉴权/JDBC在有界虚拟线程/专用scheduler隔离。SDK和框架原始日志关闭，只记录产品安全状态。MCP证据进入冻结材料与S3，同一callId绑定规范输入，恢复重用原材料；不能混用旧SHA与新响应。

个人记忆默认关闭，只保存用户主动确认的稳定事实和偏好。支持查看来源会话/时间、纠正、撤销和清空；CAS与操作UUID处理冲突和未知响应。服务端拒绝常见凭据与签名URL，撤销同时清除正文及旧操作回执中的正文。2.0.4已废弃旧`LongTermMemory`接口；实现使用原生Harness `MemoryGetTool`和只读虚拟`WorkspaceManager`，不打开宿主文件或SQLite。每次provider请求实时读取PG确认内容，临时注入而不写入框架checkpoint；纠正/撤销不会由旧框架记忆副本重新注入。已经生成的回答及用户自己写过的历史消息仍属于会话历史，删除记忆不会删除这些业务记录。

共享Web客户端提供桌面及移动视口的发送、排队、引导、停止、材料、审批及设置。原生桥复用同一认证fetch、流式Response和AbortSignal，生产开关仍关闭；本地Vite可用`VITE_AGENT_PREVIEW=true`验证。Android debug构建与不同浏览器登录会话的共享快照不等于真机、物理输入法、原生软键盘或屏幕阅读器验收。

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
| GET `/conversations/{id}/snapshot` | 一致快照、任务、计划、材料元数据、结果和sequence |
| POST `/conversations/{id}/tasks` | 可选 `kind=agent`、显式文章/卡片、幂等受理；Web 省略 `kind`，服务端缺省 `agent` |
| PATCH `/tasks/{id}` | 编辑排队目标；operationId、baseRevision、instruction |
| POST `/tasks/{id}/steer` | 显式引导；同操作ID不能换输入 |
| POST `/tasks/{id}/cancel` | 请求停止或撤销排队 |
| POST `/tasks/{id}/resume` | 明确继续并授权新预算；不复活已取消任务 |
| GET `/context-documents?q=…` | 本人活动文章候选 |
| GET `/tasks/{id}/materials/{materialId}?offset=…` | 归属隔离的冻结材料分页 |
| GET `/proposals/{id}` | 归属隔离的不可变完整候选与回执 |
| POST `/proposals/{id}/confirm` | digest与operationId确认；不接收客户端重构操作 |
| POST `/proposals/{id}/reconcile` | digest与幂等操作UUID；仅核实原外部操作回执 |
| POST `/proposals/{id}/reject` | 拒绝不可变提案 |
| GET `/operations/{operationId}` | 按原确认操作核实权威结果 |
| GET `/conversations/{id}/events?after=…` | authenticated fetch SSE，凭据只在头部 |

SSE先读快照再按sequence续传；重复去重、缺口重同步。7天增量保留边界或未来游标返回409，最终结果不依赖增量。连接25秒且重新鉴权，最多64观察者。

Web `features/personal-agent` 只消费 Java 生成协议。完整页 `/agent?c=<会话 id>` 的当前会话由 URL 决定；仅在没有 `c` 时，将旧的 origin/owner 会话选择缓存用于初始跳转。`WorkspaceShell.sidebarContext` 承载按今天、昨天、过去 7 天、更早分组的历史列表，保留标题搜索、最近活动排序；不按任务状态筛选会话。普通会话只显示标题，活跃任务和待你确认事项以可操作提示显示。主区顶栏高 46px，对话区最大宽 680px；用量弹层合计当前会话任务的模型请求数、工具调用数与执行毫秒数。

除设置页外，外壳支持 ⌘J 开关 340px Agent 面板；窄屏沿用外壳 Sheet。原生壳报告的底部安全区与键盘重叠高度用于对话容器底部避让，不把浏览器模拟当成真机验收。面板与完整页使用同一 `AgentConversation`，展开携带相同 `c`，文章页展开仍经过离开保护。输入法组合期间忽略快捷键与 Escape。选区工具条通过 `AskAgentContext` 打开面板，将选区保存为芯片并绑定原页面；不自动发送、不覆盖已有草稿，结果未知时等待原操作核实后再插入。发送时每行选区加 `> `，空一行后接用户输入，所在页面作为上下文；页面与收集卡片合计最多 5 个。

任务创建省略 `kind`，统一助手自行决定工具步骤；前端不推断类型，也不显示类型菜单或“已判断为…”提示。历史任务仍可读取回答、研究、修改文章、收集或调用服务类型。SSE `kind_resolved` 已退役，收到时要求重同步；`thinking_delta` 仅按事件顺序追加至该任务的活动记录，不覆盖回答或任务快照。处理记录中的“思考过程”可展开回放，默认保持收起；只展示实际收到的摘要事件，没有摘要则不展示摘要正文。生产开关保持关闭。

完整页与面板共用消息、四种内嵌提案卡片与任务横幅。文章修改提供最多 12 行的增删预览、基准版本、有效期和独立全文对比；新建页面复用文章差异卡片，显示“新建《标题》”，不显示基准版本，对比左侧为“（新页面）”；只有正式回执到达后才显示“已创建新页面”和指向回执 `targetId` 的“打开文章”，同时刷新文档与侧栏树。新建提案自身的 `targetId` 为创建操作号，不作为已有文章做草稿检查或加写入锁。服务操作展示连接与操作名、风险标签及全部参数，长值可展开；收集提案展示标题和正文前三行，并可展开完整正文后确认。当前公开提案接口不返回收集标签，服务风险由 `beforeMarkdown` 的风险行读取，完整参数来自 `afterMarkdown` 的 JSON；未知风险明确显示“风险未提供”，不从操作名称推断。

只有用户点击确认按钮才写入；文章确认仍调用编辑器协调保存与本地草稿检查，并沿用外部写入锁。结果未知提供“核实结果”：未结审批重试原 `operationId/digest`，未知外部操作使用持久化的原核实操作号调用只读核实入口。已应用、拒绝、过期和执行中隐藏确认与拒绝按钮，冲突保留全文对比入口。每张提案的状态与持久键独立，不继承另一张提案的未知操作。会话草稿及未知受理操作仍按 origin/owner/conversation 隔离。

排队、受阻、超限停止和已停止横幅位于对应用户消息下方。排队编辑沿用原目标冻结与核实逻辑；受阻可显式继续任务并使用新预算。`payload_too_large` 说明回答大小超限；`agent_budget_exhausted` 只说明执行预算用尽，当前公开契约没有具体耗尽维度，不能根据跨预算累计用量推断。

会话目录使用 PostgreSQL owner 隔离的 `attention` 事项投影，不再提供任务状态筛选或三个聚合计数。提示包含具体 taskId/proposalId：任务为排队/运行/停止，审批仅为当前目标修订下未过期且待用户决定的 pending 提案。executing/unknown 不属于待你确认。当前会话从实时任务快照计算提示，其他会话目录在前台每15秒刷新。搜索范围仍为最近50个会话。首次使用只显示“还没有会话”，不展示无效搜索；搜索无结果提供清除操作，读取失败单独显示重试，不与空库混淆。列表不常驻显示实现上限。

`WorkspaceShell` 与 `WorkspaceAppFrame` 共用一级导航组件，文章离开前仍经过原草稿/保存保护。Agent 设置直达 `/settings?section=agent`，复用既有设置分类、标题与响应式外壳；记忆、服务连接、收集授权以页内标签呈现，已访问标签保持挂载以保留未发送表单。授权页显式选择本人会话，来源会话与返回路径只接受已校验本地值；敏感凭据不进入路由。无模型配置继续显示真实不可用状态。此次修复见[导航与设置一致性报告](superpowers/reports/2026-11-08-agent-workspace-consistency.md)。

文章差异使用 `diff@8.0.4`，上下文 3 行、总文本 200,000 字符、最大编辑距离 5,000 和 80ms 计算边界；超界明确提示查看全文。预览超出 12 行时由用户展开；完整前后文、原生正文与格式告警继续可查，文字差异不能代替原生正文核对。全文对比及参数弹层关闭后恢复触发按钮焦点；卡片挂载不抢占输入框焦点。

空状态三类入口只填入任务草稿，不自动发送；入口绑定目标会话并在消费后清除，已有草稿不会被覆盖。关键活动仅反映实际冻结与阅读记录，以及真实当前动作，不伪造逐工具历史、并行子任务或耗时。此次视觉核对与验证见[审批与会话样式落实报告](superpowers/reports/2026-11-07-agent-design-completion.md)。

## 本地验证与边界

Vite DEV环境显式 `VITE_AGENT_PREVIEW=true` 可访问 `/agent`，不打开生产开关。后端模型配置仍只读进程的 `BACKEND_AGENT_*`，不读写 `.env`。在同级后端运行：

```sh
python3 scripts/test_agent.py --client-root /absolute/path/to/DontsKb
```

统一Agent当前文章工具已分离“准备候选”和“请求批准”。新建支持真实Markdown或原生正文，错误诊断回到模型，修正后由当前候选版本/digest请求确认；正式回执仍来自Java。Web复用现有只读编辑器显示原生标题、样式、分栏、表格和代码，解析失败禁用确认；审批中的HTML默认暂停，用户主动运行后才启动隔离预览。

`apps/web/scripts/agent-rich-content-acceptance.mjs`通过真实Java/PG/Redis/S3/SSE检查错误→修正→系统拒绝旧候选→正式批准→回执与刷新恢复，包含桌面/390px浅深截图；仅模型传输合成，不拦截业务API。服务端入口：`python3 scripts/test_agent.py --client-root /absolute/path/to/DontsKb --scenario rich-content --skip-jdbc`，其中skip-jdbc要求先完成专用数据库/适配测试和JAR构建。既有`agent-acceptance.mjs`也已改为统一agent提交。

已接入format_text、块包装/转换、列表、分栏和表格便捷语义操作，服务端编译为既有正式内容操作后冻结。`read_block_source`读取已保存块的真实源码并冻结为任务材料；`prepare_document_artifact`校验和准备Mermaid、draw.io、HTML；`inspect_document_artifact`检查报告和完整源分页。draw.io支持新建与整图替换，保留全部页，不提供cell编辑。

新/替换作品必须引用当前目标READY作品；模型不能自行填写资产ID绕过证明。Mermaid和draw.io使用固定断网运行包实际渲染PNG；HTML只核实结构和外部资源声明，不在服务器执行脚本。提案卡展示全部页、按需完整源码和校验限制；HTML默认暂停，主动运行才创建既有隔离预览。私有源码/PNG沿统一鉴权资产客户端，预览失败禁用确认并允许重试。正式确认把作品绑定、正文CAS、历史资源与回执放在同一事务。

后端实际图形准备需要配置固定镜像身份`BACKEND_AGENT_ARTIFACT_RENDERER_IMAGE`；缺环境返回unavailable，不能伪造已渲染。Web生产开关仍关闭。

`tests/e2e/redesign/agent.spec.ts` 使用合成会话与页面，拦截全部 `/api/**` 请求，未脚本化请求直接中止并使测试失败，无需账号密码、8080 或真实模型。覆盖思考回放、新建页面提案与回执链接、流式脚注、序列缺口重同步、排队编辑、受阻继续和响应式截图。先按[开发指南](development.md#已运行后端与-redesign-工作树)启动 5174 Agent 预览，再运行：

```sh
cd apps/web
corepack pnpm check && corepack pnpm test
E2E_BASE_URL=http://localhost:5174 corepack pnpm exec playwright test tests/e2e/redesign/agent.spec.ts
```

入口自建本次 PostgreSQL/Redis/S3，以显式TEST_DATABASE_URL验证真实迁移、JDBC、JAR、HTTP/SSE和浏览器；模型端是明确合成服务，不能替代真实模型、MCP、物理输入法、手机软键盘或屏幕阅读器验收。当前受控写入见[外部服务操作报告](superpowers/reports/2026-11-07-agent-mcp-writes.md)；[阶段1记录](superpowers/reports/2026-11-07-agent-stage-one.md)为历史切片。


旧 Nest/Pi 执行与迁移已从当前源码退役；历史记录仅通过 Git 查看，不是启动或恢复入口。见 [客户端与后端边界](client-backend-boundary.md)。

## 模型服务设置

统一「设置 → 模型服务」（`/settings?section=models`）提供本人API基础地址、模型名和API Key配置；Agent模型标签和未就绪提示可直达。只使用Responses，删除Chat Completions选项与运行分支。个人Key不回显、不存浏览器，服务端独立主密钥AES-GCM保存；空框只保持已有个人Key，不能复用部署Key。保存后新任务使用新版本，已受理及审批恢复中的Responses任务保持旧版本；个人停用不自动回退部署默认。

保存采用操作UUID和baseRevision，未知结果沿同操作重试，多端冲突保留本地输入。显式重载只有成功时才替换表单；断网重载不会用旧查询缓存清空输入或Key。服务端密钥存储未就绪时明确提示并禁用保存，生产Agent开关不因此开放。真实模型质量、真机和物理输入法仍需独立验收。

## 显式 E2B 代码任务

代码能力已经接入同级 Java 后端，不恢复 Node/Pi。任务不再设置“代码沙箱”开关。Agent按需调用，首次实际文件/执行操作才启动远端环境；普通回答零实例。材料菜单可选择已有代码作品，任务只携带executionInputs中的inputAssetIds与固定reuse版本。Java 冻结输入与明确的作品版本，实际 E2B 负责远端 Python/Node 执行，S3 保存源码、环境、资源和结果；上传后还须正式发布回执。作品卡可查看完整版本、纯文本源码/HTML/SVG、有界 PNG，选择固定历史版本、继续修改或再次使用。未知网络结果保留原 operation 与固定材料；明确拒绝允许修改草稿，不把缺沙箱配置误报成缺模型。

个人代码技能从作品卡显式发布，在统一 Agent 设置内撤销，不自动学习，材料不扩大网络或正式业务写入权限。同名发布先用 `GET /api/v1/agent/code-skills?name=` 精确核对本人 active/revoked 修订；显示“更新”或“重新启用”后才可确认。409 保留输入并要求手动重新核对，未知结果沿冻结的 operationId/baseRevision 重试，不自动采用新修订。任务快照/SSE 共用 Java 生成类型，新增 sandbox_state/code_artifact_ready/code_artifact_failed/workspace_checkpointed 仍按 sequence 续传，下载沿统一 opaque 鉴权，不在 URL 中传 Key。

生产的 backendCapabilities.agent 与 legacyAgentEnabled 仍为 false；本地预览仅沿既有 VITE_AGENT_PREVIEW=true 入口，且后端执行能力由部署配置控制。执行服务缺项不显示全局composer警告，仅在需要执行的任务里说明阻塞。接口与行为以生成的 backend-openapi.yaml 为准；通用代码的模板、独立状态主密钥、实际 S3 目录和真实验收报告在同级 DontsKb-server 的 docs/features/agent-sandbox.md 与 docs/verification/2026-11-14-agent-sandbox.md。本次评审修复与重跑另见同级 DontsKb-server 的 docs/verification/2026-11-14-agent-sandbox-review.md。超长“再次使用”不会在用户删字后自动重放；任务详情按 not_started/creating/running/closing/closed/failed/unknown 显示事实。浏览器窄屏不代表真机/物理输入法/原生壳验收。

按需执行移除旧sandbox.enabled协议及快照授权位；旧字段严格拒绝，不转换历史请求。草稿使用v2协议键，旧v1记录原样保留，不自动迁移或重放。首次实际使用激活更高预算，原用量累计，文章/MCP正式写入仍须原审批。


## 会话历史与事项定位

会话是可持续交流的容器，任务状态不提升为会话状态。`GET /api/v1/agent/conversations` 与快照内的会话对象以 `attention` 替换 `activeTasks` / `pendingApprovals` / `completedTasks`。每个入口包含 `kind`（`task` 或 `approval`）、`taskId`、`proposalId`（任务入口为 null）、`title`、`status`。服务端同一 owner 隔离查询投影排队/运行/停止任务，以及当前目标修订下未过期、仍待用户决定的 pending 提案；executing/unknown 不属于待用户确认事项。无新迁移。

Web 保留标题搜索、最近活动排序及今天/昨天/过去 7 天/更早分组。点击标题打开会话；点击单项提示直接定位，多项提示通过菜单选择具体任务或提案。`/agent?c=<conversationId>&task=<taskId>&proposal=<proposalId>` 保存定位，URL 不含凭据。客户端等待匹配的会话快照及侧栏/菜单关闭，再在对应任务内滚动并聚焦内容容器，不聚焦或自动触发写入按钮。重复点击可重新定位；流式更新不抢焦点或将目标拉到末尾。“回到最新”清除定位。失效目标提供返回会话的提示；已处理提案仍可定位原记录。

选中会话的提示来自当前任务快照，随认证 SSE 更新；其他会话沿用 15 秒列表刷新。提案确认/拒绝继续使用既有审批和回执流程；历史提示不增加授权，也不绕过 owner、设备会话、digest、过期或修订校验。


## 对话中的执行过程

等待模型时使用带轻量旋转动效的“思考中”，工具执行时显示当前工具的可读动作；正文开始流式输出后使用回答光标，不再叠加“等待模型响应”占位。遵循系统减少动态效果设置。执行过程默认折叠，停止后以实际用时作为入口，不使用“处理记录”栏目名；展开后按需查看调用步骤、思考过程、计划与执行详情。连续相同动作合并展示次数，更早步骤可显式展开，原始工具标识放在单步详情内。不展示零来源计数，不在会话中添加回执实现说明或重复的“已调用”标签。

消息区域沿用工作区 tokens、字体和轻量缩进，不使用独立的大卡片样式。停止入口只保留在 composer；排队撤销、审批、受阻恢复沿原有操作。长正文在展示层按句分段，保留代码、引用与 Markdown 原文复制。现有 activity 事件只有当前动作，不携带逐调用返回结果，不能据此显示单次成功或失败。此处展示不等同于改进模型工具循环质量。

本轮实现、红绿测试与浏览器边界见[对话样式验证](superpowers/reports/2026-11-14-agent-message-polish.md)。

## 原生流式进度与模型摘要偏好

模型设置增加“显示推理摘要”，默认关闭，只对提供方明确支持的模型启用。服务端将 `reasoningSummary` 随不可变模型版本保存，实际发送 Responses `reasoning.summary=auto`；不支持时正常报错，不自动降级重发。API Key 无需回显或重新填写。

原生模型开始与工具调用片段会及时更新任务阶段。`currentAction=preparing:工具名` 表示正在生成该工具的调用参数，前端显示“正在准备：…”；它不增加工具调用次数，也不进入已经预留的执行尝试记录。完整 JSON 通过服务端校验后才允许执行，准备进度不等于成功、批准或正式业务回执。

回答文本与原生推理摘要逐段到达，最终 raw reasoning 元数据不再被转换成看似实时的思考文本。authenticated fetch、快照/sequence续传和错误重同步保持；刷新时当前准备阶段来自权威快照。生产 `backendCapabilities.agent=false`、`legacyAgentEnabled=false` 均保持关闭，本地验收仅沿既有 preview 配置。

## 对话执行时间线

Web 的 Agent 交互按执行中、待审批、已完成和中断恢复组织。执行中说明与工具项按时间交错，单项输入/返回按需展开；当前模型回复用 `currentText` 独立展示，不把早前各轮说明拼入当前正文。完成后收起过程，突出最终回答和已有业务结果入口。计划、审批、排队/引导、composer 的唯一停止入口和跨端恢复沿原有业务流程。展开步骤会暂停跟随滚动，避免读取详情时被自动拉到末尾；可显式回到最新。

同级 Java 后端新增执行项摘要与详情，Web 复用统一 opaque Bearer 客户端。`activity.payload.executionItem` 推送有 ID/revision 的安全摘要；`GET /api/v1/agent/tasks/{id}/execution-items` 用游标分页读取，`/{itemId}` 按需读取有界脱敏的输入和输出。同工具的独立调用不合并丢失结果；只在框架 callId 相同的再次派发上保留 retryOf。`completed` 仅表示该工具已返回，正式写入仍由审批与业务回执判定。缺少结束记录且原运行失租的调用显示结果待核实。

历史 activity 没有记录输入/结果的部分不补造；非文本返回不内联 SDK 对象或私有签名 URL，作品仍使用已有作品卡。工具输入最多4096 UTF-16单元、文本输出最多16384；说明正文按已有任务预算有界，截断可见。不会执行返回的 HTML 或把日志当成新指令。

实现与本轮实际验证见[Agent 对话交互报告](superpowers/reports/2026-11-14-agent-conversation-interaction.md)。

## 图像反馈和审批状态

作品准备及 `inspect_document_artifact(view=preview,page=1)` 将当前账号的真实渲染 PNG 作为 AgentScope 图片块交给模型。服务器先核实附件归属、类型、字节数与租约；每批最多4页、合计8MiB，不向模型提供私有附件 URL。源码和摘要视图不重复读取图片。渲染成功与模型的视觉判断分别保留，模型仍须判断文字、背景、布局与连线是否合理。图片块可能随框架执行状态持久化，产品权威文件仍在私有对象存储；工具日志不内联 Base64。

正文已经展示原生 Mermaid 时，审批不重复显示作品缩略图、像素尺寸或成功校验说明；源码和实际错误仍可展开。隐藏重复缩略图仍保留附件加载检查，资源不可读时禁用确认并提供重试。文章放大查看器使用工作区 surface token，浅色为浅色画布，深色随主题切换。

`request_document_approval` 的执行项按相同 owner、task、goalRevision 与 callId 关联权威提案。未决为 `waiting_confirmation`；已应用且有正式回执才为 `completed`；拒绝、过期、取消、冲突分别保留实际提案状态；真实未知结果仍为 `unknown`。SSE、摘要、详情与刷新使用同一投影，审批卡变化会刷新已展开的执行记录。普通工具失租仍沿原有未知结果语义。

真实推理模型曾将8192个输出 token 全部耗于推理而返回 `response.incomplete/max_output_tokens`。当前 Responses 策略改为16384输出 token、low 推理努力、总请求180秒（读写空闲90秒）；不完整终止仍拒绝执行残缺参数，不自动降级模型或 API，不自动重放工具。具体实测和人工介入见[反馈修复报告](superpowers/reports/2026-11-14-agent-visual-feedback-fixes.md)。
