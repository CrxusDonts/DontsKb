# 通用个人 Agent：任务、业务审批与个人设置

Web 与原生客户端的入口、交互和数据来源见 [Agent 工作区](agent-frontend.md)。

逐项设计取舍见[CLI 与 Agent 工具契约审计](designs/agent-tool-contract-audit.md)。

[文档导航](README.md)

当前实现位于`backend/agent`，采用 AgentScope Java **2.0.5**、Java 25、Spring MVC。用户已于2026-11-15允许升级官方正式版，未保留SDK补丁或响应改写层。已有文字问答、本人知识研究及文章审批的任务链路；真实模型兼容性仍需按具体构建单独验收，当前不再保留阶段门禁或开发预览开关。旧 Pi Provider 已删除，不双写、不自动回退。阶段3接入文章和收集业务结果；阶段4接入只读 MCP、逐项审批的受控服务写入、确认记忆及共享客户端，其他边界见下文。

统一 Agent 的前端已按backend/ Java 契约适配。下文按类型装配工具、研究计划与完成自检的说明对应后端 `main` 及历史任务；新客户端的请求、事件与提案行为见“数据、安全与协议”。此适配不代表本地 8080 或生产后端已经切换。

## 简单问答与知识研究

默认文字问答不强制计划或额外自检请求，工具目录为空。任务解析为「知识研究」时装载原生 Plan Mode、可信 Skills 和知识只读工具。`plan_enter` / `plan_write` 的工作区适配器只接受当前执行的 `plans/PLAN.md`，计划进入 PostgreSQL，不开放宿主文件。研究始终只读，移除将计划转换为代码执行授权的 `plan_exit`。可信技能使用框架 `HarnessSkillMiddleware` 与固定打包的研究方法；禁用本地技能扫描、动态技能、自学习、shell、任意文件、任意 URL 访问和子 Agent；研究可使用后文显式授权的只读 MCP。

`search_knowledge` 调用知识模块公开搜索 API，owner 由服务端执行上下文提供。`read_document` 首次读取时调用公开一致快照及 Markdown 投影，将文章标题、revision、SHA256 和不可变正文保存为任务材料；后续读取固定到同一版本。用户可选择最多5篇显式上下文，在受理时冻结；单任务最多20份材料。网页或文章正文都是不可信数据，不能扩大权限。

普通知识/连接材料每条最多64KiB；Tavily完整网页提取材料每条最多1MiB，每任务累计仍为1MiB、最多20份；超过16KiB的材料在任务关联落库后经公开AssetUploadApi进入私有S3。工具按12,000 UTF-16字符分页，避开代理对；读取位置持久化为连续前缀，不能跳过未读页后冒充完整阅读。快照区分冻结字符数和实际读取字符数。材料查看接口不改变模型阅读记录。先完成全部显式材料的归属和大小检查，再受理任务；此时没有S3副作用。后台按持久材料ID准备稳定对象键，未知上传与元数据确认按原操作核实，失去租约也不改用新键创建副本。当前回答仍限64KiB，超限受阻，不静默截断。

## Agent 首页、草稿与消息引用

点全局导航的「Agent」回到首页，可以直接输入，也可以打开最近会话或定时任务。首页和「新对话」共用一份可恢复的新草稿，发送第一条消息时才建立会话。桌面进入草稿后可直接键入，触屏需点按输入框。从已有会话返回首页会收起该会话的产物预览，后台任务继续执行。重新进入会话可以接着编辑自己的草稿。窄屏产物预览固定显示返回和当前标题，浏览入口可切换产物、工作区文件与终端，更多操作中可复制、下载或继续修改。Web 的会话链接用 `c` 指定会话，指向某次运行的链接同时带上该次 `task`。

在输入区用 @ 附带文章时可以移除。发送后，在自己的消息上查看当时附带的文章和指定的编辑目标，点标题打开文章。历史消息保留发送时记录的标题和用途。打开文章时先核对当前访问权限。即使本地已有正文缓存，核对期间只显示加载状态；文章已删除或失去访问权限时显示不可用。缺少发送快照的旧消息保留原记录。

回答旁的参考来源取自本次回答引用、且有实际读取记录的材料。同一篇文章可能同时出现在用户消息与回答旁。前者说明用户发了什么，后者说明回答采用了哪些依据。

通用任务会在结束前校验候选答复中的材料引用。缺少本轮阅读记录时，执行器可以在当前任务内修正一次，补读来源或收窄缺少依据的结论。Web 和原生客户端在收到带 `discarded: true` 的 `message_closed` 事件时撤下这条候选答复。若修正后仍缺阅读证据，任务暂停并显示「回答中的引用缺少阅读记录」。已交付的文件仍可打开。

## 会话定时任务

在对话中说“明天下午三点检查发布结果”或“每周五下午六点汇总这周的进展”，Agent 会保存执行指令，并在这条消息旁显示计划、时区和下次运行时间。单次计划使用绝对时间，重复计划使用五段 cron。用户可以直接说“改到周一上午九点”，也可以在 Web、macOS 或 Android 的计划回执里编辑、暂停、恢复和取消。

关掉页面或客户端后，服务端仍会按时把指令交给原会话。重新打开可以看到执行结果，涉及写入的操作继续遵循原有审批。单次计划的“已触发”表示本次指令已经入队，具体执行结果以对应任务为准。服务重启后会补投过期的单次任务；如果周期计划错过多期，只补投一次，然后回到原有节奏。

从 Agent 首页的「定时任务」可以分页查看自己在各会话建立的计划及运行记录。打开一次运行可以定位到原会话里对应的任务。计划状态和单次执行结果分别展示，原会话的计划回执仍可管理同一份计划。每次任务的 `scheduleTrigger` 由投递账本关联，含计划 ID、创建任务、原定时刻及投递时的指令。从第一条任务事件起，会话将它显示为定时事件。目录、回执和会话以设备本地时间展示发生时刻；重复规则保留计划时区。新建分支时，可核实的定时指令以系统角色继承文字；分支没有原计划的运行权限。没有投递关联的旧任务和已经冻结的旧分支按存档显示。

创建计划的设备登录到期或被撤销时，计划会暂停，可在有效登录下恢复。恢复已过期的单次计划会尽快投递，恢复周期计划从下一个匹配时刻开始。原会话达到 100 个任务的上限时，需要在新会话重新安排。

## 派生子 Agent

例如，用户问「分别核对采摘记录和装箱记录，再汇总两边的差异」，主 Agent 可以把两项核对工作同时分派。用户在原会话收到一份合并回答，主对话仅以 2~3 行紧凑卡片展示每项分工的角色、状态、实时动作与耗时；点击卡片后在右侧工作区（桌面分栏）或抽屉/面板二级页（窄屏与 `⌘J` 面板）按需查看传入背景、步骤轨迹、关联冻结材料与完整产出。运行中可单独停止某个子任务而不影响兄弟子任务和父任务；停止父任务会同步中止仍在运行的子任务。详见[派生子 Agent 设计](designs/agent-subagents.md)。

单次分派最多 3 个子 Agent、单个 `goalRevision` 累计最多 9 个（失败或取消后可重派同目标），深度为一层。主 Agent 为每项提供目标、可选角色与背景上下文。每个子 Agent 使用独立的短期记忆，复用父任务的模型配置和执行预算，支持动态超时（300~600 秒，受父截止时间约束）与最多 12 轮迭代，并在父任务权限交集内使用只读工具（`search_knowledge`、`read_document`、`read_capture`、`search_references`、`open_reference`、`read_execution_result`）。超 4,000 字的结果存入执行结果引用（`fullResultRef`）防静默截断。写入、外网、外部连接与需要用户确认的操作仍由主 Agent 处理。

## 完成检查

框架 `AgentResultEvent` 只是候选回答。provider 的 `stop` 表示正常文字结束；`tool_calls` 还必须出现实际工具调用块并进入允许目录；截断、过滤和缺失结束不能完成。

长度截断时，普通任务可以从同一运行的已确认检查点改用较小的步骤。制作多项内容时先保存一个可预览的结果，再继续后续部分。恢复受原有权限和预算约束，已有待确认操作或结果未知的写入须先处理。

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

用户可在聊天授权卡或「连接与授权」中接入 GitHub 官方 MCP 和自定义 HTTPS MCP 服务。认证可用访问令牌、浏览器 OAuth 或服务允许的匿名模式。令牌在服务端加密保存。账号可随时断开连接或撤销其资源范围。

Agent 通过 `request_mcp_access` 提交用途和建议范围。GitHub 授权精确到仓库，自定义服务明确授权整条连接。用户决定后，服务端恢复同一个任务和目标修订。工具发现按意图返回少量真实定义。GitHub 受信仓库只读工具与部署明确配置的只读工具可直接调用。查询证据随任务保存。详见[远程 MCP 连接](designs/agent-mcp-connections.md)。

