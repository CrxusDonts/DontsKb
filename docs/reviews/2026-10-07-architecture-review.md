# DontsKb 代码架构与技术债审查

整改进展与实际验收见[架构技术债整改记录](2026-10-07-architecture-remediation.md)；下文保留原始诊断。

审查日期：2026 年 10 月 7 日。起始代码基点：`8b1d333b`；交付时 HEAD 为 `a33bbc7b`，新增提交仅涉及页面详情布局和相应测试/指南，未改变下述问题路径。范围覆盖 API 模块与数据生命周期、Web 编辑和保存、Agent 与 Pi Durable、博客公开读取、共享包、SDK、CLI、扩展、桌面平台边界及部署验证入口。此次只增加审查报告，没有实施业务修复、提交、推送或部署。

总体架构适合当前产品：模块化单体、版本化正文、集中写入和公开 API 的方向合理。近期技术债主要集中在跨请求恢复、状态所有权和长流程编排。目录分层已经有约束，但几个功能仍各自维护操作身份、回执和完成状态，导致正常路径通过测试，异常路径却相互矛盾。建议先修复数据保护和恢复缺陷，再逐步收束这些职责；暂没有支持整体重写或拆微服务的证据。

## 优先处理的问题

P1 表示应优先修复的数据保护、关键恢复或完成状态问题。P2 表示明确缺陷或有具体触发条件的规模风险。P3 表示可计划清理的旧接口。规模风险不代表已观察到生产故障。

| 编号 | 优先级 | 问题 | 主要影响 |
| --- | --- | --- | --- |
| R01 | P1 | 多标签页覆盖同一草稿，保护状态未失效 | 尚未同步的正文可能丢失 |
| R02 | P1 | Agent 审批重试更换操作 ID | 未知写入结果无法核实，建议稿卡住 |
| R03 | P1 | Task 完成状态有两套验收规则 | 未满足验收项仍显示完成 |
| R04 | P2 | Run 恢复没有同步无建议稿 Task | 运行已中断，任务仍显示 active |
| R05 | P2 | 新建页面和冲突副本漏用幂等契约 | 重试可能产生重复页面 |
| R06 | P2 | multipart 上传没有持久化 pending 登记 | 落库失败遗留不可发现的对象 |
| R07 | P2 | 直传完成和清理在数据库事务中访问 S3 | 慢外部请求占据连接和行锁 |
| R08 | P2 | 博客管理列表静默截断 1000 篇 | 部分公开文章失去管理入口 |
| R09 | P2 | 每处反向链接重复传输整篇正文 | 数据量随引用次数乘正文大小增长 |
| R10 | P2 | 搜索同步排空旧 hostname 回填 | 第一次搜索承担全部历史迁移成本 |
| R11 | P2 | 博客聚合入口串行获取全部文章 | 单次访问放大为大量 API 请求 |
| R12 | P2 | Agent 从零重放历史流到 live 回复 | 旧答案出现在最新消息尾部 |
| R13 | P3 | 无运行消费者的旧 checkpoint 接口仍保留 | 恢复边界和存储职责继续混淆 |

### R01 多标签页草稿与保护状态不一致

