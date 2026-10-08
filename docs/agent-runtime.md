# Agent 阅读、执行与追踪

正文仍以带版本的编辑器 JSON 为权威数据；Markdown 只是供模型阅读的投影。模型不直接保存 Markdown，也不绕过修订检查和提案审批。

## Pi Durable 会话

内置助手由固定版本 1.0.4 的 `pi-durable`、`pi-ai` 和 Chord 执行，直接采用官方 `Harness.open()` 与 Conversation/Submission/Task 契约，不保留旧 Harness 接口转换。一个 DontsKb 对话使用独立 Storage 上的 root Conversation；应用 Run ID 作为 Submission requestId，重复调用找回同一持久输入。用户停止显式取消会话；页面断开只停止观察。宿主关闭保留未结束的 Durable 工作。引擎支持同 requestId 重入，但应用目前不会自动接管旧 Run：租约丢失后 Run 标 interrupted、Task 标 blocked，用户点击继续创建新 Run 和新的 requestId；新 Run 准入前终止残留 live run。会话撤销（包括排队）把 Run 与 Task 同事务标 cancelled。

PostgreSQL 的 `agent_pi_durable_commits` 保存官方 StorageWrite 的原子提交日志，`agent_pi_durable_sessions` 保存版本、提交序号和持久 ID 分配。提交事务锁定权威 Run ownership/fencing 与存储头，校验租约和预期序号；数据库确认成功后才应用官方 `MemoryStorage.prepareCommit()` 的可见投影。日志保存 JSON 文本以无损保留 JavaScript 字符串，重新打开按顺序重建官方查询状态。恢复时间和内存随完整日志增长；当前未压缩日志或回收旧 checkpoint 字节，类型化查询仍遵守官方当前状态/终态语义。每次打开只记录一次固定字段数字观测：commits（提交数）、bytes（UTF-8 日志字节数）、durationMs（打开耗时）；不记录日志正文、身份或凭据。该观测不压缩日志，模型上下文摘要也不会缩小提交日志。未知提交结果使当前存储失效，必须重新打开。

用户已明确允许舍弃历史执行记录，`0020_pi_durable_storage` 删除旧 Pi 五张执行表；不转换旧 Session、lane、operation 或 checkpoint。迁移把旧 running/queued Run 标为 interrupted 并失效所有权，对应 active Task 标为 blocked。正式文档、Task 材料、建议稿和回执保留；waiting_confirmation Run 保留以继续审批。旧应用消息可供界面阅读，不作为新模型执行历史。旧 checkpoint 的运行字段、读写接口与实现已移除；`0024_remove_legacy_agent_checkpoints` 按用户授权删除不再使用的 `agent_checkpoints` / `agent_checkpoint_entries` 两张表及其旧执行数据，不转换到当前 Pi 日志。该迁移不删除当前会话、Run、消息、Task、材料、提案、回执或正式文档。

普通模型请求和原生摘要统一通过 Pi Models 连接，继续使用安全 provider fetch、动态密钥读取和预算预留；模型自动重试关闭。知识工具保持顺序执行，以应用 conversationId 和 Durable tool taskId 组成稳定 invocationId；读取类工具允许 safe 重放，写入工具保留稳定业务键和回执。正常结束前由 `GenerationTask.onYield` 检查当前目标版本、全部验收项、建议稿归属和正式回执，缺项最多追加两次具体反馈。固定 generation memo 保持重入决定与计数一致；已通过检查但恢复后的答案内容改变时，转入新 generation 重新检查。关键上下文、验收、预算或事件持久化失败必须使应用执行失败；验收钩子异常显式继续至待恢复边界，不能被 Pi 的报告回调吞掉后保存为未经检查的完成结果。

每个请求创建业务 Task；明确继续从该 Task 最新已结束 Run 创建新 Run，保留原目标、材料与累计用量，并获得新的单 Run 预算。官方 `watchEvents` 的会话快照和模型/工具事件投影为运行进度与步骤，复杂任务在助手面板显示清单、材料数量、验收反馈和继续入口。简单回答不显示空任务卡。

