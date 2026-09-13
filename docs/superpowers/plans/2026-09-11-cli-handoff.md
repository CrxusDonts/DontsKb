# DontsKb CLI 实施交接任务书

核对日期：2026-09-11。基线：`d4dba74a`（fix(agent): 修复连续编辑并统一工具失败反馈与内容校验）。这是待实施任务书，不是现成功能报告。它替代 2026-09-10 CLI 草案中与本文冲突的决定。

## 可直接交给实施 AI 的指令

请基于当前仓库实现本文定义的 DontsKb CLI，完成后做架构 review 和实际验收。先读根 AGENTS.md、docs/product.md、docs/README.md，再核对当前 HEAD 与本文基线；代码有新增时保留并适配，不回退到旧提交。新建 `codex/cli` 独立工作树实施。当前发现的未跟踪文件 `docs/superpowers/plans/2026-09-10-engineering-harness-hardening.md` 不属于本任务，勿清理或带入提交。

本任务授权实现 API、SDK、CLI、必需 Web 授权页面、增量迁移、测试及文档；不自动推送、合并、部署、修改生产配置或清理其他工作树。没有仓库上下文时，请先让用户提供仓库，不要根据本文生成一个无关示例项目。

已确定的产品取舍不要重新询问。只在确实缺少测试登录/独立数据库环境，或遇到本文未涵盖且影响数据语义的选择时提问。按验证边界做必要测试，不追求覆盖罕见故障的完整矩阵。

## 1. 产品与交付边界

CLI 是外部 Agent 操作 DontsKb 的工具，人也可直接使用。调用链为 外部 Agent → CLI → SDK → 公开 API → 原有应用服务。不要添加 agent ask、聊天 TUI、内部 Agent 会话或提案确认命令，不嵌入模型或 Pi 运行时，不建设 MCP。

用户先手动运行 `dontskb auth login`，在浏览器登录并确认一次授权。随后 Agent 使用同一 CLI 完成搜索、阅读、普通文字/表格修改、页面管理、图片/附件/Draw.io 的插入和修改。无需复制 PAT，无需把邮箱密码交给 Agent。

必须交付完整资源闭环，不只实现文本 CRUD 和 assets upload。首版支持 macOS/Linux、Node >=22.22、TypeScript/ESM；保持私有包，不强制发布 npm。默认 JSON 输出，参数齐全的业务命令不询问、不打开浏览器、不等待人登录。

## 2. 当前可复用能力及最新变化

先实际阅读：

- `packages/sdk/README.md`、`src/client.ts`、`session.ts`、`changes.ts`、`assets.ts`、`documents.ts`：认证、文档、搜索、PreparedChange、SessionStore、ChangeJournal、资源上传下载均已有。设备授权、文件凭据存储及 CLI 尚无。
- `apps/api/src/modules/identity/{domain,application,infrastructure,interfaces/http}`：现有 Bearer JWT、opaque 刷新凭据轮换与撤销；访问 JWT 15 分钟、会话固定 30 天。
- `apps/api/src/modules/agent/application/agent-content-edits.ts`：当前已有 insert/replace/replace_text/delete/move/set_attributes/set_image/set_diagram 意图、Markdown 转换、应用分配新 blockId、结构化问题反馈。不要退回要求 Agent 手写新 blockId 或 requestJson 的旧协议。
- 同目录 `agent-content-view.ts`：Markdown/outline/blocks 有界读取与绑定内容的 cursor；冻结上下文不能替换成实时正文。
- `packages/editor/src/content-operations.ts`、`media-operations.ts`、`content-definitions.ts`、`content-validation.ts`（若路径变更按 exports 查找）、`tiptap/asset-block.ts`、`tiptap/diagram.ts`。
- `docs/content-changes-api.md`、`content-contracts.md`、`media-operations.md`、`assets-api.md`、`agent-runtime.md`。

关键事实：replaceImage/replaceDiagram 已有；替换图片会保留显示属性并使用服务端资源元数据。图片/图表宽度为 widthPercent（20–100），alignment 为 left/center/right；不是像素 width。Draw.io 源资源 MIME 为 text/plain、预览为 image/png，二者必须成对更新。当前没有服务端 Draw.io XML 渲染和 cell 编辑能力；不要声称已有。通用附件没有专用 replaceAttachment 操作。

## 3. 架构与文件归属

