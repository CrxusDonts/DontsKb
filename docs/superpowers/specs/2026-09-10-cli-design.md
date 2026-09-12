# DontsKb CLI 整体设计

日期：2026-09-10。状态：已实现并持续演进。本设计采用用户已选定的浏览器授权体验，供外部 Agent 通过终端操作知识库；不暴露内部 Agent 的聊天或运行能力。

## 1. 目标与范围

首版闭环：浏览器授权一次 → 搜索 → 有界读取 → 按稳定 blockId 准备变更 → 预览 → 原子提交 → 查询验证。人也可以直接使用同一命令。

包括页面树、搜索、正文/大纲/块读取、创建/移动/回收/恢复、版本读取、正文与标题原子修改、附件上传下载、图片和图表资源替换。先支持 macOS 和 Linux，保持 Node >=22.22、TypeScript、ESM、Corepack pnpm。

不包括内部 Agent 调用、终端聊天界面、MCP 服务、离线双向同步、Markdown 整篇覆盖编辑器正文、插件框架、PAT 管理、无人值守首次授权、细粒度 scope。当前单用户权限模型不变：CLI 获得以当前用户操作知识库的权限，网页审批明确告知可修改和删除内容。

## 2. 当前代码与职责

当前 SDK 已有 auth、documents、search、changes、assets；SessionStore 和 ChangeJournal 是现成扩展点。SDK 没有磁盘存储、设备授权或内部 Agent API。现有认证为 15 分钟访问 JWT、固定 30 天会话、opaque 刷新凭据轮换及重放撤销。

新增 apps/cli，依赖 packages/sdk；SDK 依赖生成的 packages/api-client。CLI 不导入 React、NestJS、数据库、Agent 内部服务或编辑器运行时。

| 层 | 职责 |
| --- | --- |
| CLI commands | 解析参数、组合 SDK 操作、退出码 |
| CLI storage | 配置、受保护的 SessionStore、PreparedChange journal、进程锁 |
| CLI output | JSON/文本格式、stdout/stderr、错误投影 |
| SDK | 认证及设备授权客户端、类型化公共 API、重试和可恢复提交 |
| identity | 授权申请状态、CLI 会话签发、列表和撤销 |
| knowledge | 公共分页阅读、内容校验与事务写入 |
| Web | 登录、设备授权确认、已授权 CLI 管理 |

命令处理器不再包装一层只有转发作用的 service。公共协议进入 SDK，终端/磁盘行为留在 CLI。

## 3. 浏览器授权

### 用户流程

运行 `dontskb auth login --server https://kb.ddonts.com --name laptop`。

1. CLI 申请一次性授权，终端显示目标服务器、确认码和网页地址，默认尝试打开浏览器。
2. 无浏览器或传入 --no-browser 时，只显示地址与确认码，适用于 SSH。
3. 网页复用现有登录；登录后展示服务器、当前账号、CLI 自报名称、确认码和权限说明。
4. 用户核对终端确认码并明确允许或拒绝。打开链接、已有登录态或 GET 请求均不会自动批准。
5. CLI 按服务端 interval 轮询，获批后领取独立 CLI 会话的 TokenPair；调用身份校验并原子保存 SessionRecord。
6. 成功只显示服务器、身份、授权到期时间；不显示 token。CLI 此后可直接供外部 Agent 调用。

流程参考 RFC 8628 的 device authorization。首版仅作为 DontsKb 第一方协议实现，不宣称完整 OAuth 授权服务器兼容；不设客户端 secret，不建立客户端注册平台。选择它是为了同时支持本机与 SSH，无需本地回调端口。

### 建议接口