Agent 分层使用记忆。工作记忆保留当前会话近期问答与带版本的工作对象引用；情景记忆从本人以前会话已结束的任务、回答和交付中按需检索。新账号默认开启个人记忆。用户在聊天中明确要求今后采用某种做法，Agent 可在本轮保存；一次性修改只用于当前任务。服务端在对话停顿后复查用户原话，补记前台漏掉的偏好。多个独立任务用不同措辞表达同范围、同方向的偏好可以累积证据；后台定期清理过期观察和同范围的重复原文。更正、撤回都可通过对话完成，设置页可查看和管理。关闭开关会停止偏好写入、召回与跨会话经历检索。程序性记忆复用版本化个人技能。见[分层记忆设计](designs/agent-layered-memory.md)。

Web 客户端的桌面和移动视口都支持排队、补充当前任务、停止、查阅材料和审批。原生桥复用同一认证fetch、流式Response和AbortSignal，入口与工作区统一，不再需要开发预览环境变量。Android debug构建与不同浏览器登录会话的共享快照不等于真机、物理输入法、原生软键盘或屏幕阅读器验收。

## 经审批的外部服务操作

同一任务可以先查询仓库，再以 `prepare_connection_action` 提交写入提案。用户审阅连接、工具与完整实参后逐次批准。执行器在实际派发前核验账号、任务目标、目录、资源授权与批准的参数，发送标准 MCP `tools/call`。重复批准沿用同一操作。成功回执记录服务返回的文本、资源链接和结构化结果。若请求已发出但结果丢失，提案进入未知状态并停止派发；用户可到目标服务查看实际记录。

## 排队、补充当前任务、停止与恢复

首次发送沿用底部的同一个输入框。首条消息在本地暂存后立即出现在对话里，等待会话创建、首个快照和服务端消息回执期间都可以继续写下一条草稿。创建回执将本次待发记录绑定到服务端会话。消息回执按同一操作 ID 更新原来的消息。切换到其他会话时，迟到回执和重试仍属于发起发送的会话。

Agent 工作时，按发送或 Enter 会把新任务放到输入框上方的队列。任务按进入顺序开始。等待中的消息可以就地编辑或移除，开始执行后自动出现在对话里。当前任务等待审批时，后续任务留在队列中。

想改变当前回答时，可在输入纯文字后点「补充到当前任务」，已经排队的纯文字也有同一操作。例如把「配两张图解释结果」补给正在写报告的任务，Agent 会沿用该任务的资料和预算，按更新后的目标重新执行。带附件、引用或指定技能的消息作为独立任务保留，以便完整使用这些输入。

每次授权的额度来自任务当前轮次的执行策略。请求和工具在执行前持久预留。任务详情展示累计用量及授权轮次。停止先为 `stopping`，执行确认停止后 `cancelled`；断线或关闭页面只停止观察。

重启的过期执行进入 `blocked/execution_interrupted`，保留材料、计划、片段和预留，不自动重发未知模型请求。用户显式「继续任务（新预算）」才创建新的预算轮次；操作UUID幂等，累计用量不清零。框架会话按task稳定存储，当前run调用通过fencing适配读取/更新同一JDBC断点，旧worker不能覆盖。同目标修订的编辑继续消费已确认回执，不重放正式业务写入；编辑目标被显式引导到新revision时，旧原生ASK断点只保留审计，新revision使用独立框架断点，产品材料、回执及累计预算保留。

## 数据、安全与协议

V21保存会话、任务、执行、事件、结果和非秘密模型绑定；V22增量加入研究材料、目标操作、阅读位置、授权预算轮次与完成检查，V23新增附件幂等准备记录，V24加入不可变提案、确认操作日志和待确认状态；V25增加收集授权与卡片材料，V26增加个人记忆，V27/V28增加MCP连接、权限快照、调用审计及规范输入指纹。V29增加受控外部操作、提案状态和租约，V30增加独立核实预算及累计用量。`JdbcAgentStateStore`独立commit，不等于业务事务；关闭自动建表。Redis仍使用既有Redisson/Sa-Token，不保存权威任务。

后台最多2个任务、每会话1个活动任务。虚拟worker和专用有界Reactor scheduler隔离JDBC，Servlet不等待模型循环。30秒租约/fencing保护所有提交。任务冻结owner与发起设备会话的不可逆引用，不保存Bearer；运行前、模型/工具边界及运行中检查会话撤销。Jackson2/3分别配置，不替换公共mapper。模型与连接重定向及自动重试关闭。

公开API统一为 `/api/v1/agent`，JSON使用 `{code,desc,data}`；静态Java OpenAPI生成客户端：

| 接口 | 行为 |
| --- | --- |
| GET `/models` | 非秘密绑定及配置可受理状态，不代表模型实测 |
| GET/POST `/conversations` | 最近50个本人会话、幂等创建（支持可选 `initialApprovalMode`）；返回 `approvalMode` 与本人具体任务/待确认提案的 attention 入口，不赋予会话完成状态 |
| PUT `/conversations/{id}/approval-mode` | 切换会话审批模式（`default` \| `bypass`），写入会话事件流 `approval_mode_changed`（仅影响之后新提交或定时触发的任务，不改变已在途任务） |
| GET/PUT `/approval-settings` | 读取与乐观锁更新（`operationId`、`baseRevision`）账号级新会话默认审批模式（`default` \| `bypass`） |
| GET `/conversations/{id}/snapshot` | 一致快照：会话元数据（含 `approvalMode`）、`messages`、`references`（可见 `WorkRefSummary`）、`tasks`（含 `deliveries`、`sourceRef`、`triggerMessageId`/`parentTaskId`/`reworkOfTaskId`）、计划、材料元数据、结果、`contextUsage`（服务端计算的上下文占用、分项明细、窗口阈值与权威 `canCompact` 状态）和 `sequence` |
| POST `/conversations/{id}/messages` | 统一幂等消息入口（`operationId`）：按 `action`（`auto`/`new_task`/`steer`/`resume`/`status_query`）统一承载新建任务、显式引导、续跑授权、状态查询与修改澄清；支持 `expectedApprovalMode` 并发一致性校验（不匹配返回 409 `operation_conflict`）、类型化 `contextRefs`、版本化 `targetRef` + `rework`、本地文件（`executionInputs.inputAssetIds`）、`skillIds`（最多 5 项）、固定 `workflow` 与 `expectedSelectionRevision` |
| POST `/conversations/{id}/compactions` | 幂等手动会话上下文压缩（`operationId` + 可选 `instruction`，最多 500 字符）：会话无活动任务且存在新增终态历史时，在锁外调用会话绑定模型生成结构化交接摘要，原子落库压缩锚点并插入一条可见 `system/compaction_summary` 分割消息（经既有 SSE `message` 事件推送）；后续新任务历史窗口自动从该锚点截断 |
| GET `/conversations/{id}/references` | 归属隔离的会话工作引用列表（文档/收集/材料/产物/提案/消息 `WorkRefSummary`），供定位引用版本与定向修改/返工 |
| PATCH `/tasks/{id}` | 编辑排队目标；operationId、baseRevision、instruction |
| POST `/tasks/{id}/queue-action` | 移除等待项或将其文字补充到当前任务，按版本和操作 ID 核对 |
| POST `/tasks/{id}/cancel` | 请求停止当前任务。移除普通等待项使用 queue-action |
| GET `/context-documents?q=…` | 本人活动文章候选 |
| GET `/tasks/{id}/materials/{materialId}?offset=…` | 归属隔离的冻结材料分页 |
| GET `/tasks/{id}/workspace` | 归属隔离的任务工作区只读聚合（输入资产、工作区产物、文件树与终端命令日志） |
| GET `/tasks/{id}/delegated/{childId}?afterStep=…` | 归属隔离的子任务按需详情（传入背景、增量轨迹步骤、关联冻结材料与不截断完整正文） |
| POST `/tasks/{id}/delegated/{childId}/cancel` | 幂等单停正在运行的指定子任务，不影响父任务与兄弟子任务 |
| GET/POST `/skills` | 查询内置与本人技能列表（支持 `enabled`/`q` 筛选）；按标准 `SKILL.md` 创建自定义技能（可附带 `references/*` / `scripts/*`） |
| GET/PUT/DELETE `/skills/{id}` | 查看内置或本人技能详情、按 `baseRevision` 乐观锁更新或删除本人技能 |
| PATCH `/skills/{id}/enabled` | 启用/停用内置技能偏好或本人技能 |
| POST `/skills/import` / `/skills/inspect-url` / `/skills/import-url` | 导入本地 `.md`/`.zip` 技能包（支持 GitHub Download ZIP），或解析并导入 GitHub 仓库（`owner/repo`、仓库根地址、`/tree/`、`/blob/`）、公开 `.zip` 与 `SKILL.md` 直链 |
| GET `/proposals/{id}` | 归属隔离的不可变完整候选与回执 |
| POST `/proposals/{id}/confirm` | digest与operationId确认；不接收客户端重构操作 |
| POST `/proposals/{id}/respond` | digest与operationId提交 `user_input` 结构化确认回复或跳过，并唤醒任务继续执行 |
| POST `/proposals/{id}/authorize-mcp` | 授予明确资源范围并唤醒原任务 |
| POST `/proposals/{id}/reject` | 拒绝不可变提案 |
| GET `/operations/{operationId}` | 按原确认操作核实权威结果 |
| GET `/conversations/{id}/events?after=…` | authenticated fetch SSE（`schemaVersion: 2`，支持 `taskId` 可空的 `message`、`schedule_changed` 与 `approval_mode_changed` 事件及 `delivery` 交付状态更新），凭据只在头部 |