新增 `apps/cli`（@dontskb/cli，bin=dontskb）：commands 按 auth/docs/changes/assets/images/diagrams/attachments 分文件；storage 放 profile、SessionStore、journal、锁；output 集中输出和错误；browser/renderer 为本地适配。测试放 apps/cli/tests，不放 src。

SDK 提供设备授权客户端、公共阅读、意图编译和所需资源便捷组合，不引入浏览器、磁盘、React、NestJS 或编辑器依赖。CLI 不手写 HTTP、刷新或重试逻辑。

从 agent-content-edits/view 抽取可复用部分到 knowledge/application 的内容阅读与编辑编译能力；其纯内容算法可按已有边界放 packages/editor。通用错误类型独立，AgentToolFailure 只在 Agent 适配处映射。内部 Agent 使用共享服务，但提案迭代、refineProposalId、审批状态、冻结上下文仍归 Agent 应用层；不要把这些暴露为 CLI 内容协议。

## 4. 浏览器授权与会话

采用第一方设备授权流程，参考 RFC 8628，不扩建完整 OAuth 服务端。CLI 申请后默认打开服务器生成且经同源检查的验证地址；--no-browser 显示链接与确认码，SSH 可在另一台机器浏览器确认。设备码与刷新凭据不出现在 URL、stdout 或日志中；短确认码可出现在验证链接中。

拟定接口：

- POST /api/v1/auth/device/authorize：匿名限流，返回高熵 deviceCode、短 userCode、verificationUri/verificationUriComplete、expiresIn、interval。
- POST /api/v1/auth/device/token：deviceCode 轮询，明确 pending/slow_down/denied/expired/consumed；成功返回现有 TokenPair。
- POST /api/v1/auth/device/inspect 与 /decision：已登录 Web Bearer，按 userCode 展示并允许/拒绝；不能 GET 自动批准。
- GET /api/v1/auth/devices、POST /api/v1/auth/devices/:id/revoke：仅当前用户的 CLI 会话。

授权页 `/authorize-device`：未登录先登录并安全返回同源页面；展示账号、服务器、CLI 自报名称、与终端一致的确认码、可读写/删除知识库的授权范围。名称不代表可信设备身份。用户须明确允许；浏览器从不接收 CLI TokenPair。设置页新增“已授权 CLI”，显示名称、创建/到期、状态与撤销。

建议授权申请 10 分钟有效，轮询至少 5 秒，slow_down 增加间隔。码使用密码学随机数，deviceCode 至少 256 bit；码摘要唯一索引，短码查询和确认限流，数据库不存码原文。接口请求体及敏感认证数据不进入 Agent 内容追踪。验证页 no-referrer、不加载第三方内容，代理日志不保留 userCode 查询参数。

新增 auth_device_authorizations：id、两个码摘要、display_name、status（pending/approved/denied/consumed）、批准用户/工作区、创建/过期/决定/消费时间、轮询时间与间隔。领取时锁定记录，重新检查授权身份/成员关系，并在同一事务中创建 auth_session/首个刷新凭据和消费申请；并发领取最多一次。响应丢失不重新返回明文凭据，提示重新授权，遗留会话可在设备列表撤销。过期记录做有界清理，不保留无限历史。

auth_sessions 增加 client_kind（历史默认 web）和可空 client_name；复用现有过期/撤销字段与 auth_refresh_tokens。不另建 PAT，不永久授权。CLI 独立会话固定 30 天，刷新不滑动延期；撤销对后续 JWT 业务请求生效。网页登录退出不顺带注销 CLI。

同步 Drizzle schema、新增增量迁移、生成 OpenAPI/schema.d.ts。不要重写迁移基线或重建日常数据库。

本地 SessionStore：配置/状态目录遵守 XDG，支持隔离 --config-dir；目录 0700、文件 0600、临时写入+fsync+原子替换。只落刷新凭据、期限、绑定服务器与身份；JWT 仅内存。profile 显式选择，仓库文件不能静默覆盖服务器。使用真正的进程锁覆盖读/刷新/写与已有 recovery marker，不能以 Promise 锁冒充。

首版可对同一 profile 的完整业务命令串行加锁（不同 profile 并行），用独立“命令锁”和 SessionStore 锁避免嵌套死锁；授权等待阶段不长期占业务锁。锁有界等待，失败给 busy。凭据失效时正常命令直接返回 auth_required，不主动启动交互授权。