| 接口 | 鉴权与行为 |
| --- | --- |
| POST /api/v1/auth/device/authorize | 匿名、限流；返回 deviceCode、userCode、verificationUri、verificationUriComplete、expiresIn、interval |
| POST /api/v1/auth/device/token | 匿名但需高熵 deviceCode；pending/slow_down/denied/expired/consumed 或 TokenPair |
| POST /api/v1/auth/device/inspect | Web Bearer；按 userCode 查询待确认摘要，不返回 deviceCode |
| POST /api/v1/auth/device/decision | Web Bearer；userCode + allow/reject；用户来自已验证会话 |
| GET /api/v1/auth/devices | Web/CLI Bearer；仅列当前用户的 CLI 会话 |
| POST /api/v1/auth/devices/:id/revoke | Web/CLI Bearer；仅撤销当前用户的目标 CLI 会话 |

字段命名遵循现有 JSON API。轮询状态由 SDK 解释，其他错误沿用统一问题详情。建议申请 10 分钟有效、轮询间隔 5 秒，slow_down 后增加间隔，网络失败退避且不超过有效期。

设备码至少 256 bit 随机，短确认码采用易读字符、校验格式和限流；数据库仅保存码摘要。deviceCode、JWT、刷新凭据不得出现在 URL、日志或追踪中。网页链接仅可含短效 userCode；授权页不加载第三方资源，设置 no-referrer，代理访问日志对该查询参数脱敏。CLI 自报名称不是设备真实性证明，不自动采集 hostname。

领取操作事务锁定授权申请：仅 approved 可转 consumed，签发会话与消费申请同一事务提交。并发领取仅一次成功。响应丢失时不保存或重新返回明文凭据，不无脑重试签发；提示重新授权，可能遗留的会话可以在网页撤销。

### 表结构

新增 auth_device_authorizations：id、device_code_digest、user_code_digest、display_name、status、approved_user_id、approved_workspace_id、created_at、expires_at、decided_at、consumed_at、last_polled_at、poll_interval_seconds。码摘要唯一；expires_at 索引用于定期清理。状态为 pending/approved/denied/consumed；过期由 expires_at 判定。过期申请保留最多 24 小时后批量有界删除。

扩展 auth_sessions：client_kind（现有会话默认 web）、client_name（可空）。复用 created_at/expires_at/revoked_at；首版设备列表显示名称、创建、到期和状态，不为“最后在线”逐请求写库。

复用现有 auth_refresh_tokens；不新增 PAT 表，不保存 token 明文。确认与领取之间须复核授权用户仍具备工作区身份。退出网页登录不联动撤销 CLI；单独撤销 CLI 会话立即作用于该会话的后续请求。

结构变化使用增量迁移，不重写 0000 基线。identity 应用用例通过事务端口完成设备申请消费与会话创建，避免跨两个独立仓储调用假装原子。

### 有效期

首版沿用固定 30 天会话；刷新不延长绝对到期。到期、撤销或刷新恢复失败时返回 auth_required，提示人再次运行 auth login。正常业务命令不会擅自打开浏览器、等待 Agent 登录或重新索取密码。

## 4. 本地凭据与并发

默认配置目录 `${XDG_CONFIG_HOME:-~/.config}/dontskb`，运行状态目录 `${XDG_STATE_HOME:-~/.local/state}/dontskb`；支持显式全局 --config-dir，便于隔离测试。

配置只含具名 profile、服务地址和默认 profile；凭据独立文件、目录 0700、文件 0600，写入使用临时文件、同步和原子替换。访问 JWT 只驻留内存，不保存密码。每个 profile 绑定完整规范化 baseUrl 和已验证身份；变更服务器需重新授权，不能向新端点发送旧凭据。

配置选择优先级：显式 --profile > DONTSKB_PROFILE > 默认 profile。服务地址在 profile 配置/auth login 中确定，不从仓库文件隐式读取或被任意环境覆盖。

实现 SDK SessionStore 的真正进程间锁，覆盖读取、刷新与原子保存。首版对共享 profile 的 CLI 命令串行持有有界会话锁，防止每个短进程连续刷新导致其他实例凭据失效；不同 profile 可并行。锁超时返回明确 busy 错误，进程终止后的锁恢复由成熟的文件锁方案处理，不做仅进程内 Promise 锁。