SSE先读快照再按同一单调 `sequence` 续传；重复去重、缺口重同步，拒绝非 `schemaVersion: 2` 事件。7天增量保留边界或未来游标返回409，最终结果不依赖增量。连接25秒且重新鉴权，最多64观察者。客户端提前断开触发 `AsyncRequestNotUsableException` 由 `ApiErrors` 单独在 DEBUG 级别忽略，已提交或 `text/event-stream` 响应不再尝试序列化 `{code,desc,data}` JSON 错误包。

Web `features/personal-agent` 只消费 Java 生成协议。完整页 `/agent?c=<会话 id>` 的当前会话由 URL 决定；仅在没有 `c` 时，将旧的 origin/owner 会话选择缓存用于初始跳转。`WorkspaceShell.sidebarContext` 承载按今天、昨天、过去 7 天、更早分组的历史列表，保留标题搜索、最近活动排序；不按任务状态筛选会话。普通会话只显示标题，活跃任务和待你确认事项以可操作提示显示。主区顶栏高 46px，对话区最大宽 680px；用量弹层合计当前会话任务的模型请求数、工具调用数与执行毫秒数。

除设置页外，外壳支持 ⌘J 开关 340px Agent 面板；窄屏沿用外壳 Sheet。原生壳报告的底部安全区与键盘重叠高度用于对话容器底部避让，不把浏览器模拟当成真机验收。面板与完整页使用同一 `AgentConversation`，展开携带相同 `c`，文章页展开仍经过离开保护。输入法组合期间忽略快捷键与 Escape。选区工具条通过 `AskAgentContext` 打开面板，将选区保存为芯片并绑定原页面；不自动发送、不覆盖已有草稿，结果未知时等待原操作核实后再插入。发送时每行选区加 `> `，空一行后接用户输入，所在页面作为上下文；页面与收集卡片合计最多 5 个。

统一助手消息经 `POST /conversations/{id}/messages` 受理，不再使用旧 `POST /conversations/{id}/tasks`、`POST /tasks/{id}/steer`、`POST /tasks/{id}/resume` 与 `task.kind` / `task.outcome`；前端不推断类型，也不显示类型菜单或“已判断为…”提示。`linkedTaskId = null` 的会话消息（如 `status_reply` 状态答复）直接与任务按时间交错呈现，不挂载任务进度条或横幅；`search_references` 返回当前会话匹配对象的句柄、标题及可用的版本和状态。`open_reference` 按工作集或搜索签发的句柄分页读取，收到 `hasMore` 时传回 `nextOffset`。SSE `kind_resolved` 已退役，收到时要求重同步；`thinking_delta` 仅按事件顺序追加至该任务的活动记录，不覆盖回答或任务快照。处理记录中的“思考过程”可展开回放，默认保持收起；只展示实际收到的摘要事件，没有摘要则不展示摘要正文。

完整页与面板共用消息、四种内嵌提案卡片与任务横幅。文章修改提供最多 12 行的增删预览、基准版本、有效期和独立全文对比；新建页面复用文章差异卡片，显示“新建《标题》”，不显示基准版本，对比左侧为“（新页面）”；只有正式回执到达后才显示“已创建新页面”和指向回执 `targetId` 的“打开文章”，同时刷新文档与侧栏树。新建提案自身的 `targetId` 为创建操作号，不作为已有文章做草稿检查或加写入锁。服务操作展示连接与操作名、风险标签及全部参数，长值可展开；收集提案展示标题和正文前三行，并可展开完整正文后确认。当前公开提案接口不返回收集标签，服务风险由 `beforeMarkdown` 的风险行读取，完整参数来自 `afterMarkdown` 的 JSON；未知风险明确显示“风险未提供”，不从操作名称推断。

只有用户点击确认按钮才写入；文章确认仍调用编辑器协调保存与本地草稿检查，并沿用外部写入锁。结果未知提供“核实结果”：未结审批重试原 `operationId/digest`，未知外部操作使用持久化的原核实操作号调用只读核实入口。已应用、拒绝、过期和执行中隐藏确认与拒绝按钮，冲突保留全文对比入口。每张提案的状态与持久键独立，不继承另一张提案的未知操作。会话草稿及未知受理操作仍按 origin/owner/conversation 隔离。

后续等待项集中在输入框上方。首条任务等待启动时，以及任务受阻、触及预算上限或停止时，状态显示在对应用户消息下方。编辑等待项使用打开编辑框时的目标版本。受阻后可显式继续任务并授权新预算。`payload_too_large` 说明回答大小超限；`agent_budget_exhausted` 只说明执行预算用尽，当前公开契约没有具体耗尽维度，不能根据跨预算累计用量推断。

会话目录使用 PostgreSQL owner 隔离的 `attention` 事项投影，不再提供任务状态筛选或三个聚合计数。提示包含具体 taskId/proposalId：任务为排队/运行/停止，审批仅为当前目标修订下未过期且待用户决定的 pending 提案。executing/unknown 不属于待你确认。当前会话从实时任务快照计算提示，其他会话目录在前台每15秒刷新。搜索范围仍为最近50个会话。首次使用只显示“还没有会话”，不展示无效搜索；搜索无结果提供清除操作，读取失败单独显示重试，不与空库混淆。列表不常驻显示实现上限。

`WorkspaceShell` 与 `WorkspaceAppFrame` 共用一级导航组件，文章离开前仍经过原草稿/保存保护。Agent 设置直达 `/settings?section=agent`，复用既有设置分类、标题与响应式外壳；记忆、服务连接、收集授权以页内标签呈现，已访问标签保持挂载以保留未发送表单。授权页显式选择本人会话，来源会话与返回路径只接受已校验本地值；敏感凭据不进入路由。无模型配置继续显示真实不可用状态。

文章差异使用 `diff@8.0.4`，上下文 3 行、总文本 200,000 字符、最大编辑距离 5,000 和 80ms 计算边界；超界明确提示查看全文。预览超出 12 行时由用户展开；完整前后文、原生正文与格式告警继续可查，文字差异不能代替原生正文核对。全文对比及参数弹层关闭后恢复触发按钮焦点；卡片挂载不抢占输入框焦点。

空状态三类入口只填入任务草稿，不自动发送；入口绑定目标会话并在消费后清除，已有草稿不会被覆盖。关键活动仅反映实际冻结与阅读记录，以及真实当前动作，不伪造逐工具历史、并行子任务或耗时。

## 本地验证与边界

可通过 `/agent` 访问当前界面。模型、Tavily/E2B 的 Key 与模板由当前账号设置管理；部署环境只保留基础设施配置，不提交私有 dotenv。在 `backend/` 目录运行：

```sh
python3 scripts/test_agent.py --client-root /absolute/path/to/DontsKb
```

统一Agent当前文章工具已分离“准备候选”和“请求批准”。新建支持真实Markdown或原生正文，错误诊断回到模型，修正后由当前候选版本/digest请求确认；正式回执仍来自Java。Web复用现有只读编辑器显示原生标题、样式、分栏、表格和代码，解析失败禁用确认；审批中的HTML默认暂停，用户主动运行后才启动隔离预览。

`apps/web/scripts/agent-rich-content-acceptance.mjs`通过真实Java/PG/Redis/S3/SSE检查错误→修正→系统拒绝旧候选→正式批准→回执与刷新恢复，包含桌面/390px浅深截图；仅模型传输合成，不拦截业务API。服务端入口：`python3 scripts/test_agent.py --client-root /absolute/path/to/DontsKb --scenario rich-content --skip-jdbc`，其中skip-jdbc要求先完成专用数据库/适配测试和JAR构建。既有`agent-acceptance.mjs`也已改为统一agent提交。

修改已有内容时，Agent 沿用用户指定的对象和版本，按内容选用操作。相邻正文、排版和其他文件不需要随请求重新生成。