## 5. Agent 友好的阅读与写入协议

新增公开 `GET /api/v1/documents/:id/content?view=markdown|outline|blocks&blockId=...&cursor=...`，SDK documents.read。复用当前分页实现，单次有界；响应含文档/修订/内容版本、资源引用、hasMore/nextCursor。游标绑定内容/视图/目标；内容改变返回 revision_conflict。结构化块不能截断成无效 JSON，太大提示缩小目标。保留完整 get/blocks 的既有兼容接口。

新增 `POST /api/v1/documents/:id/edits/compile`：输入 baseRevision、可选 title、edits；对当前授权快照检查修订、编译 Markdown/意图、分配新 ID、返回规范化 operations、warnings、基线 revision。该调用不写正文、不建立 Agent 提案。先生成一次编译结果，再 SDK changes.prepare 冻结、保存、preview、commit；重试 commit/resume 不重新编译、不换 ID 或幂等键。

SDK 增加类型化 edits.compile（命名可遵循仓库）；CLI `changes prepare --file edits.json` 默认接受意图格式。专家入口 `--operations-file` 才接收底层操作，两者互斥。新内容不要求手工 blockId；现有目标须使用读到的稳定 ID。普通文本、表格、链接优先 Markdown，结构化节点仅用于 Markdown 不能表达的内容。歧义替换返回候选；转换有损时显式 warnings，不静默丢内容。

`PreparedChange`/journal 复用现有 SDK。提交前保存，成功后记录回执。unknown_outcome 返回原 journalId；resume 原载荷。修订冲突不改 baseRevision 自动覆盖。原子范围为单篇正文，不承诺跨文档或上传+正文的分布式原子事务。

外部 Agent 的明确 commit 是写入指令，其宿主负责用户授权；不要强制经过内部 Agent 对话/审批。内部助手的既有确认规则原样保留。

## 6. 首版命令与资源闭环

统一 `--profile`、`--format json|text`、超时、取消；默认单 JSON stdout，进度 stderr。错误含 schemaVersion、稳定 code、retryable/nextAction、需要时 revision/issues/blockId/journalId。退出码区分参数/未授权/拒绝/未找到/冲突/未知结果/网络或忙。auth login 的链接/等待消息走 stderr，成功 stdout 不含凭据。stdin 用 --file -；默认分页，不自动无限读取。

基础命令：auth login/status/logout；config list/use；search；docs tree/read/get/create/move/trash/restore/versions/version；blocks get；changes prepare/preview/commit/resume；assets upload/download；schema <command>。schema 从公开契约和已有内容定义生成，不能复制维护第三套操作 schema。提供随包 Agent 使用说明，但不自动修改用户 Agent 配置。

资源便捷命令均输出 PreparedChange，不暗中提交；`--base-revision` 必填，`--out` 指定文件，目标/位置明确。下面是目标命令面：

- images insert/replace：上传或复用 assetId，构建插入或 replaceImage；insert 需要 parent/before 等定位，replace 需要 blockId。
- images update：alt、widthPercent、alignment；使用 `--width-percent 80`，不提供错误的像素 --width。
- diagrams insert/replace：--source .drawio --preview .png 或已上传的一对 ID；同一正文事务一起更新 sourceAssetId/previewAssetId。
- diagrams update：title、widthPercent、alignment；不修改源文件。
- diagrams download：按文档/blockId 读取并下载源和预览，返回资源信息及本地路径。
- attachments insert/replace：上传/复用资源，通过服务端元数据构建附件块及属性 patch。抽出共享附件替换辅助函数，保留 blockId 与允许的展示字段，同时同步 assetId/filename/mimeType/size；不伪称已有 replaceAttachment。服务端必须核实资源归属与类型。
- 资源块删除复用 delete 意图；不提供默认硬删资源命令，历史仍可引用原文件。

Draw.io rendering：实现可选本地 `diagrams render --source file.drawio --out preview.png` 适配已安装的 Draw.io 桌面导出程序；程序参数数组调用，禁用 shell 拼接，有超时、受控临时目录及退出状态。用户可显式指定可信 executable。不得把私有 XML 传给第三方在线渲染，也不在生产 API 部署 Electron。