[draft-store.ts](../../apps/web/src/features/documents/editing/draft-store.ts#L47) 以 `documentId` 作为唯一主键，`put` 在第 80 行覆盖该文档现有草稿。草稿没有编辑会话身份，也没有防止另一个标签页覆盖的 CAS 或写入所有权。两个标签页离线编辑同一文档时，后写者覆盖先写者的唯一持久副本。

[save-controller.ts](../../apps/web/src/features/documents/editing/save-controller.ts#L97) 的离开保护只看内存中的 `draftProtected`，无法感知另一标签页覆盖；[document-departure.ts](../../apps/web/src/features/documents/editing/document-departure.ts#L60) 因此允许先写者直接离开。当前代码和共享内存草稿仓库复现：A 状态为 `offline`，`hasUnprotectedChanges=false`，唯一草稿内容为 B。A 关闭或离开后，其尚未同步内容没有可恢复副本。[保留冲突副本](../../apps/web/src/features/documents/editing/use-document-editing-session.ts#L401) 在没有 `revisionConflictDraft` 时也读取共享槽，可能复制另一个会话的正文。

另一个同源缺陷在自动保存的 [rebase false 分支](../../apps/web/src/features/documents/editing/save-controller.ts#L348)：它只改成 `storage-error`，不清除 `draftProtected/persisted`。模拟另一会话清理新草稿后，输出为 `storage-error`、`hasUnprotectedChanges=false`、持久草稿为空；[retryDraftStorage](../../apps/web/src/features/documents/editing/save-controller.ts#L155) 因保护标志仍为 true 而直接返回。这个分支本身为 P2；与共享草稿竞争结合时加重数据丢失风险。同文件第 230 行的 metadata revision 路径已经正确使保护失效，两处应统一。

建议按编辑会话保留独立草稿，或者建立明确的文档编辑所有权并保留竞争快照。所有 rebase/写入失败统一使保护状态失效，冲突副本使用当前会话的权威编辑快照。验收需要真实浏览器中两个标签页和 IndexedDB，覆盖离线、关闭、导航、同时确认保存及副本保留；本次复现使用内存替身，没有做浏览器事件顺序验收。

### R02 Agent 审批缺少稳定操作身份

[use-agent-conversation.ts](https://github.com/CrxusDonts/DontsKb/blob/4075439f88946ee4a5e62ddf1f5406e5d568406f/apps/web/src/features/agent/use-agent-conversation.ts#L237) 的 `decide` 每次生成新的 `clientOperationId`。[agent-proposal-service.ts](https://github.com/CrxusDonts/DontsKb/blob/4075439f88946ee4a5e62ddf1f5406e5d568406f/apps/api/src/modules/agent/application/agent-proposal-service.ts#L63) 首次审批将该 ID 和请求 hash 持久绑定到 proposal，后续必须匹配才能重放或核实。前端 [verifyReceipt](https://github.com/CrxusDonts/DontsKb/blob/4075439f88946ee4a5e62ddf1f5406e5d568406f/apps/web/src/features/agent/agent-panel.tsx#L505) 再调用 `decide`，恰好破坏后端的恢复契约。

触发条件是审批 intent 已落库，而正文写入或回执确认发生异常，proposal 留在 `executing`。用户点击核实结果会得到操作身份冲突；GET 只能查看状态，不能完成该 intent。若服务端已把 proposal 标为 applied，刷新可以解除锁，所以并非每次丢响应都会卡住。

建议首次确认冻结 proposal/digest/action/operation ID，所有核实重用同一请求，并提供刷新或面板重挂载后的恢复办法。现有公共 proposal 隐藏 decision ID，恢复设计应显式处理这一契约，不能仅增加组件局部 ref。测试需连接真实前端请求逻辑与后端幂等行为，覆盖写入前失败、写入后回执失败和重挂载；现有后端测试重用原 ID 或省略 ID，前端 mock 没有执行该拒绝规则。

### R03 Task 完成投影绕过验收项

[agent-task-completion.ts](https://github.com/CrxusDonts/DontsKb/blob/4075439f88946ee4a5e62ddf1f5406e5d568406f/apps/api/src/modules/agent/application/agent-task-completion.ts#L7) 的 `projectAgentTaskProposalStatus` 只根据同目标版本结果中的 proposal 状态推导 completed，没有检查 `unmetCriteria`、验收项是否全部分类及最终交付。第 59 行的 `checkAgentTaskBoundary` 则执行这些检查。

同一输入已用当前纯函数复现：任务仍有 `unmetCriteria=['must finish A']`，必要建议稿均 applied 且有回执，boundary 返回 `repair`，proposal 投影却把 blocked Task 改成 completed。投影不仅用于审批；[snapshot 的 recover](https://github.com/CrxusDonts/DontsKb/blob/4075439f88946ee4a5e62ddf1f5406e5d568406f/apps/api/src/modules/agent/application/agent-service.ts#L166) 也会对 Run 执行它。因此它可能把修复次数耗尽的任务或失败任务重新标为完成。

建议完成条件只有一个权威实现。审批只更新相关事实，再依照当前目标、完整验收和回执计算状态；不要把已应用建议稿等同于整个任务完成。测试需要同一输入对运行结束、审批、snapshot/recovery 得出一致结论。

### R04 Run 恢复没有同步 Task 状态

[agent-service.ts](https://github.com/CrxusDonts/DontsKb/blob/4075439f88946ee4a5e62ddf1f5406e5d568406f/apps/api/src/modules/agent/application/agent-service.ts#L129) 把租约过期 Run 标为 interrupted，把已撤销会话的活跃 Run 标为 cancelled，但没有对应 Task 状态变更。随后调用的 [proposal 状态投影](https://github.com/CrxusDonts/DontsKb/blob/4075439f88946ee4a5e62ddf1f5406e5d568406f/apps/api/src/modules/agent/application/agent-task-completion.ts#L13) 在没有必要 proposal ID 时直接返回。

普通回答或尚未生成建议稿的结构化任务因此可能出现 Run 已结束、Task 仍 active 的矛盾。建议统一 Run/Task 终态转换，覆盖宿主丢失、排队期间撤销和无建议稿失败，显式决定 blocked/cancelled 状态及继续入口。本项来自确定代码路径审查，未做进程重启端到端复现。

### R05 页面创建与后续步骤共用失败语义

[use-create-page.ts](../../apps/web/src/features/documents/creation/use-create-page.ts#L20) 新建页面不传已支持的 `operationId`，创建和导航共处一次 try/catch；第 58 行把两者失败都提示为创建失败。[保留冲突副本](../../apps/web/src/features/documents/editing/use-document-editing-session.ts#L405) 同样不传 operation ID，并把创建后的本地草稿清理失败当作副本创建失败。

服务器写入成功但响应丢失、导航失败，或者副本已创建而本地清理失败时，再试会创建新页面。建议冻结完整创建请求与 ID，保留已确认回执，把创建、导航和清理分开重试。可参考现有导入对 `confirmedImport` 的处理；导入目前正确区分未知结果，不自动重放，缺少持久化导入回执属于后续协议能力，不是静默重试缺陷。

### R06 multipart 上传失败遗留对象

[asset-service.ts](https://github.com/CrxusDonts/DontsKb/blob/4075439f88946ee4a5e62ddf1f5406e5d568406f/apps/api/src/modules/assets/application/asset-service.ts#L71) 先写对象，再保存 assets 元数据，中间没有 pending 记录。数据库失败或进程在两步间退出后，对象既不在 `assets`，也不在 `asset_uploads`，现有两个清理流程无法枚举它。

当前代码的内存故障注入结果为 `remainingObjects=1, cleanupCalls=0`。用户重试生成新 UUID，旧字节继续占用 local/S3 空间。这不同于有 assets 行的未引用附件，后者已有正常清理机制。

建议服务器上传也使用持久化 pending 登记，完成后激活；补偿删除负责即时失败，登记负责进程中断后的可恢复清理。不能只增加 catch/remove 就宣称崩溃恢复完整。

### R07 直传生命周期在锁内访问对象存储

[drizzle-asset-upload-repository.ts](https://github.com/CrxusDonts/DontsKb/blob/4075439f88946ee4a5e62ddf1f5406e5d568406f/apps/api/src/modules/assets/infrastructure/drizzle-asset-upload-repository.ts#L16) 在行锁事务中调用 activate；[activate](https://github.com/CrxusDonts/DontsKb/blob/4075439f88946ee4a5e62ddf1f5406e5d568406f/apps/api/src/modules/assets/application/asset-service.ts#L139) 执行 S3 HEAD 和完整 GET。S3 请求各自允许 30 秒，慢请求会长时间占据数据库连接和申请行锁。

同仓库第 60 行的过期清理一次锁最多 100 条申请，再串行调用外部 DELETE。每次删除若缓慢但成功，整批事务可能持续数十分钟；任意一条异常也使此前数据库删除回滚，形成已删对象但待清理行仍在的重试状态。

建议短事务领取持久租约或 cleaning 状态，事务外访问对象，最后短事务核实所有权并完成。必须保留 complete/cleanup 互斥、签名过期宽限和不可变字节检查；不能简单移出网络调用。active 附件清理已有标记提交后再删除的模式，可统一生命周期原则。

### R08 博客管理列表把截断结果当作完整集合

[drizzle-publishing-store.ts](https://github.com/CrxusDonts/DontsKb/blob/4075439f88946ee4a5e62ddf1f5406e5d568406f/apps/api/src/modules/publishing/infrastructure/drizzle-publishing-store.ts#L206) 管理列表固定按 UUID 排序并 limit 1000；管理 HTTP 返回普通数组，没有 total、cursor 或截断标识，公开列表不受此限制。

文章超过 1000 后，UUID 排序后的一部分文章从文章管理和标签管理消失，但仍可公开访问。来源文档已经删除的文章尤其难以找到撤回入口。标签计数和批量修改也只看到部分集合。

建议管理列表分页，并为标签管理提供完整关联计数和分页定位。单次标签变更最多 1000 篇可以保留，不能用它代替列表完整性。

### R09 反向链接按每处引用重复读取完整正文

[drizzle-document-link-repository.ts](https://github.com/CrxusDonts/DontsKb/blob/4075439f88946ee4a5e62ddf1f5406e5d568406f/apps/api/src/modules/knowledge/infrastructure/drizzle-document-link-repository.ts#L17) 每条引用 join 的结果包含完整 sourceContent。同一 1 MiB 来源文章有 100 处引用时，结果中的正文量可接近 100 MiB。第 37 行的 Map 只减少解析次数，不能减少数据库传输和驱动构造结果的内存。最终每处摘录最多 240 字符。

建议读取现有 `document_search.blocks` 投影中的摘录，或先查询引用关系，再按唯一来源文档各读一次。保留分组、每处出现和目标块定位，不能通过只返回一条引用掩盖问题。

### R10 搜索请求同步执行全部旧数据回填

[postgres-search-adapter.ts](https://github.com/CrxusDonts/DontsKb/blob/4075439f88946ee4a5e62ddf1f5406e5d568406f/apps/api/src/modules/search/infrastructure/postgres-search-adapter.ts#L241) 在混合搜索前等待 hostname 回填。[capture-source-hostname-projection.ts](https://github.com/CrxusDonts/DontsKb/blob/4075439f88946ee4a5e62ddf1f5406e5d568406f/apps/api/src/modules/search/infrastructure/capture-source-hostname-projection.ts#L15) 虽然每事务只更新 100 条，但无限循环到整个工作区处理完毕；请求级没有总行数、时间预算或取消边界。

大量旧卡片工作区的第一次搜索会承担所有迁移事务，多次同时搜索还会等待相同行锁。这是明确的规模风险，不是已测量的当前生产延迟。

建议由显式可恢复迁移任务完成回填，并记录完成状态；搜索只负责有界读取。迁移期间若允许后台分批，应明确 hostname 搜索的完整性语义，不能悄悄返回不完整结果。迁移验证通过后再删除热路径兼容入口。

### R11 博客聚合读取放大单次请求

[apps/blog/src/lib/api.ts](https://github.com/CrxusDonts/DontsKb/blob/dd4c3b1f6fa632d604ec78d19349460cdf1a3838/apps/blog/src/lib/api.ts#L76) 的 allPosts 每页 20 条，串行获取全部文章，被归档、RSS、sitemap 共用。上限 10000 篇仍允许一次入口请求产生 500 次内部请求；每次有独立 6 秒 timeout，没有整条链的截止时间。超过 10000 篇直接使三个入口返回 503。

列表 offset 分页也没有跨页一致的快照；发布状态在读取途中变化时可能重复或遗漏文章。当前统一 no-store 有撤回及时生效的明确目的，不能通过永久缓存解决。

建议为归档采用分页；RSS 限定近期条数；sitemap 使用专门的有界批量读或分页索引，并统一请求总预算。若引入缓存，需要有发布/撤回版本驱动的失效机制。

### R12 Agent 历史流绕过分页窗口

[use-agent-conversation.ts](https://github.com/CrxusDonts/DontsKb/blob/4075439f88946ee4a5e62ddf1f5406e5d568406f/apps/web/src/features/agent/use-agent-conversation.ts#L158) 初始化 SSE 游标为 0，首次 refresh 不采用权威 snapshot.sequence，随后仍请求 `events?after=0`。第 192 行将历史 text_delta 无条件写入 live；refresh 只清除当前消息窗口中已有 assistant 的 Run。[agent-panel.ts](https://github.com/CrxusDonts/DontsKb/blob/4075439f88946ee4a5e62ddf1f5406e5d568406f/apps/web/src/features/agent/agent-panel.tsx#L204) 则把不在窗口中的 live 答案追加到消息尾部。

临时 hook 故障注入已复现：快照 sequence 为 100，旧事件 sequence 为 2，历史 Run 不在最近消息窗口；旧答案仍进入 live，再次 refresh 后仍保留。长对话中尚在事件保留期的旧回答会绕过历史分页，被误展示为尾部回复。测试使用模拟 HTTP 和真实 hook，没有连接服务。

建议初始观察与重连明确对齐快照和事件游标，live 只接受尚未被快照吸收的有效事件。还需补偿活跃 Run 已生成但尚未持久化最终消息的文本，不能只把游标赋成快照序号就漏掉正在生成的回答。

### R13 旧 checkpoint 接口没有运行消费者

[AgentStore](https://github.com/CrxusDonts/DontsKb/blob/4075439f88946ee4a5e62ddf1f5406e5d568406f/apps/api/src/modules/agent/application/agent-store.ts#L49) 仍要求 saveCheckpoint/loadCheckpoint；[DrizzleAgentStore](https://github.com/CrxusDonts/DontsKb/blob/4075439f88946ee4a5e62ddf1f5406e5d568406f/apps/api/src/modules/agent/infrastructure/drizzle-agent-store.ts#L558) 还维护递归链、哈希复用和旧两张表，AgentState 仍携带 checkpoints。当前源码没有调用这两个方法，相关测试明确断言新引擎不调用它们。

这是运行接口残留，不是新旧 checkpoint 正在双写。建议移除无消费者的抽象方法、运行实现和状态字段，调整仅服务旧接口的测试。数据库历史表是否保留或归档是独立数据决策，不应为清理接口擅自删除历史，也不应重写已应用迁移。

## 需要收束的架构职责

**操作身份和回执策略没有贯穿所有入口。** 正文变更、CLI、收集和发布已经有稳定业务键与未知结果恢复；普通页面创建和 Agent 审批前端却分别缺一环。应统一“冻结输入和身份 → 发送 → 核实回执 → 更新本地状态”的约束和错误分类，具体业务仍保留自己的事务规则，不建立包揽全部领域的通用操作框架。

**编辑会话的编排职责过多。** useDocumentEditingSession 管理编辑快照、草稿恢复、冲突对比/副本、历史恢复、Agent 写入、移动/删除、缓存和离开保护。建议沿现有 SaveController 的唯一顺序边界提取草稿恢复和有回执的页面操作。判断依据是 R01/R05 已有状态和失败语义分歧，不是文件行数。

**Pi 适配器仍有完整日志重放成本。** [PiPostgresStorage.open](https://github.com/CrxusDonts/DontsKb/blob/4075439f88946ee4a5e62ddf1f5406e5d568406f/apps/api/src/modules/agent/infrastructure/pi-postgres-storage.ts#L76) 在锁定存储头的事务中读取全部提交，再解析并重建 MemoryStorage。每个新 Run 重新打开会话时都承担累计日志成本；模型上下文压缩不会自动缩小这份日志。当前文档已诚实记录这一限制。后续应量测提交数、字节量、open 耗时和内存，再设计可校验快照与安全压缩；不要破坏官方 Storage 的原子提交与 fencing。

**同 Run 恢复能力尚未贯穿应用入口。** 引擎支持同 requestId 恢复；应用 recover 把租约过期 Run 标 interrupted，用户 resume 创建新 Run，新 requestId 会终止残留 live run。没有看到应用为旧 Run 接管租约并重新 launch 的入口。[Agent 运行文档](../agent-runtime.md#pi-durable-会话) 中“同 Run 在新的 fenced 宿主恢复”应与实际宿主接管策略对齐，并通过应用进程重启测试验证；引擎单测不能代替整个应用的恢复证明。

**博客公开客户端另维护了一套 HTTP 类型。** BlogReader 手写路径，以 blog-content 类型和 `as T` 解释响应，仅做局部字段检查。Web/SDK 则使用生成 OpenAPI。当前没有证明字段已漂移，但以后修改 DTO 或列表参数时，两套客户端可能失去编译期联动。建议生成契约负责 HTTP 类型，blog-content 保留纯投影类型；运行时验证有界失败并统一错误映射。

## 应保留的设计与兼容

- 模块化单体和现有模块职责适合当前单 owner 产品；跨模块事务需要清晰的公开组合入口，不需要拆成独立服务。
- 唯一正文写入适配器、workspace advisory lock、revision CAS、同事务投影/历史/幂等回执构成重要一致性基础。锁粒度可以在量测后优化，不能直接拆散相关写入。
- `knowledge/public/transactions`、公开资产授权入口及 Pi Storage/Harness 适配承担真实边界职责，属于必要协作代码。
- 正文 schema 1–8 和未来版本草稿保护关系到旧历史、备份、导入及本机未同步内容。当前按版本解析和惰性迁移有明确用途。
- Web 旧刷新凭据边界负责多标签页轮换兼容；不能直接删除迁移分支而使既有会话发生重放撤销。
- Better Auth 不再提供公开 Cookie handler，但仍参与 owner bootstrap 和已有密码哈希校验。旧 session/verification 表与初始化路径应分开核实，不能把整个依赖当成死代码。
- 成功回执保留、附件引用投影、公开不可变快照及撤回时当前媒体版本检查有明确数据保护意义。
- 桌面 platform 与扩展后台队列承担不同存储、安全和生命周期要求，不能仅因与 Web 的代码相似而强行合并状态机。
- 单博客 primary 槽、全局公开 slug 和当前实例范围查询符合现有单 owner 边界。未来开放多个 owner 时需要重新定义，不在本次推断为当前跨账号泄露。

兼容代码应说明所保护的数据/客户端、退出条件和可验证迁移方式。优先清理没有消费者的运行接口，以及迁移结束后仍留在热路径的回填逻辑；不以删除旧格式支持作为技术债数量减少的指标。

## 验证与证据边界

当前重跑的结果：

| 范围 | 文件数 | 测试数 | 结果 |
| --- | --- | --- | --- |
| API 架构边界 | 1 | 3 | 通过 |
| SDK | 9 | 103 | 通过 |
| api-client | 1 | 5 | 通过 |
| blog | 2 | 31 | 通过 |
| blog-content | 1 | 16 | 通过 |
| API assets/publishing/captures 定向测试 | 5 | 102 | 通过 |
| API Agent 定向测试 | 6 | 100 | 通过 |
| Web Agent 定向测试 | 3 | 33 | 通过 |
| Web 保存/草稿/偏好/导入/发布定向测试 | 5 | 57 | 通过 |
| 临时 Agent hook 故障注入 | 1 | 2 | 通过并复现 R02/R12 |

此外，用当前实现和内存替身复现了跨标签页草稿覆盖、rebase 失败保护未失效、上传落库失败残留；用当前纯函数复现了任务验收与完成投影不一致。没有连接日常或生产数据库，没有运行真实 PostgreSQL 集成、物理输入法、完整浏览器或生产性能测试。测试通过证明现有覆盖通过，不证明本报告指出的异常路径安全。

审查开始时已有两份 E2E 文件改动；期间又出现 context-panel、document-outline-panel、workspace-shell 和 user-guide 改动，均保留，随后被其他工作提交为 `a33bbc7b`。上述发现集中于其他文件。交付时仅本报告为未跟踪新增文件。

## 修整顺序

1. 修复 R01–R03，先确立草稿归属、稳定审批操作身份和唯一完成判定，补上故障与重入验证。
2. 修复 R04–R07，把恢复、创建和资产生命周期的状态与副作用边界闭合；新建与副本直接复用已有幂等能力。
3. 修复 R08–R11 和 R12，处理静默截断、正文重复读取、请求内迁移、聚合请求放大和历史流重放；用合成大数据量度量效果。
4. 移除 R13 的死运行接口，收束编辑会话编排和博客 HTTP 契约，补齐宿主接管文档与应用测试。Pi 日志压缩单独设计和验证，不混进功能缺陷修复。

每一批应保持小范围、可回滚和有针对性的验证，避免一次重构同时改变正文格式、保存行为和 Agent 生命周期。