`define_task` 只能扩展既有验收范围和提高交付等级；它向模型发布固定的 delivery 枚举以及进展项 `id`、`label`、`status` 结构，`update_task_progress` 复用同一组状态。`submit_task_result` 绑定当前 goalRevision 和属于该 Task 的建议稿，验收项必须逐字归入 satisfied 或 unmet；修订冲突会返回期望值和提交值，漏项会返回当前验收项及缺失项。确认、拒绝、冲突与过期以及 Run 终态共用同一完成判定：目标版本、全部验收项、最终交付、建议稿归属与必要写入回执必须一致。正式修改只有在结果列出的每一份必要建议稿都有权威 applied receipt 时完成；旧 check 缺少最终交付标记时，仅从对应 Run 已持久的非空助手消息恢复该事实，仍检查当前目标版本和全部验收。待确认是中间状态：完整验收且必要建议稿待处理时允许尚无最终助手文本；审批后若仍缺最终交付，Task 保持 blocked，不能标 completed。Task.runId 在准入 continuation 的同一事务更新为最新 Run，原 requestMessageId 仍指向最初请求；旧 Run 的迟到结果不得覆盖继续中的最新 Run。

可信工作方法以版本化 `resources/skills/*/SKILL.md` 为单一来源，通过扩展提示区段发布名称、描述和版本，并由 `defineTool()` 注册的 `load_work_method` 按名读取正文。任务材料为 evidence/note/draft 追加版本：每任务最多 100 个版本、每份 64 KiB、总计 1 MiB；公共和控制快照只返回索引与大小，正文通过带会话授权的 task/artifact/revision 接口或 `read_task_artifact` 每页 12,000 字符读取。evidence 必须携带真实读取工具签发的 token。

审批操作身份由不可变 proposalId、digest 和确认/拒绝动作稳定派生，丢响应、刷新、重挂载后仍使用同一身份；已有 intent 通过公开 decisionOperationId 继续核实。服务端继续严格绑定身份、digest 与动作，结果未知时不可用拒绝绕开核实。

Pi watcher 在 submission 完成前转发真实可见文本；同一 batch 中的增量及 Pi 合并后的 block/message 快照先校准文本，再发 `text_delta: { text }`（追加）或 `text_replace: { text }`（完整替换）。新生成轮重置临时回答，补齐轮替换候选答案；不公开 thinking。`response_phase` 只表示实际 `generating`、最终核对 `checking`、收到反馈后 `repairing`，不代表任务验收完成。`assistant_message` 仅发布 `onYield/checkResult` 通过后的正式结果，结束时不再追加整段正文。

模型轮次和工具步骤携带 `turnIndex`。一次成功的工具调用轮结束时，`model_status` 保存该轮公开 text 为 `commentary`（最多 16,000 字符，超出标记 `commentaryTruncated`）；thinking、失败模型轮和最终候选/修复答案不进入过程说明。该字段沿用步骤持久投影，刷新后仍按轮次展示“可见说明 → 工具 → 最终回答”；候选回答仍可替换，正式消息仍有最终权威。

对话使用 BeUI 消息、输入、Activity、ToolResult、TaskList 与审批组件。工具按对应回复和模型轮次分组，默认折叠；动作、目标及结果优先展示，原始输入、模型诊断等单独折叠。执行状态不改变用户展开选择；主动展开暂停跟随底部，返回最新消息后继续跟随。任务计划只归入 Task 最新 Run 的回复，失败或未完成的恢复入口集中到该回复。桌面修改预览默认左侧对话、右侧预览，窄屏切换；历史抽屉保持对话、草稿及阅读位置。完整预览、媒体就绪、本地草稿保护与权威审批回执仍是应用修改的必要条件。

对话区域使用独立层叠上下文，模型选择器等内部控件不能绘制到历史抽屉上方。打开历史时保留对话 DOM 并设为 inert，焦点进入搜索框、模型候选层关闭；返回后恢复草稿和控件操作。