| 用户要修改的内容 | 编辑与保存 |
| --- | --- |
| 文章文字、列表、表格 | 读取当前修订和目标块，以 `replace_text`、`edit_list`、`edit_table` 等修改指定位置。用户审阅候选并确认后保存。 |
| 嵌在文章中的 HTML、Mermaid、draw.io | `read_block_source` 冻结原块源码，`prepare_document_artifact` 接收源引用和一组局部替换，按类型校验完整结果，再用 `replace_artifact` 进入文章审批。修改同一块产生的冲突要求重读。 |
| 工作区文本、脚本和代码文件 | 在指定版本的工作副本上用 `edit_file` 修改局部，按文件类型验证后发布产物。 |
| 位图 | 沙箱工具从原始像素生成新文件，检查预览；交付文件走工作区发布，写入文章走作品准备与文章审批。 |

文章作品的精确参数、匹配条件与并发边界见[原生语义与作品准备](../backend/docs/features/agent-rich-content.md)。

新/替换作品必须引用当前目标READY作品；模型不能自行填写资产ID绕过证明。Mermaid和draw.io使用固定断网运行包实际渲染PNG；业务服务器始终不执行HTML脚本，账号未配置E2B时HTML仅核实结构和外部资源声明，已配置E2B时可通过离线E2B Playwright（`render.cjs`）渲染有界PNG回传模型视觉自检（不受账号公网开关影响）。提案卡展示全部页、按需完整源码和校验限制；审批中的HTML默认暂停，主动运行才创建既有隔离预览。私有源码/PNG沿统一鉴权资产客户端，预览失败禁用确认并允许重试。正式确认把作品绑定、正文CAS、历史资源与回执放在同一事务。

后端实际图形准备需要配置固定镜像身份`BACKEND_AGENT_ARTIFACT_RENDERER_IMAGE`；缺环境返回unavailable，不能伪造已渲染。