SDK 增加设备授权入口，并让 TokenPair 接入现有身份验证/持久化流程，避免暴露任意未验证 token 注入 API。保留既有刷新 recovery marker。无法确认刷新结果时要求重新授权，不重用旧刷新凭据。

文件权限保护不等于隔离同一操作系统用户的其他程序；不承诺对本机 Agent 隐藏其自身执行环境可读的文件。首版不强依赖系统钥匙串。

## 5. 命令协议

下列是拟定命令，不代表当前可执行。

| 命令 | 输出/行为 |
| --- | --- |
| auth login/status/logout | 浏览器授权、验证身份、撤销并清理本地凭据 |
| config list/use | 管理/选择具名 profile，不显示凭据 |
| docs tree | 页面 ID、层级和标题 |
| search <query> | 搜索结果与分页 cursor |
| docs read <id> --view markdown/outline/blocks | 有界读取，可带 --cursor 和 --block-id |
| docs get <id> | 显式读取完整结构化文档，供确有需要的调用者 |
| docs create/move/trash/restore | 页面生命周期操作，所需 revision/位置参数沿用 API |
| docs versions / docs version | 历史列表/指定快照 |
| changes prepare <id> --base-revision N --file request.json --out change.json | 冻结含标题/operations 的请求，生成一次幂等键 |
| changes preview <file> | 只校验与预览，不写入正式正文 |
| changes commit <file> | journal 先落盘，再使用同一 PreparedChange 提交 |
| changes pending / show <journal-id> | 查找未确认 journal、查看同一请求与已有回执 |
| changes resume <journal-id> / --file <prepared> | 恢复同一请求，禁止生成新幂等键；已存在成功回执时不重发 |
| assets upload/download | 文件字节交换；下载写显式路径，不把二进制混进 JSON |
| assets upload-diagram --source file --preview file | 返回 source/preview assetId 供 replaceDiagram 使用 |
| schema <command> | 版本化命令输入/输出及变更操作 schema |

默认 stdout 输出单个 JSON 对象 `{schemaVersion:1, ok:true, data:...}`，支持 --format text；不按是否 TTY 隐式改变格式。诊断/进度输出 stderr；非交互命令不弹确认问题。stdin 用 --file - 显式启用。分页单次返回 cursor，不默认自动拉完整文档或无限搜集结果。

错误 JSON 为 `{schemaVersion:1, ok:false, error:{code,message,retryable,...}}`。可提供 revision、operationIndex、blockId、journalId、outcome、精简 receipt、nextAction；不附原始异常、凭据、服务端堆栈或整份正文。退出码：0 成功；2 参数；3 需授权；4 访问拒绝；5 未找到；6 修订/幂等冲突；7 结果未知；8 网络/超时/限流/忙；1 journal/渲染器/其他内部失败；130 用户中断。

--help 可直接使用；schema 与参数解析复用同一命令契约，公开位置参数数量、必填/范围/互斥约束、读写及重试语义和输出 envelope。内容 schema 由已有 DTO/操作定义生成，连同所引用的 components 做对齐检查，避免 CLI 再手写第三份 operation 定义。提供一份随包交付的 Agent 使用说明，包括读取 cursor、变更与结果恢复示例；不自动修改用户 Agent 的系统配置。

## 6. 公共内容阅读

新增 GET /api/v1/documents/:id/content，支持 view、blockId、cursor；SDK 增加 documents.read。现有完整 get/blocks 接口不破坏。

把 agent-content-view 中不依赖 Agent 的内容阅读逻辑抽为公共内容投影模块；编辑器包保留解析/Markdown 转换，knowledge 应用服务负责读取授权快照。内部 Agent 的实时文档工具调用同一能力；冻结附件上下文仍使用原快照，绝不能换成当前服务器内容。