会话在创建时持久化 `purpose=chat|blog_metadata|capture_enrichment`，用途是展示分类，不承担工具权限。列表的可选 `group=chat|tasks` 在服务器分页前过滤；不传仍返回全部。历史默认进入「对话」，「功能任务」查看博客整理与收集处理。功能任务使用可读任务说明，生成中的协议文本不展示为回答；博客完成结果解析成标题、摘要、路径和标签，非法结果明确报错，原始请求与响应由用户主动展开。普通对话原样展示用户要求的 JSON。功能任务不使用普通聊天输入继续，停止和恢复入口保留，发布与采用仍回到原业务窗口确认。

Task 材料按 task/id/revision 通过公开 API 按需读取，版本切换取消旧请求，加载失败提供局部重试。收集 draft 材料按收集结果契约展示建议草稿，模型口头回答不替代材料或业务验收。`0025_agent_conversation_purpose` 为历史收集会话按业务绑定或受限 Run 回填；历史博客记录须匹配固定自动提示词、自动标题和附带草稿证据。原始记录保留，无法确认用途的记录仍为普通对话。

应用 snapshot 在同一数据库读快照内返回 `sequence`、`live` 和 `responsePhases`；按每 Run 最新替换及其后增量恢复活跃或当前页未落正式消息的正文，正式回答优先。停止/失败片段保留并标明未完成。消息分页附带本页 Run 的同类投影和读序列；客户端只合并非活跃历史正文，保持当前 SSE 游标。重连从 snapshot 的序列开始消费后续事件，过期响应不能覆盖更新正文/阶段。Task 的公开 `runId` 指向最新执行目标；继续仅使用该身份，缺失元数据先刷新。应用租约丢失仍中断旧 Run，手动继续创建新 Run；Pi partial 恢复不等于应用自动宿主接管。

## 阅读协议

附加上下文先转换为 Markdown，单条消息的正文提示预算为 18,000 字符。每个上下文带稳定的 `contextId`，明确标记截断；块标识提示最多保留 32 个，完整列表通过大纲读取。图片继续走原有图片输入通道。

| 工具 / 视图 | 用途 |
| --- | --- |
| `read_attached_context` | 读取当时附加的冻结正文、草稿或选区，不替换成当前服务器正文 |
| `read_document` | 读取当前保存的正文、标题和 revision |
| `view=markdown`（默认） | 分页阅读，每页最多 12,000 字符；长单块也可以继续读取 |
| `view=outline` | 获取块类型、稳定 blockId、父块及短预览 |
| `view=blocks` | 获取完整结构化子树，供精确修改；支持 blockId 定位 |

分页游标绑定内容、版本、视图和目标块。续读必须沿用参数，内容变化后重新开始。结构化块超过单页预算时返回 `result_too_large`，不会截断 JSON。Markdown 可能丢失编辑器专有属性，精确修改必须使用结构化视图；资源地址仅表达逻辑引用，不包含预签名或认证凭据。

工具失败返回安全的 `code`、`retryable` 和 `nextAction`。模型需要调整读取范围或参数，不应原样重试；未知异常不向模型暴露原始错误文本。

## 执行与修改

应用层统一维护版本化行为策略，Pi 负责执行。准备提案不要求用户额外说一次“改吧”；写入仍只发生在用户批准不可变预览之后。提案范围以用户请求为限，摘要默认回复在会话中，不能自动插入正文。

写入工具只接受意图和稳定目标，不接受序列化的写入请求信封。`prepare_change` 提交 `documentId`、`baseRevision`、`summary` 和一组 `edits`；`prepare_page_operation` 按 `action` 提交页面创建、移动、回收和恢复所需字段。`edits` 覆盖插入、替换内容块、替换文字、删除、移动、修改属性、替换图片和替换图表八种意图，定位使用既有 blockId、锚点或可核对的原文片段。单块操作统一使用 `blockId`，只有一次删除或移动多个块时使用 `blockIds`；Agent 边界会把单块删除、移动归一化为底层批量操作。正文和表格等普通内容优先使用 Markdown 片段，结构化块只用于 Markdown 表达不了的编辑器专有节点；新内容的节点 ID 由应用分配，模型不手写 blockId。Markdown 片段经既有校验、投影和写入边界转换，不构成第二套内容格式。

