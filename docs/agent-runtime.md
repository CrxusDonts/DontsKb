# Agent 阅读、执行与追踪

正文仍以带版本的编辑器 JSON 为权威数据；Markdown 只是供模型阅读的投影。模型不直接保存 Markdown，也不绕过修订检查和提案审批。

## AgentHarness 会话

内置助手的新请求由 Pi 0.85.1 的 `AgentHarness` 执行。一个 DontsKb 对话对应一个 Pi Session，当前只使用 `main` lane；应用 Run ID 同时作为 Pi operationId，因此 HTTP 响应丢失或进程中断后可以查询同一 operation 并继续驱动。用户停止会请求取消当前 Pi operation，页面断开只停止观察。

Pi Session 通过官方 typed Write 原子写入 `agent_pi_entries`、`agent_pi_values`、`agent_pi_list_elements` 与 `agent_pi_usage`，`agent_pi_sessions` 只保存版本、序号和统计。提交事务同时锁定权威 Run ownership/fencing；分支查询在 PostgreSQL 父链上有界执行，摘要后的常用 newest-first 查询会在最近 compaction 处停止。记录固定 `piVersion` 和 `storageVersion`，版本不匹配时拒绝写入。旧的 Agent checkpoint 不导入、不读取、不双写；旧消息继续用于界面历史，已有提案和确认回执仍由业务表负责。

普通模型请求、重试和原生摘要统一通过 Pi Models 连接，并继续使用 DontsKb 的安全 provider fetch 与动态密钥读取。知识工具通过 Harness 的 invocationId 获得稳定恢复身份；读取类工具允许安全重放，建议稿和材料写入使用该身份生成稳定业务键。正常结束前由 `before_run_end` 按 Task 的当前目标版本、全部验收项、建议稿归属和正式回执检查结果，缺少结果时最多追加两次具体反馈；同一持久边界重入返回同一决定且不重复计数。

每个请求创建 Task；明确继续从该 Task 最新已结束 Run 创建新 Run，保留原目标、材料与累计用量，并获得新的单 Run 预算。`lane.watch` 的官方快照经过公共 DTO 投影为运行进度，复杂任务在助手面板显示清单、材料数量、验收反馈和继续入口。简单回答不显示空任务卡。

`define_task` 只能扩展既有验收范围和提高交付等级；它向模型发布固定的 delivery 枚举以及进展项 `id`、`label`、`status` 结构，`update_task_progress` 复用同一组状态。`submit_task_result` 绑定当前 goalRevision 和属于该 Task 的建议稿，验收项必须逐字归入 satisfied 或 unmet；修订冲突会返回期望值和提交值，漏项会返回当前验收项及缺失项。确认、拒绝、冲突与过期会重算 Task 状态，正式修改只有在结果列出的每一份必要建议稿都有权威 applied receipt 时完成。

可信工作方法以版本化 `resources/skills/*/SKILL.md` 为单一来源，通过 Harness `resources.skills` 发布，并由 `load_work_method` 按注册名读取。任务材料为 evidence/note/draft 追加版本：每任务最多 100 个版本、每份 64 KiB、总计 1 MiB；公共和控制快照只返回索引与大小，正文通过带会话授权的 task/artifact/revision 接口或 `read_task_artifact` 每页 12,000 字符读取。evidence 必须携带真实读取工具签发的 token。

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

历史窗口由 Pi 原生 compaction 管理，完整 entry 仍保存在 Session。`transform_context` 在每次模型请求前重新投影当前 Task 目标、验收、进展和材料索引；模型按需分页读回材料正文，因此摘要不会把业务目标或材料入口变成唯一副本。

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