响应包含 documentId、revision、view、contentSchemaVersion、内容、hasMore、nextCursor 和明确截断信息。沿用每页约 12,000 字符、游标绑定内容/修订/视图/目标块的语义。outline/blocks 同样有界；结构化子树不能裁成无效 JSON，过大时返回 result_too_large 及缩小范围提示。Markdown 用于阅读，精确修改使用 blockId 和结构化操作。

## 7. 写入与恢复

首版 changes 的原子范围是单篇文档的一组操作，不承诺跨文档事务或附件上传加正文提交的分布式原子性。

PreparedChange 绑定服务器、身份、文档、baseRevision、固定幂等键及请求摘要。CLI journal 在发送前持久化；成功后保存回执，可通过 pending/show/resume 恢复。敏感正文按凭据相同的本地文件权限保护，不入 Git。

preview 不代表永久可提交；期间有编辑则 commit 返回冲突。读取新修订并由外部 Agent 重新决定修改，不偷偷覆盖。结果未知时返回 journalId 和 resume 命令。服务端已成功但本地 journal 标记失败时明确 outcome=succeeded，不能报告可安全新建请求重试。

直接 changes commit 表示调用者发出了写入指令，不强制创建内部 Agent 提案，不附加第二套人工审批。外部 Agent 所在平台负责其用户授权；服务器继续强制修订、归属、校验、幂等和事务规则。

创建页面、移动、上传等现有非幂等操作结果未知时不自动重发；先查询核实。图片和图表先上传不可变资源，随后用 replaceImage/replaceDiagram 原子引用。失败保留已知资源 ID；首版不承诺跨进程恢复未完成 PUT。沿用孤立附件清理策略。

## 8. Web 与交付

只新增 /authorize-device 页面和设置中的“已授权 CLI”管理，沿用正在重写的基础组件与样式。授权页展示账号、服务器、名称、确认码和允许/拒绝；完成后无需把 token 传回浏览器。设备列表可撤销指定 CLI，会话名称允许重复，真实身份由 sessionId 区分。

新包 @dontskb/cli 保持 private，bin 名 dontskb。日常开发继续构建 Node.js ESM 产物；正式分发由 Bun 从独立 bin 入口编译 macOS / Linux 的 arm64 / x64 单文件可执行产物。GitHub Release 是唯一发布源，不发布 npm 包；私有仓库用户通过已登录的 `gh` 下载安装器，安装器锁定确切标签、验证 SHA-256 与二进制版本后原子写入 `~/.local/bin`。CLI 发布版本与输出 schemaVersion 分离，API 变更同步生成契约。

## 9. 实施顺序与验收

1. identity 设备授权、独立 CLI 会话、增量迁移及 Web 确认/撤销。
2. SDK 授权接入、CLI SessionStore/锁、login/status/logout；实现浏览器与 SSH 同一闭环。
3. 抽取公共阅读能力，SDK/CLI 搜索、树、分页读和 schema。
4. changes/journal、生命周期、附件命令和统一错误输出；安装产物与 Agent 使用说明。

定向测试覆盖授权拒绝/过期/领取一次、撤销生效、双进程会话协调、凭据原子保存、CLI stdout/退出码、分页游标、提交冲突与结果未知恢复。真实隔离数据库验证迁移和授权事务；实际浏览器验证登录后回到确认页，以及异机链接流程；以构建后的 CLI 子进程完成搜索→读取→标题/块修改→验证，并确认重复 resume 不新增修改。

复用已有内容/认证测试，避免重复穷举编辑器和追踪矩阵。最终不依赖 CLI 导入源码才能通过测试，不用模拟接口代替全部端到端验证。

## 参考

- RFC 8628（设备授权流程、轮询状态和安全要求）：https://www.rfc-editor.org/rfc/rfc8628
- 当前实现依据：packages/sdk/README.md、packages/sdk/src/session.ts、packages/sdk/src/changes.ts、identity/domain/auth-session.ts、identity/application/auth-service.ts、knowledge/interfaces/http/document-changes.controller.ts。