`tests/e2e/redesign/agent.spec.ts` 使用合成会话与页面，拦截全部 `/api/**` 请求，未脚本化请求直接中止并使测试失败，无需账号密码、8080 或真实模型。覆盖思考回放、新建页面提案与回执链接、流式脚注、序列缺口重同步、排队编辑、受阻继续和响应式截图。先按[开发指南](development.md#已运行后端与-redesign-工作树)启动 5174 Agent 预览，再运行：

```sh
cd apps/web
corepack pnpm check && corepack pnpm test
E2E_BASE_URL=http://localhost:5174 corepack pnpm exec playwright test tests/e2e/redesign/agent.spec.ts
```

入口自建本次 PostgreSQL/Redis/S3，以显式TEST_DATABASE_URL验证真实迁移、JDBC、JAR、HTTP/SSE和浏览器；模型端是明确合成服务，不能替代真实模型、MCP、物理输入法、手机软键盘或屏幕阅读器验收。


旧 Nest/Pi 执行与迁移已从当前源码退役；历史记录仅通过 Git 查看，不是启动或恢复入口。见 [客户端与后端边界](client-backend-boundary.md)。

普通对话发送后立即显示自己的消息。客户端用操作 ID 将本地回显、HTTP 回执与服务端事件合并；连续发送相同文本仍是两条独立消息。普通 `auto` 与 `new_task` 请求经 `POST /conversations/{id}/messages` 直接原子入队后台任务（HTTP 200），由 `AgentWorker` + `AgentScopeEngine` 立即开始增量流式输出；SSE 响应显式关闭代理缓冲并在空闲建连时立即发出首个保活帧，前端在 24 秒正常轮换时沿最新游标直接续连而无需等待 backoff 或重拉整份快照。

## 模型服务设置

在「设置 → 模型服务」添加服务商，可选 OpenAI Responses 或 Google Gemini。每个服务商保存一份基础地址和密钥，其下的模型分别设置标识、显示名、图片能力和输出限额。可以添加多个相同协议的服务商。同一模型名在不同服务商下可独立选择。默认模型用于新会话，归档默认模型时须选择替代模型。更换服务商的端点或协议需要重新填写密钥。

高级设置中的最大输出 token 与上下文窗口（`contextWindowTokens`，范围 `8,192–4,000,000` 且显式填写时须大于最大输出 token）均可留空。最大输出当前自动值为 16,384；上下文窗口留空时服务端优先查内嵌模型目录快照、再按模型族自动推断硬窗口（未知模型默认 `500,000`），主动压缩统一按有效输入窗口的 80% 触发（详见[上下文压缩设计](designs/agent-context-compaction.md)）。已有配置沿用原数值。

模型明确报告达到输出上限时，同一响应中的所有工具调用均作废。已有成功操作且检查点安全时，普通任务可用原预算改用较小的操作。局部修改需要先查目录或核对文件时，后续请求继续保留改策提示；整批重复已成功的相同稳定查询会暂停。只需回答时，首轮检查点或已保存的回执也可用于压缩重答一次。若模型连接在结束前断开，对话保留进度并显示中断原因。用户可以继续原任务，也可以先发新问题。写入结果待核实或有待审批操作时，按原操作处理。工作区中的草稿要经过显式发布才计入文件交付。

账号默认只用于新会话。已有会话通过输入区显式选择模型，服务端以选择revision确认；任务按各次请求派发时确认的选择执行，审批后生成和继续任务也遵循此规则。切换不修改目标revision、原提案、业务回执或本轮用量。页面根据实际在途绑定表达待下次生效，不把浏览器本地选择当作保存成功。

会话输入框显示当前模型的名称。展开菜单后按服务商分组，同一服务商下的同名模型会显示区分信息。

未初始化选择的空会话显示账号默认模型；显式清除的选择不回退默认。选择后立即显示目标模型。保存期间可以继续选模型、发送消息和编写下一条草稿。客户端按用户操作的顺序提交切换和消息，消息携带对应的模型选择修订。网络失败或回执缺失只沿原操作和参数自动核实一次，恢复页面的未决操作同样核实；仍失败时在选择器内标出“切换失败”，通过菜单重试原操作。当前项带勾选标记，普通 pending 不生成独立警告横幅。连续点击不会并发提交模型切换，迟到读取仍不能覆盖更高修订。

空会话的首条任务受理时，服务端绑定默认模型。Web 用会话模型接口读取已保存的选择，已排队且尚未冻结的消息只跟随同会话的首次默认绑定。原生端允许继续排队。依赖首次绑定的本地消息在模型确认后冻结发送参数，再发起请求。显式切换模型仍按对应修订确认。

配置写入采用操作UUID与配置/目录revision，未知结果保留原操作和参数；不同操作分别保存不含Key的恢复记录。刷新后需重新输入原Key才可核实带Key的未决保存。明确冲突保留输入，明确不可用的初选允许重新选择，未知结果及operation_conflict不会丢掉原操作。新会话可原子提交initialModelSelection，任务提交携带expectedSelectionRevision；过期配置拒绝后保留草稿。保存配置不代表已验证提供方连接。

## 当前执行、上下文与恢复切片

新轮次默认主动执行60分钟、128次模型请求、512次逻辑工具调用和1,048,576输出token预留上限，由服务端冻结策略管理；高级设置只能在部署边界内调整。正式ASK恢复不重复扣同一逻辑调用，实际尝试另计；未知输出用量保守保留预留，切换模型不清零。没有策略快照的历史任务保留原限制。

当前官方Responses返回的整数用量无法证明未发生转换溢出，因此统一按未知处理并保留每次输出预留，不用它显示可信消耗或退还额度。默认每次16384、总计1048576时最多可预留64次，实际还受其他限制约束；任务详情展示未知次数与保留的预留。

近期历史最多12轮/24000字符，工作集最多16对象/8KiB，只保留真实读取、材料、提案状态、回执与未完成解释；若会话存在手动压缩锚点，则仅加载该锚点及之前的最新交接摘要与锚点之后的新轮次，同时保留工作集句柄与页面完整历史。工作集和实时个人记忆作为数据注入，不能授权工具；编辑前仍要重读当前修订。同目标恢复使用原冻结版本，不重复注入历史；新目标不能把旧目标正文冒充本次说明。

模型上下文采用「L1 零成本微压缩 + L2 任务内自动摘要压缩 + 手动会话压缩」分层治理（不启用依赖宿主工作区且绕过租约/预算的框架内置压缩器，详见[上下文压缩设计](designs/agent-context-compaction.md)）：
- **L1 微压缩**：父任务自动折叠倒数第 4 次之前且超 `8 KiB`（或内联结果总计超 `96 KiB` 软目标）的只读/可恢复工具返回（涵盖知识检索、文档/引用读取、沙箱输出、文件读写列表检索、联网结果与子任务分派等 17 个工具），完整原字节先保存至 PG 或私有 S3 再返回含 `resultRef`、`byteLength` 与前 160 字符 `preview` 的存根；最近四次结果、失败输出、图片、文章结构编辑基准、提案、审批与正式回执永不折叠。`read_execution_result` 每页最多 `16 KiB`，S3 以固定块摘要验证范围读取。
- **L2 任务内自动压缩**：主任务每次推理前在 `ContextCompactionMiddleware` 中按模型上下文窗口（显式配置或模型族自动推断）估算当前断点消息体积；接近阈值时按不可拆散 `ToolUseBlock`/`ToolResultBlock` 的原子轮次切分，通过受租约与父任务预算约束的模型调用把较早轮次压为结构化交接摘要并原地写回 JDBC 断点，同时在执行时间线写入一条 `compaction` 提示记录；若推理尚未输出可见内容即遭遇 OpenAI 413/长度超限或 Gemini 上下文超限，自动执行一次应急压缩并重试。
- **手动会话压缩**：会话空闲时可通过顶栏触发 `POST /conversations/{id}/compactions`（支持可选保留重点），生成 `system/compaction_summary` 折叠分割条并作为后续任务与另开分支的新历史锚点。

流式内容按独立消息保存，单消息仍限64KiB；历史过程消息不再累积到一个64KiB总串。快照的messageHistory首页与GET `/api/v1/agent/tasks/{id}/messages`的游标绑定固定sequence，后续SSE的messageId/message_closed按ID合并，保留跨目标历史；旧partialText投影已退役，只消费按ID保存的当前消息与历史。UI在执行详情中按需读取历史，不重复当前回复或最终答案。

观察使用authenticated fetch，不把凭据放入URL。服务端15秒内发心跳、单次观察最多24秒；客户端30秒无数据会取消半开读取并按快照/sequence重连，不停止后台任务。初次读取失败、断线与重试加载互斥呈现，已提交内容仍可阅读。

## 标准 Agent Skills 与按需 E2B 代码沙箱

旧的「代码作品 / 个人代码技能（CodeArtifact / CodeSkill）」全链路已彻底退役；系统统一采用标准 **Agent Skills（`SKILL.md` + 附带 `references/*` / `scripts/*`）** 体系，由 `HarnessSkillMiddleware` 与 `load_skill_through_path` 驱动，**普通对话与 E2B 沙箱任务均可直接装配使用**：

Web 和 Flutter 在输入区键入 `/` 手动选择技能，可继续输入名称或简介筛选。选中后技能加入当前消息草稿，光标留在原编辑位置，可继续输入或移除技能。发送消息时一并提交选中的技能。

- **内置只读技能**：由 `BuiltInSkillCatalog` 显式清单加载（`builtin:knowledge-synthesis`、`builtin:data-analysis-chart`、`builtin:technical-writing`），支持按账号开关启用偏好（`agent_skill_preferences`），不可编辑或删除，用户技能不可与其重名。
- **我的技能管理**（「设置 → Agent → 技能」）：支持表单模式 / 原始 `SKILL.md` 模式切换与附带文件筛选管理；支持直接粘贴 GitHub 仓库链接（仓库根地址、`owner/repo` 简写、`/tree/` 与 `/blob/` 路径）经 `POST /api/v1/agent/skills/inspect-url` 扫描预览后再一键/批量安装完整技能目录（通过 `codeload.github.com` 归档抓取，自动发现 `skills/*`、`.claude/skills/*`、`.agents/skills/*` 等目录并保留全部附带文本与脚本，自动忽略二进制/非文本文件；复用 `McpEndpointPolicy` 防 SSRF，禁止私网、重定向与代理）；也支持本地 `.md`（≤ 512 KiB）/ `.zip`（≤ 6 MiB，兼容 GitHub Download ZIP）上传。单账号最多 50 个自定义技能、简介 ≤ 2048 字符、单技能最多 500 个附带文件、单文件 ≤ 512 KiB、总计 ≤ 10 MiB（远程归档抓取上限 32 MiB），更新采用 `baseRevision` 乐观锁。存储结构经 [V2 增量迁移](../backend/backend-app/src/main/resources/db/migration/V2__agent_skill_r2_bundle.sql) 由旧内联 `files_json` 拆分为轻量 `file_manifest`（≤ 256 KiB）与私有 R2/S3 `bundle.zip` 资产（`bundle_asset_id`/`bundle_sha256`/`bundle_size`，≤ 6 MiB；`AssetSkillBundleStore` 附带 32 MiB / 64 条目有界进程内 LRU 缓存），列表、任务冻结与读取 `SKILL.md`/`list()` 不触发对象存储读取。
- **任务挂载与沙箱投影**：任务受理时自动冻结全部已启用技能以及 输入区通过 `/` 显式选择的 `skillIds`（最多 5 个；Web 可选停用技能，仅本次任务临时启用并优先加载）。使用 E2B 沙箱时采用**按需懒挂载**：沙箱首次打开（`SandboxSkillProjector.projectInitial`）仅挂载内置技能、显式勾选技能（`pinned`）与打开前已通过 `load_skill_through_path` 访问过的技能（单次初始投影上限 1,000 文件、24 MiB 未压缩字节），其余冻结技能仅在 `<available_skills>` 中暴露索引；任务中途通过 `load_skill_through_path` 访问其余冻结技能时，由 `UserSkillRepository` 经 `DemandSandbox.notifySkillAccessed` 在 I/O 门控下触发单技能增量挂载（`SandboxSkillProjector.mountSingle`，不隐式创建未启动沙箱）。远端由固定脚本 `mount_skills.py` 严格投影至只读目录 `/home/user/workspace/skills/<name>/`（目录名严格为技能名 `<name>`，不含 `_dontskb-agent-skills-v1` 后缀）并维护 `skills/.manifest.json`（`<name> -> sha256`）：同会话复用 `idle` 沙箱时摘要一致的技能直接跳过重传，过期旧目录在 `pruneStale=true` 时清理。当账号开启 `allowInternet=true` 时，用户技能由服务端签发 60 秒短时只读预签名 GET（`AssetApi.presignRead`，URL 不入接口与日志），由 E2B 直连 R2/S3 拉取 `bundle.zip` 并核验 SHA-256；`allowInternet=false`（或内置技能、预签名不可用）时平滑回退为服务端内联 ZIP 传输，全程不扩大网络或正式业务写入权限。

代码沙箱能力位于 `backend/` Java 后端，不设置“代码沙箱”开关；Agent 按需调用，首次实际文件/执行操作才启动远端 E2B 环境，普通回答零实例。沙箱控制面与会话传输启用 HTTP/2 `pingInterval` 保活，幂等只读 `GET` 查询具备有限退避重试；恢复打开前先核查不存在未确认命令再申请远端实例。若 `POST /sandboxes` 在请求发出前失败则直接释放 owner 槽位；若请求已发出但未获确认，核实窗口以 45 秒 `creationSettleAt` 为界，发现并击杀（404 核实）原操作实例后立即释放槽位，仅在明确清空原操作槽位后允许一次安全重试，禁止隐式重建未核实实例。Composer 支持通过 `+` 菜单或拖拽上传本地文件（直传私有资产，单文件最多 6 MiB、每任务最多 5 个），写入 `executionInputs.inputAssetIds`；与显式勾选的 `skillIds` 独立并存、互不覆盖。任务快照/SSE 共用 Java 生成类型，推送 `sandbox_state`、`workspace_checkpointed`、`workspace_output`、`sandbox_command` 并按 sequence 续传，下载沿统一 opaque 鉴权，不在 URL 中传 Key。

Agent 不再保留阶段门禁；后端执行能力由实际部署配置及授权决定。执行服务缺项不显示全局 composer 警告，仅在需要执行的任务里说明阻塞。接口与行为以生成的 `packages/api-client/backend-openapi.yaml` 为准；任务详情与工作台按 `not_started`/`creating`/`running`/`idle`/`closing`/`closed`/`failed`/`unknown` 显示事实。浏览器窄屏不代表真机/物理输入法/原生壳验收。

按需执行移除旧 `sandbox.enabled` 协议及快照授权位；旧字段严格拒绝，不转换历史请求。草稿使用 v2 协议键，旧 v1 记录原样保留，不自动迁移或重放。首次实际使用激活更高预算，原用量累计，文章/MCP 正式写入仍须原审批。


## 会话历史与事项定位

在 Web、macOS 或 Android 的消息菜单选择「从这里另开对话」，即可从那一条接着聊。新对话保存截至所选消息的用户与助手文字，第一条追问沿用通常的模型历史窗口。两边可各自继续，也可以从继承的消息再次另开。任务、提案、执行授权和定时任务归原会话，创建分支本身不触发执行。

会话是可持续交流的容器，任务状态不提升为会话状态。`GET /api/v1/agent/conversations` 与快照内的会话对象以 `attention` 替换 `activeTasks` / `pendingApprovals` / `completedTasks`。每个入口包含 `kind`（`task` 或 `approval`）、`taskId`、`proposalId`（任务入口为 null）、`title`、`status`。服务端同一 owner 隔离查询投影排队/运行/停止任务，以及当前目标修订下未过期、仍待用户决定的 pending 提案；executing/unknown 不属于待用户确认事项。无新迁移。

Web 保留标题搜索、最近活动排序及今天/昨天/过去 7 天/更早分组。点击标题打开会话；点击单项提示直接定位，多项提示通过菜单选择具体任务或提案。`/agent?c=<conversationId>&task=<taskId>&proposal=<proposalId>` 保存定位，URL 不含凭据。客户端等待匹配的会话快照及侧栏/菜单关闭，再在对应任务内滚动并聚焦内容容器，不聚焦或自动触发写入按钮。重复点击可重新定位；流式更新不抢焦点或将目标拉到末尾。“回到最新”清除定位。失效目标提供返回会话的提示；已处理提案仍可定位原记录。

选中会话的提示来自当前任务快照，随认证 SSE 更新；其他会话沿用 15 秒列表刷新。提案确认/拒绝继续使用既有审批和回执流程；历史提示不增加授权，也不绕过 owner、设备会话、digest、过期或修订校验。

在 Web 或 macOS 打开已保存的会话，点击标题旁的「重命名对话」即可修改名称。刚新建的空白对话是本地草稿，发送第一条消息后可以改名。两端从同一会话读取标题，后续消息和任务不会覆盖手动名称。接口 `PUT /api/v1/agent/conversations/{id}/title` 接受 `{"title":"读书会笔记"}`，去除首尾空白后允许 1 至 80 个 Unicode 码点，成功时返回更新后的会话。


## 对话中的执行过程

在 macOS 原生客户端和 Web 中，对话停在底部时，新文字随当前帧一起显示，输入框保持原位。向上翻阅、展开执行步骤或参考来源，以及读取较早记录，都会暂停自动跟随。滚回底部或点「回到最新」即可恢复。

会话内按时间顺序展示当前页的执行步骤。每次工具调用都可以就地展开，查看该次调用的脱敏输入、返回或错误。模型返回的公开思考摘要有独立的折叠区。任务状态、耗时和输出均来自服务端记录。查看更早的记录时按游标分页，读取失败可以原地重试。审批和继续操作仍在原任务内完成。参见[执行过程交互](designs/agent-execution-panel.md)。

消息区域沿用工作区 tokens、字体和轻量缩进。当前任务的停止按钮位于输入框。待处理队列中的移除操作只对仍在等待的消息有效。长正文在展示层按句分段，保留代码、引用与 Markdown 原文复制。当前动作描述进度，单次调用的状态以对应的执行记录为准。

## 原生流式进度与模型摘要偏好

模型设置增加“显示推理摘要”，默认关闭，只对提供方明确支持的模型启用。服务端将 `reasoningSummary` 随不可变模型版本保存，实际发送 Responses `reasoning.summary=auto`；不支持时正常报错，不自动降级重发。API Key 无需回显或重新填写。

原生模型开始与工具调用片段会及时更新任务阶段。`currentAction=preparing:工具名` 表示正在生成该工具的调用参数，前端显示“正在准备：…”；它不增加工具调用次数，也不进入已经预留的执行尝试记录。完整 JSON 通过服务端校验后才允许执行，准备进度不等于成功、批准或正式业务回执。

回答文本与原生推理摘要逐段到达，最终 raw reasoning 元数据不再被转换成看似实时的思考文本。authenticated fetch、快照/sequence续传和错误重同步保持；刷新时当前准备阶段来自权威快照。当前入口不需要预览开关。

## 对话执行时间线

完整执行记录按时间展示过程说明与工具调用，单项输入与返回按需展开。运行失败可从该任务直接核对原因及可用的继续操作。主对话使用 `currentText` 展示当前模型回复，最终回答和业务结果各有入口。任务运行中可以继续发送消息，队列和当前任务的操作见上文。

backend/ Java 后端新增执行项摘要与详情，Web 复用统一 opaque Bearer 客户端。`activity.payload.executionItem` 推送有 ID/revision 的安全摘要；`GET /api/v1/agent/tasks/{id}/execution-items` 用游标分页读取，`/{itemId}` 按需读取有界脱敏的输入和输出。同工具的独立调用不合并丢失结果；只在框架 callId 相同的再次派发上保留 retryOf。`completed` 仅表示该工具已返回，正式写入仍由审批与业务回执判定。缺少结束记录且原运行失租的调用显示结果待核实。

历史 activity 没有记录输入/结果的部分不补造；非文本返回不内联 SDK 对象或私有签名 URL，作品仍使用已有作品卡。工具输入最多4096 UTF-16单元、文本输出最多16384；说明正文按已有任务预算有界，截断可见。不会执行返回的 HTML 或把日志当成新指令。

## 图像反馈和审批状态

作品准备及 `inspect_document_artifact(view=preview,page=1)` 将当前账号的真实渲染 PNG 作为 AgentScope 图片块交给模型。服务器先核实附件归属、类型、字节数与租约；每批最多4页、合计8MiB，不向模型提供私有附件 URL。源码和摘要视图不重复读取图片。渲染成功与模型的视觉判断分别保留，模型仍须判断文字、背景、布局与连线是否合理。图片块可能随框架执行状态持久化，产品权威文件仍在私有对象存储；工具日志不内联 Base64。

正文已经展示原生 Mermaid 时，审批不重复显示作品缩略图、像素尺寸或成功校验说明；源码和实际错误仍可展开。隐藏重复缩略图仍保留附件加载检查，资源不可读时禁用确认并提供重试。文章放大查看器使用工作区 surface token，浅色为浅色画布，深色随主题切换。

`apply_document_candidate` 的执行项按相同 owner、task、goalRevision 与 callId 关联权威提案。未决为 `waiting_confirmation`；已应用且有正式回执才为 `completed`；拒绝、过期、取消、冲突分别保留实际提案状态；真实未知结果仍为 `unknown`。SSE、摘要、详情与刷新使用同一投影，审批卡变化会刷新已展开的执行记录。普通工具失租仍沿原有未知结果语义。

## 向用户确认（Human-in-the-Loop）

当关键信息缺失或存在多种合理方向且会明显改变结果时，Agent 可调用允许直达的 `ask_user` 工具（1~4 个结构化问题，支持单选/多选推荐项与补充文本；底层基于 AgentScope 2.0.5 原生 `ToolBase` 与 `ToolSuspendException("waiting_user_input")` 外部执行挂起）。工具先在 `agent_proposals` 中写入不可变 `kind=user_input`、`expires_at = 24h` 的提案再触发 `RequireExternalExecutionEvent`，随后引擎以 `ApprovalRequiredException` 干净暂停并进入 `WAITING_CONFIRMATION`（若持有 E2B 沙箱，保持最多 5 分钟 `idle` 热驻留）；执行项 `ask_user` 同理关联该提案，在未回复时投影为 `waiting_confirmation`（「等待用户回复」）。参数校验失败或超过任务提问上限时仅向模型返回 `ToolResultBlock.error` 而不挂起任务。

用户在对话内直接提交答案或选择「跳过，由助手决定」时，前端携带幂等 `operationId` 与提案 `digest` 调用 `POST /api/v1/agent/proposals/{id}/respond`（`user_input` 不可通过 `/confirm` 提交，但可通过 `/reject` 取消任务）。后端在同一会话锁和事务中校验必填、单选唯一性与自定义输入许可后保存 `response jsonb` 与 `user_input` 内部回执，重新排队唤醒任务，由 `ApprovalResumption` 将包含选中标签与补充文本的结构化 `ToolResultBlock` 回注到原挂起调用点并继续同一 ReAct 执行循环；此类问答提案不写入工作集产物列表，也不计入文档/收集写入完成证据。

真实推理模型曾将8192个输出 token 全部耗于推理而返回 `response.incomplete/max_output_tokens`。当前 Responses 策略改为16384输出 token、low 推理努力、总请求180秒（读写空闲90秒）；不完整终止仍拒绝执行残缺参数，不自动降级模型或 API，不自动重放工具。

会话首次读取期间展示加载状态；读取失败时保留已有消息，并在会话范围提供重新同步。切换账号或会话后，旧范围的快照与迟到操作提示不会覆盖当前视图。

任务通过 `deliveries[]` 记录逐项交付状态。已有回答和可打开的产物先显示，产物标明正式交付或草稿。任务暂停或结束后，交付提示列出确实未完成的必选项，并用可读文案说明已知原因。排队、运行和停止过程中，即使仍保留上一轮的交付评估，也由当前任务状态决定展示。待确认事项通过审批卡片处理。Web 和原生客户端根据任务快照及事件中的 `canResume` 显示「继续任务」。服务端受理时再次按当前目标修订和外部操作状态核验。主动停止后进入终态的任务已结束。需要核实外部结果时通过相关提案处理。内部原因编码和 `nextAction` 不进入提示文案。

若任务携带 `sourceRef`，对话与产物画布展示可点击的“正在修改/基于《标题》vN”引用徽标，并支持“修改这版”与“质量返工重写”（经 `targetRef` + `rework` 提交至 `/messages`）。

文章提案在对话中先显示摘要，通过“查看并确认”进入同一审阅区域；情境侧栏在原面板内切换，完整页使用右侧审阅面板。新建查看正文，修改可在正文与差异间切换；确认结果未知时保留原操作号，附件无法读取时阻止确认。附件可达探测读取首个数据块，不代表已核验完整文件，正式写入仍由服务端校验。

## 审批恢复与作品收口（2026-11-15）

当前模型工具 `apply_document_candidate(candidateRef)` 表达执行所引用的精确候选。AgentScope Java 2.0.5 在执行前通过原生 ASK 暂停；产品建立不可变提案，用户在界面确认后由正式业务事务完成保存。Harness 恢复原调用，TOOL 结果按同一 callId 返回权威 `status` 与完整 `receipt`；只有 `applied` 表示业务写入已经持久化。暂停期间没有“已保存”返回，发起调用本身也不构成批准。框架不重复执行业务写入，模型负责解释原调用的实际结果。

工具只保留这一执行语义，不再注册请求审批的旧名称或另加审批事实 SYSTEM 分支；动态业务回执仍是工具数据。产品权限、owner/设备校验、digest、baseRevision、正式事务及操作回执继续独立于框架状态。

作品按同一 owner、任务和目标修订收口。只有当前目标已有正式绑定作品且没有其他待处理作品时，历史上显式放弃的中间稿才不再单独阻塞。仅放弃不能完成目标；待核实、准备中、需修正、尚未绑定的就绪作品仍保留对应阻塞。对未绑定图稿最多给模型一次检查用途、绑定或显式放弃的反馈，不自动删除、批准或重派操作。这是技术状态检查，不等于证明自然语言目标中的每个独立作品诉求均已满足。

## 审批模式与 Bypass 免审批

系统仅提供两档审批模式：`default`（默认审批）与 `bypass`（Bypass 免审批），经 V26 增量迁移保存在账号设置（`agent_approval_settings`）、会话记录（`agent_conversations.approval_mode`）与任务冻结快照（`CapabilitySnapshot.approvalMode`）中：

- **默认继承与会话隔离**：新建会话默认继承账号当前的 `defaultMode`（支持创建时通过 `initialApprovalMode` 显式覆写），另开分支继承源会话的审批模式；账号默认设置变更只作用于之后新建的会话。
- **单会话切换与任务冻结**：在对话中通过 `PUT /api/v1/agent/conversations/{id}/approval-mode` 切换后立即广播 `approval_mode_changed` SSE 事件并更新后续入队消息的 `expectedApprovalMode` 校验基准（前后端不一致返回 `409 operation_conflict`）。任务（含定时调度投递的任务）在入队瞬间把会话模式冻结进 `CapabilitySnapshot`，运行中或恢复/引导期间始终沿用该冻结模式，不受后续会话切换影响。
- **Bypass 自动执行与保留边界**：当冻结任务模式为 `bypass` 时，以下已进入执行授权边界内的操作不经 ASK 暂停，仍生成不可变 `agent_proposals`（标记 `autoApproved: true`）并按既有 CAS/归属校验提交正式业务事务与 `OperationReceipt`：
  1. `prepare_document_create`、`prepare_document_edit`（含固定流程 `organize_capture` 与 `replace_article_diagram` 的最终候选）：直接写入知识库并生成完整回执；若保存时命中文档修订冲突则进入 `conflicted` 并以 `revision_conflict` 暂停任务。
  2. `create_capture_note`：跳过临时 `CaptureGrant` 授权要求，校验当前账号与有效设备会话后直接写入未发布收集条目。
  3. 已获显式连接/资源授权的 `prepare_connection_action`：以 `auto_approved` 标记创建 `mcp_action` 提案并在任务转入 `WAITING_CONFIRMATION` 时于同一状态转换内入队 `agent_external_operations` 异步派发；若结果未知（`unknown`）则停止继续派发并保留核实入口。
- **仍需用户决定的场景**：`ask_user`（关键信息澄清提问）、`request_mcp_access`（首次或扩权申请未授权的外部服务连接范围）、修订冲突及外部结果未知在 `bypass` 模式下依然暂停等待用户确认。

## 工具服务设置

### 文章分段编辑与超时恢复

跨章节修改使用同一套文章候选、审批和修订校验。每次提交一段时记录段序号、段名以及下一段，最后一段省略下一段。每次正式保存都会产生独立修订。待批准的候选可以继续核对，用户批准或 Bypass 写入成功后才计入已保存段数。任务同时修改多篇文章时，每篇独立计算下一段。

模型请求或网关超时时，Web 与原生客户端显示本次目标中可核实的保存次数、最近保存位置和已记录的下一段。继续操作沿用原任务与目标修订，编辑工具按原回执和文章当前版本核对后接着改。手工改过的正文仍按文章修订检查；已有的未决审批或结果不明的写入先行处理。

「设置 → 连接与授权」管理本人 Tavily/E2B 的启用状态、API Key 及 E2B 模板。Key不回显，只在输入表单/请求内存短暂持有；留空保留，清除需明确操作。未知保存沿原operation重试，修订冲突读取最新版后再单独确认。可用提示仅代表本地配置完整，不代表真实供应商连通性。任务绑定启动时的版本，停用后阻止新调用但允许清理旧沙箱。模型只使用个人页面配置，未配置时没有环境模型回退。

E2B 分组另提供「允许沙箱访问公网」（`allowInternet`）开关，默认关闭（离线隔离），Tavily 禁止开启。开启后在行内显示风险提示，服务端仅放开沙箱出网（如安装依赖或拉取公开数据），仍强制禁止公网入站（`allowPublicTraffic: false`）、启用 `secure: true`、不传递业务凭据，且 `E2bArtifactRenderer` 的图表与 HTML 视觉渲染始终强制离线。`GET /api/v1/agent/sandbox/capabilities` 返回 `internetEnabled` 反映当前生效状态；清除 E2B Key 时联动重置该开关。

「出站代理」（`outbound_proxy`）统一按账号控制非模型外部出站请求是否经由自托管 Cloudflare Worker（[ops/cf-proxy](../ops/cf-proxy/src/index.ts)）中继转发：开启且配置有效 HTTPS 地址与访问密钥后，技能导入（`/fetch`）与收集网页快照/封面图（`https://` via `/fetch`）、以及 E2B 运行面/控制面、Tavily 搜索/研究与非回环 `https://` MCP 远端调用（via `/proxy`，使用独立 `X-Proxy-Authorization` 代理头避免与上游 `Authorization` 冲突，并钉住代理域名 DNS 且不跟随代理跳转）均通过该出站代理转发；关闭则退回服务端直连。Gemini 服务商可以单独启用此代理。启用后，模型推理通过 Worker 的 `/proxy` 转发，代理故障时请求失败。Responses 模型与 R2/S3 读写走直连。


## Agent 结果与会话入口

文章保存成功后，以文章图标、实际标题和保存状态组成紧凑入口，点击标题打开回执对应的文章。“文章操作”菜单中的“查看本次变更”仍打开原审阅界面；关闭审阅后焦点返回菜单触发按钮。待确认、冲突与结果未知沿用各自的原有动作。

会话按本地日期分组：今天默认展开，其余默认折叠。进入会话时展开它所在的分组，手动折叠状态按 API origin 与用户隔离保存在本地；列表更新保持用户选择。搜索临时展开匹配分组，清空搜索后恢复此前状态。

回答由 Java Agent 的角色提示词约定：先说明用户目标的实际结果，内部引用、参数和回执字段留在执行详情；用户要求排查时提供相关证据。前端直接呈现模型回答。回收站从账户菜单进入，既有 `section=trash` 地址继续可用，设置分类列表不再重复提供入口。

## 产物画布与沙箱文章桥

完整页 `/agent` 打开会话时先显示对话。收到新文件时，顶栏更新数量，阅读区保持原有宽度。点击文件、审阅操作或顶栏的「产物」「审阅」「文件」入口后，桌面（≥1024px）打开可调宽的右侧工作台，窄屏打开独立面板。退出审阅后回到进入时的会话或工作台。

`WorkspacePane` 顶栏展示沙箱状态与离线/可联网徽标、多任务切换及三个视图：
- **产物**：顶部横滑切换工作区产物与待审文章提案，结合 `deliveries[]` 优先排列正式交付产物并标注版本号（`vN`）与 `草稿` 徽标（调试脚本折叠至「文件」）。支持 HTML 隔离预览/源码切换（复用 `HtmlPreview`：`sandbox="allow-scripts"`、`referrerPolicy="no-referrer"`，默认加载文件中引用的受支持 HTTPS 静态资源，可在预览内关闭）、PNG/JPEG/WebP/GIF 与通过 `<img>` 惰性渲染的 SVG 预览（不内联 DOM、支持缩放与浅/深/跟随主题底色及 SVG 源码）、Markdown 阅读/源码、CSV/TSV 有界表格（512 KiB / 200 行 / 50 列上限）与代码高亮（256 KiB 有界截断），超限或二进制文件提供下载原文件入口。底部操作条提供下载、复制、「修改这版 / 质量返工重写」（绑定版本化 `targetRef` + `rework` 回填至输入框）与「写入文章」（选择产物版本和文章目标，显式发送后生成待审草稿）。完整页的文章提案通过外部宿主内联审阅，保留原草稿保护、协调保存、外部写入锁与 `Escape` 焦点回归。
- **文件**：折叠展示本地上传文件、关联文章、收集卡片以及 `/outputs`、`/inputs`、工作区脚本与只读文件树（窄屏转为文件选择下拉）。
- **终端**：独立查看终端命令日志，呈现命令摘要、耗时与退出码语义徽标。

从产物创建文章草稿时，输入区显示文件及版本。向既有文章插入内容时，还需选择目标文章及其已保存修订。提交消息会冻结来源，模型可直接读取图片或文本摘录。新任务启动沙箱时，可以在输入目录读取原文件。草稿通过现有文章审批提交，确认后才写入。

Composer 支持 `+` 菜单与拖拽上传本地文件（单文件上限 6 MiB、每任务最多 5 个），直传私有资产并在草稿中保留待发送文件芯片，提交时写入 `executionInputs.inputAssetIds`；同时支持在输入区通过 `/` 选择最多 5 个标准 Agent Skills 挂载至 `skillIds`（均受 `frozenInput`、引导与固定工作流保护）。服务端将本地文件按清洗后的可读文件名投影至只读 `inputs/files/`（保留安全扩展名、重名消歧，拦截路径穿越及 `.env`/`.ssh` 等敏感名），关联文章同步提取内嵌 `assetImage` 至 `_assets/`；任务中途新读取的文章或收集卡片支持增量同步，模型也可显式调用 `sync_materials_to_sandbox` 刷新 `inputs/manifest.json`。

命令检查点与任务收尾自动扫描 `outputs/` 及工作区脚本（单文件上限 6 MiB、每任务最多 32 个），按 `sha256` 去重写入私有 S3 资产并推送 SSE `workspace_output` 与 `sandbox_command` 事件；模型也可调用 `publish_workspace_output(sandboxPath)` 将指定文件立即发布到右侧工作台。前端按需读取 `GET /api/v1/agent/tasks/{id}/workspace` 聚合输入、产物、文件树与命令日志。

沙箱与文章支持双向桥接：`prepare_document_artifact` 新增 `ArtifactKind.IMAGE`（仅接受 `sandboxPath`，经 `ImageIO` 校验像素与格式后入库私有资产并生成原生 `assetImage` 块），`mermaid`/`drawio`/`html` 同样支持经 `sandboxPath` 直接读取沙箱文件；当账号已配置 E2B 时，`kind=html` 会调用离线 Playwright（`render.cjs`）渲染有界 PNG 回传模型视觉自检。新建与编辑文章分别支持 `prepare_document_create(format=markdown, markdownSandboxPath=...)`（解析 `![alt](dontskb-artifact:<ref>)` 拼接原生块）与 `prepare_document_edit` 的 `insert_markdown_from_sandbox` 操作；所有正式文章写入仍必须经过不可变提案与用户确认，不绕过审批或 CAS。

任务正常结束或等待审批暂停时，后端将活动 E2B 实例转入 `idle` 热保活（最长 5 分钟，不超过原实例期限，仍受单账号唯一槽位约束）。同会话内且 `templateId`、`credentialVersion`、`allowInternet` 一致的后续任务直接复用远端实例免重建；切换会话、变更配置或超时则主动驱逐并由回收器清理。沙箱 `UserSkillRepository` 直接注入完整 `SKILL.md` 正文与目录提示，`TaskExecutionMiddleware` 在派发 `load_skill_through_path` 前预激活沙箱挂载；`execute` 默认 60s（上限 180s），超时按可恢复退出码 `124` 记录而非锁定未知命令；检查点经 `snapshot_if_changed.py` 按指纹条件打包并跨已终态命令复用物理归档。

前端工作台 E2E 位于 `apps/web/tests/e2e/redesign/agent-workspace.spec.ts`（全 Mock API，覆盖 1440px 分栏、富预览器、提案内联审阅、本地上传、暗色模式与 375px 抽屉）；需要 PostgreSQL/MinIO 容器的集成测试及需 `TEST_REAL_E2B=true` 的真实 E2B 远端验收需单独启动对应环境执行，详见[E2B 代码执行与可复用作品](../backend/docs/features/agent-sandbox.md)。

## 对话与文档中的富视觉表达

个人助手内置提示词（`personal-agent-v2.md` 与 `capabilities/document.md`）约定在对话回复及 `prepare_document_create` / `prepare_document_edit` 编写 Markdown 时保持克制：仅当结构化展示确实提升可读性时按需使用 `Mermaid` 代码块、GFM 表格、`> [!NOTE|TIP|WARNING]`（导入为原生 `callout` 块）以及严格合法 JSON 的 4 种受控 `dontskb-*` 代码块（`dontskb-chart`、`dontskb-metrics`、`dontskb-timeline`、`dontskb-tabs`，具体 schema 见[内容契约](content-contracts.md#受控可视化块与-github-提示块导入)）。

## 超时分层、热路径隔离与权威语义投影

- **分层递增超时护栏**：
  - **大模型调用**：`AgentModelGate`（4 槽）常规任务排队上限 `45s`；可配 `requestTimeoutSeconds` 为 `30..600s`（默认 `180s`）；`idleDeadline` 随配置缩放至 `min(requestDeadline, clamp(requestTimeoutSeconds, 90s, 240s))` 以兼容深度推理模型；Gemini HTTP 客户端将 `connectTimeout`（≤ `15s`）与 `writeTimeout`（≤ `30s`）与长读取解耦，避免网络黑洞长时间锁死门禁槽位。
  - **手动会话压缩**：内部门禁 `15s` + 模型上限 `min(72s, requestTimeoutSeconds)`（最坏 `87s`）< Spring `DeferredResult` `92s`（超时即 `future.cancel(true)` 防孤儿提交，含在途 `operationId` 去重与异步提交）< Cloudflare 100s 回源上限 < 客户端 `105s` 超时。
  - **沙箱与渲染**：主沙箱 `E2bSessionBridge` 使用 `readTimeout = 195s` / `callTimeout = 200s`（`SandboxSessionSpec` 上限 `210s`），完整覆盖 `execute` 命令上限 `180s`；离线图表渲染 `E2bArtifactRenderer` 保持紧凑 `35s` 命令 / `40s` read / `45s` call / `90s` 总 deadline。
  - **执行并发与租约容错**：`BoundedAgentIo` 采用无池化有界虚拟线程执行器（最大并发 `32`、队列 `256`）避免嵌套流饥饿；`AgentLeaseKeeper` 在 `30s` 租约与 `8s` 续租周期内允许最多 `2` 次连续瞬时异常重试（明确失租/撤销/预算耗尽立即中止）；`AgentEventsController` 建连仅单查事件、保证信号量许可零泄漏并记录异常日志。
- **热路径 SQL 与轻量事件**：心跳续租、工具启停与进度更新统一使用单表 `TaskMapper.findTaskMeta`（不再触发 20 表 `TASK_SELECT`），`progress()` 仅发射轻量 `ACTIVITY` 事件（`EventPayload.currentAction`）；领取任务冻结上下文使用批量 `latestStreamTexts` 消除 N+1；`AgentService.snapshot` 在 `REPEATABLE_READ` 只读事务内统一装配快照与实时 `contextUsage`。
- **服务端权威展示契约与统一防空转**：`AgentToolCatalog` 与 `TaskBlockerCatalog` 作为单一真相源，向 `AgentExecutionItem` 投影 `displayLabel`、`category`、`batchable`、`workspacePath`、`exitCode`，向 `AgentTask` 投影 `blockerMessage`，向 `AgentProposalDetail` 投影结构化 `mcpAction`，并在压缩事件 `EventPayload.contextUsage` 中随 SSE 推送最新上下文占用；`LoopProgressGuard` 统一覆盖 `ToolDispatcher` 与原生工具路径且对已派发工具零重复计数。