参数错误统一返回 `invalid_arguments` 及具体字段路径；内容校验失败返回 `content_invalid` 和有界的问题列表；文字替换匹配到多个位置时返回 `ambiguous_target` 与候选目标。模型据此自行修正，不把内部参数错误转交给用户排查。

相同参数再次得到相同错误码时，第二次即标记为不可重试，并要求模型停止重试、如实说明未完成的部分。守卫按运行独立计数，上一次运行的失败不会预先阻止本次相同调用。

历史窗口由 Pi Durable 原生 compaction 管理，完整 entry 仍保存在执行存储。`GenerationTask.beforeRequest` 在每次模型请求前重新投影当前 Task 目标、验收、进展和材料索引；私有图片只进入本次请求，不写进执行日志。模型按需分页读回材料正文，因此摘要不会把业务目标或材料入口变成唯一副本。已无消费者的旧自定义上下文裁剪实现已移除。

当前运行预算仍为 12 次模型调用、32 次工具调用。策略用于引导模型，不能保证每个模型完全遵循；修订、资源归属和事务一致性由应用写入边界强制保证。

## 追踪

执行与审批分别建立 trace，通过相同 session 和 `dontskb.source.trace.id` 关联，避免把人工等待算作模型执行时间。Harness 的模型与工具事件映射为当前 Run 下的步骤，传播 trace name、session、runId、环境和版本，工具保留 toolCallId 与 Pi 轮次序号。根成功在业务事务提交后记录，待确认、拒绝和主动停止不是故障，超时和持久化失败分别标识。

运行结果由本次运行自身的步骤推导，写入 `dontskb.run.outcome`：`answered`、`answered_with_failed_steps`（执行已结束但有步骤失败）或 `waiting_confirmation`。“执行结束”不等于“用户请求已完成”，该属性用于区分二者；已确认写入属于审批 trace，不由运行 trace 断言。失败步骤同时写入 `dontskb.error.*` 事实（问题数量与错误码、期望与实际修订号、重复失败次数），即使关闭内容记录也存在。

设置 → 观测中的“记录输入输出”默认关闭。关闭时只记录关联、来源 ID/revision、读取视图、大小、状态与用量；开启后上传经过筛选的文字输入输出，可能包含用户问题与文章片段。每个输入或输出最多 16 KiB，单次运行的正文捕获预算为 128 KiB，其中根请求预留 32 KiB、步骤共享 96 KiB；失败与冲突步骤改用独立的 32 KiB 诊断预算，大体积模型输入无法挤占失败证据。模型请求的观测输入始终只是请求形状（消息数、工具数、系统提示与上下文字符数、最近一条消息的角色与工具名），即使开启内容记录也不上传完整历史或系统提示。记录包含原始/采集字节数与截断标识，不能据此完整重放模型请求。认证字段、签名地址参数、图片字节、隐藏推理和原始异常不会作为内容上传；正文中的任意敏感文字不能保证自动识别。

助手执行详情按轮次归并步骤；高级诊断提供请求、提案和审批追踪 ID。设置页的无正文诊断走相同 OTel exporter，返回 traceId 供云端查找；本地接受不等于云端已经收到。删除知识库会话不会同步删除 Langfuse 云端记录。

- `AGENT_ENVIRONMENT`：本地默认 `NODE_ENV` 或 `development`，Compose 默认 `production`；诊断环境应显式设为 `development` 或 `test`。
- `APP_RELEASE`：可填写构建版本或提交 SHA，未提供时为 `unknown`。发布脚本自动注入本次部署的提交 SHA。
- 新运行的 `inputTokens` 包含全部输入，`cacheReadTokens`、`cacheWriteTokens` 是其中的缓存部分，不可再次相加。Langfuse 将未缓存输入、缓存读取、缓存创建分列，输出包含供应商报告的推理 Token。
- 未配置供应商模型价格时，不能把空费用或界面显示的零视为免费。