无渲染器时返回 renderer_unavailable，允许提供 --preview 继续完整替换流程。单独修改 XML 不允许沿用旧预览。用户提供的源/预览只能验证格式、大小和归属，无法证明视觉一致，须在说明里明确。实现前核对 Draw.io 官方 CLI 的当前参数和多页行为；首版渲染明确输出所选一页（默认第一页），保留完整多页源文件，不宣称所有页都展示。CLI 不建设 cell 级编辑 DSL，Agent 下载 XML 后自行编辑，再重新渲染/提交。

上传先检查文件大小/MIME与目标修订，随后走 SDK。以当前服务端契约为准：图表源 text/plain、预览 image/png；普通图片不简单假定扩展名正确。资源上传成功而后续失败，返回已知资源 ID/本地准备状态，避免已知成功资源重复上传；绝不写入半张图表。未知上传结果不盲目重传。未完成 PUT 跨进程恢复不作保证；长期挂起的变更要考虑孤立资源至少 24 小时的宽限期，提交时继续复核。

图片编辑只负责下载、元数据修改及上传新像素文件，不内置生成模型或图像编辑器。新旧文件不可变，替换只改引用，旧历史必须继续可读。应用 JWT 不发给对象存储，预签名 URL 不落盘、不输出、不写日志。

## 7. 分阶段实现与验证

每阶段按“关键行为测试 → 最小实现 → 定向验证 → 文档/差异 review”推进，不只搭空架子。

A. 授权闭环：identity 新用例/事务端口/迁移、SDK 设备授权、CLI SessionStore 与 login/status/logout、Web 确认/设备管理。验证过期、拒绝、并发领取一次、撤销、双进程协调。真实独立 PostgreSQL 迁移与事务测试；实际浏览器从未登录到授权成功，再使用构建后 CLI 读身份。认证 E2E 关闭 trace/HAR。

B. 内容闭环：共享阅读/意图编译、公开 DTO/OpenAPI、SDK、CLI 搜索和 changes。验证内部 Agent 原有编辑不回归、Markdown 表格转换、应用分配 ID、游标冲突、预览不写入、commit 原子、重复 resume 不产生额外修改。保留 latest Agent 的连续编辑/提案迭代逻辑，不能为复用而破坏它。

C. 资源闭环：images/diagrams/attachments 便捷命令、资源准备状态、renderer adapter。真实上传并替换图片；替换后 ID/显示属性保留、旧版本资源可读。Draw.io 源与 PNG 一起替换，第二份上传失败时正文不变；有 renderer 的环境实际导出并检查 PNG，无 renderer 明确记录限制，不能只用 mock 宣称渲染可用。附件替换元数据与实际字节一致。

D. 交付：包 bin/shebang、Node ESM 产物、本地安装说明、docs/cli.md、README/文档导航、公开 API 说明。在仓库源码目录之外运行打包后的 CLI 完成主要流程；schema、stdout/stderr、退出码与 SIGINT 有针对性子进程测试。执行受影响测试、类型/构建、适当整体检查，最终 review 业务/SDK/CLI 边界、重复校验、凭据及恢复语义。

使用 corepack pnpm；实际命令根据 package.json 选择。修改 HTTP 契约后执行 `corepack pnpm --filter @dontskb/api openapi:generate`。集成/认证测试仅用显式 TEST_DATABASE_URL 和新建隔离数据库；不得清空日常库、读取生产凭据测试或擅自部署。文档更新后 git diff --check。

## 8. 完成标准与汇报

全部必须满足：浏览器授权/SSH链接可用；外部 Agent 无密码操作；普通 Markdown 意图可编译并原子写入；图片、Draw.io、附件的插入/替换/显示属性修改与下载可用；结果未知可按原请求恢复；构建后 CLI 真正可执行；现有 Web/内部 Agent/历史与资源授权不回归。

汇报代码位置、未决限制、实际命令和证据，区分单元、数据库、浏览器、真实对象存储和 Draw.io 渲染。附一份新鲜验收记录。没有环境证明的项明确标记未验证，不把 mock、历史报告或成功编译当成完整交付。不要求此次自动提交；如果用户随后授权，提交使用 Conventional Commits 英文类型加中文摘要。

参考：RFC 8628 https://www.rfc-editor.org/rfc/rfc8628；Draw.io 桌面源码与导出参数 https://github.com/jgraph/drawio-desktop 。以上仅作实施检索入口，API 与渲染器细节实施前以当前官方资料核对。