旧运行的历史用量不会重写。验证改动应使用隔离数据库和测试内容，比较运行结果、工具失败、读取体积和缓存用量，不能只依赖单条生产 trace。


## 提案与引用上下文

发送消息的可选 `refineProposalId` 只接受当前会话内可继续调整的内容提案。服务端在同一会话写入事务内关闭旧的确认等待并创建新运行，将上一版不可变预览的 `proposalId` 引用作为上下文持久化，正文通过 `read_proposal` 按页读取，避免重复存储和占用用户附件预算。这个上下文标识由服务端赋值，不允许客户端伪造，也不作为模型可填写的参数。模型读取建议稿时使用 `read_proposal`；`prepare_change` 的 `edits` 相对该快照编写，`baseRevision` 使用快照的提案修订号，应用自动保留既有操作。提案绑定属于应用状态，模型不构造也不传递提案标识。绑定提案属于另一篇文章或是页面操作提案时直接拒绝；已应用、已过期或快照不可用时不是合法细化基线，此时基于正式文章和当前 revision 生成新提案，并在结果中返回权威的提案状态。合并操作仍通过既有预览、内容校验、修订和幂等写入边界，不能绕过人工确认。操作条数和请求大小沿用现有上限，连续迭代达到上限需重新基于正式文章生成提案。

`cite_document_block` 使用保存的正文投影核对摘录；引用对象包含稳定的引用标识、文章与区块、修订号、标题、原文片段和站内定位 URL。`read_document_relations` 提供只读关系上下文。两者均通过现有知识应用服务检查工作区访问，不引入额外索引或权限路径。

进入应用工具执行后的参数与业务校验失败会投影为统一错误并参与重复失败统计；Pi 在工具执行前拒绝的 schema 错误由 Harness 自身返回。执行详情依据本次步骤显示失败数量，并提示后续可能已修复；该提示不取代提案确认状态或写入回执。

## 控制状态、历史分页与关闭

运行控制按活跃/排队/未决工作或指定 run、task、proposal、clientOperationId 读取并锁定，不加载无关历史运行及 timeline。预算预留只读取当前运行和任务。旧未决提案、幂等重放和任务显式引用的旧回执仍能定向取回；消息及其附件引用保留原有生命周期。

会话快照返回最近 30 条消息对应的运行、提案、任务和材料，再合并所有仍待处理工作。更早消息通过游标加载；消息页除 `items,nextCursor` 外同时返回 `runs,proposals,tasks,artifacts`，公开投影隐藏租约、供应商绑定与内部审批请求。Web 保留已加载历史，材料按 taskId、id、revision 合并，不覆盖同一材料的旧版本。

API 关闭时先拒绝新运行、续跑和提案审批，停止队列出队，再取消运行并等待已准入事务、审批及运行收尾；等待上限 10 秒，之后才进入观察器与数据库关闭阶段。不响应取消的提供方可能超时，遗留运行由租约恢复机制处理；关闭期间不会启动下一条排队运行。

## 收集卡片自动处理

收集模块复用 `AgentNetwork.extract`、`AgentConversationService` 和 `AgentService`，没有独立模型循环。服务器内部 `sendCaptureEnrichment` 创建带 `toolScope=capture_enrichment` 的持久 Run；客户端消息契约无法指定范围，续跑保留范围。仅开放附带材料分页读取、Task 定义/进度/产物/结果工具，不开放知识库读取、联网搜索和正式页面写入。每个此类 Run 最多 6 次模型请求、16 次工具调用，仍受原有 5 分钟超时、认证会话和租约栅栏限制。

冻结的原始输入和提取正文采用 draft contexts，长材料使用 `read_attached_context` 分页；AI 交付在本任务的 `kind=draft` 产物中，内容必须符合收集结果 JSON schema。聊天结束、其他任务材料、缺失/无效 draft 都不算处理成功。队列记录持久化 conversation/run/task 绑定与独立处理操作号，丢失绑定时找回原操作；中断经用户重试续跑，完成任务没有有效结果则新建一个受限处理任务。正文独立保存，模型失败不丢正文，结果不直接写正式页面。
