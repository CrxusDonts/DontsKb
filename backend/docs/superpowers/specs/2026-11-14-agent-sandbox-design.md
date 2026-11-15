# E2B 沙箱执行与可复用作品设计

> 逐任务开启沙箱的交互已由用户后续确认替换为按需执行，当前规则见[按需执行计划](../plans/2026-11-14-agent-demand-execution.md)与[运行专题](../../features/agent-sandbox.md)。本文保留原设计记录，不继承旧开关协议。


状态：已确认方向的实施依据；2026-11-14。用户确认使用临时沙箱，并按下述真实 S3 前缀保存工作区和作品版本。本文件中的通用代码API、表和复用能力仍为目标；固定图表渲染迁移已完成先行Task0，见[验证记录](../../verification/2026-11-14-e2b-rendering.md)。

用户需要：Agent 能编写、运行和修正画图等脚本；任务结束释放沙箱，下次仍能找到原脚本，处理新数据，必要时修改出新版本。脚本源码、依赖及资源与图表结果同样需要保存，不能只交付可下载图片。

2026-11-14追加确认：所有服务端图表浏览器渲染移入E2B固定私有模板。Java业务服务器不安装/启动Chromium、Playwright浏览器驱动或本地渲染Docker，不依赖Docker socket；无本地回退。前端编辑预览保持浏览器内渲染。先迁移现有Mermaid/draw.io作品准备，沿既有审批、私有资产和未知上传回执验收，再继续通用代码/作品复用切片。

## 1. 已有代码与增量范围

- Java 25、Spring MVC、PostgreSQL/Flyway、MyBatis、Redisson、私有 S3、opaque Bearer 架构保持。实现位于现有 agent 与 asset 模块，不增加平台、Node 后端或工作流服务。
- 当前 `HarnessFactory.base` 明确关闭文件、shell、动态 Skills；`TaskExecutionMiddleware` 按工具目录、可信执行身份和预算逐次检查，不能仅添加 E2B 依赖就开放代码。
- `ExecutionLease` 已含 owner、conversationId、taskId、runId、goalRevision 与 fencing；复用这些身份，不接受模型自报归属。
- 当前 `V5__assets.sql` 定义 `assets.object_key` 为 `varchar(160)` 且 `state = 'stored'` 不可变；`MaintenanceDatabase.inspect` 与 `BackupArchive.validateMetadata` 在联合备份与恢复时无条件核对 `assets` 全表对象的 S3 字节与摘要完整性。`AssetUploadApi.uploadOnce(owner, operationId, fileName, mediaType, bytes)` 固定保存为 `objects/{随机UUID}`。增量方案由 `V40` 将 `assets.object_key` 扩至 `varchar(512)`，长期不可变对象（`inputs/`、`artifacts/`）经受控寻址写入 `assets` 主表并纳入联合备份；临时对象（`runs/`、`snapshots/`）则在 `asset` 模块用独立临时对象表 `asset_ephemeral_objects` 承载，过期删除 S3 字节并保留审计行，不破坏 `assets` 不可变语义与备份恢复校验。现有 `objects/` 调用及历史对象不改。
- 当前新上传上限为 6 MiB，已存对象读取上限为 20 MiB；不能把后者当成本功能上传配额。当前 V38 的文档图形作品不是本设计的通用脚本包，不复用它的三轮纠错版本上限或表名。
- 客户端沿统一设置、任务快照和 authenticated fetch SSE。生产 `backendCapabilities.agent=false`、`legacyAgentEnabled=false` 保持。

## 2. 选择与边界

| 方式 | 取舍 | 结论 |
| --- | --- | --- |
| 常驻个人沙箱 | 现场保持，但持续占用资源，跨任务污染且仍需备份 | 首版不采用 |
| 主要依赖提供方完整快照 | 恢复较快，但源码寿命与提供方绑定 | 仅作为后续加速手段 |
| 临时 E2B＋独立持久文件版本 | 可跨任务复用，需恢复固定运行环境 | 用户已确认采用，工作区检查点用于恢复 |

首版支持模板内已安装的 Python/Node 运行时与依赖、受限工作区文件和命令执行、作品归档、跨任务复用。网络默认关闭，所需依赖由固定模板提供；任意 pip/npm 联网安装、公共服务端口和终端产品不属于首版。个人 Skill 在文件复用之后接入，不开启自动学习、自动晋升或后台模型整理。

用户只需按任务授权代码运行和选定材料进入 E2B，不逐条批准沙箱内文件写入。修改正式文章、收集箱和远程业务仍沿既有授权与审批；代码和 Skill 不能绕过它们。

## 3. 真实 S3 对象键

沿用同一私有桶，由 asset 模块生成受控 key，不把 key 交给客户端或模型：

```text
agent/{ownerId}/
├── conversations/{conversationId}/tasks/{taskId}/
│   ├── inputs/{inputId}/{relativePath}
│   ├── runs/{runId}/{relativePath}
│   └── snapshots/{checkpointId}/workspace.tar
└── artifacts/{artifactId}/versions/v{version}/
    ├── source/{relativePath}
    ├── environment/{relativePath}
    ├── resources/{relativePath}
    └── outputs/{relativePath}
```

- owner、会话、任务、run、作品、版本、checkpoint 和上传 operation 来自服务端受理/预留记录。模型只能提交受限工作区相对路径和文件角色。
- 相对路径不超过 256 个 UTF-16 单元、8 段，使用 `/`；拒绝空段、`.`、`..`、绝对路径、反斜杠、冒号、控制字符。统一 NFC 后检查重复；大小写按 Linux 区分。复制时禁止符号链接和非普通文件，不跟随链接读取工作区外数据。
- 原始文件名用于展示；S3 key 与文件名由不同字段表达，下载复用 assetId＋可信 owner 校验。
- `inputs/` 由本次任务显式选定的知识库文档/收集快照（从 `agent_task_materials` 导出只读快照文件与 `inputs/manifest.json`）及可选 `inputAssetIds` 共同组成，落入 `/home/user/workspace/inputs/` 只读目录；未在本次任务显式选定的知识材料绝不自动进入沙箱。`runs/` 仅保存有界脱敏日志/执行文件。任务状态和事件仍以 PG 为准。
- 从首次归档起，稳定脚本就进入独立作品版本目录。后续任务只引用已有版本，不移动、覆盖旧字节。新运行输出归属于新任务；用户保存修改时生成新版本。
- 作品与源会话/任务的关联是来源信息，不作为级联删除所有权。即使会话不可见/删除，已保存作品仍可查找和使用；现有系统没有的“删除会话”入口不在本轮顺带新增。
- 不配置整个 `agent/` 或整个会话前缀的过期删除规则。只有记录在本功能清理账本中的临时 checkpoint/run 文件可回收；已保存作品不能按任务 TTL 清理。
- 临时 `runs/` 与 `snapshots/` 对象由 `asset` 模块独立表 `asset_ephemeral_objects` 及内部 `AssetMaintenanceApi`（`putTemporary` / `readTemporary` / `expireTemporary`）管理，不写入 `assets` 主表；普通公开 `AssetApi` 只查询 `assets`，文章天然无法绑定临时 ID。`expireTemporary` 删除 S3 临时字节并将状态置为 `expired`，保留摘要/大小/时间审计元数据，使旧 checkpoint 不可恢复且不影响 `assets` 联合备份校验。作品与原用户附件不进入此维护入口。

## 4. 保存、发布与复用

作品是包含源码、环境说明、资源和结果的不可变文件清单；索引、版本、文件 SHA256、大小、assetId、来源任务与状态进入 PG，字节进入 S3。每包最多 32 个文件、合计 32 MiB，单文件仍不超过 6 MiB。这些是首版实施默认值，不代表框架限制。工作区 checkpoint tar 单独限制为 6 MiB，不归档依赖安装目录、缓存、秘密或进程内存。

发布顺序：预留 artifactId/version 与操作 → 声明清单 → 每文件沿稳定 operation 条件上传 → 核实所有 asset 与摘要 → 在短事务中检查 owner/fencing/goalRevision/baseVersion 并发布 → 同事务写任务引用、事件和回执。上传与执行均不持有 JDBC 事务。未齐全版本不可装载；同 operation 精确重放，同操作异内容/异目录返回冲突。

版本号由服务端单调分配，允许失败预留留下空号；已发布版本不可更改。更新当前版本采用 baseVersion CAS；并发失败不能覆盖别人的版本或倒退最新版本。`deliver_artifact(force=true)`也不能绕过不可变约束，只能收到冲突并准备新版本。

任务受理时冻结所选作品版本与输入引用。自然语言“用上次的脚本”通过本人作品检索工具定位；匹配不唯一时明确询问，不猜版本。当前任务选择的版本不随别的设备发布 v2 而改变。复用从源码/依赖记录重建，不需要再次让模型生成相同脚本。

运行 exit code=0 只证明该次进程成功退出，不证明图表符合用户目标或脚本安全。保存记录区分“已保存”“执行成功/失败”“未验证”；任务声称文件已交付必须有正式发布回执，未完成代码交付的任务阻塞码统一为带 `code_` 前缀的 `code_artifact_incomplete`（与 V38 文档图形作品概念隔离）。脚本运行失败也可保留候选，不展示为成功版本。

## 5. AgentScope 2.0.4 实际接口与适配

已核对 Maven Central 发布的 `agentscope-extensions-sandbox-e2b:2.0.4` sources；不能拿最新 E2B JS SDK 示例当成 Java 公共 API：

- `E2bFilesystemSpec`提供 apiKey、templateId、workspaceRoot、sandboxTimeoutSeconds、persistenceMode、snapshotSpec、client 与重试等设置。
- `E2bSandboxClient.create`先产生本地 Sandbox，实际远端创建发生在 `Sandbox.start()`；`delete(Sandbox)`在该版本是空实现，清理必须调用并验证 `shutdown()`或受控 kill，不能把 delete 当成销毁。
- `E2bSandboxState`包含 `envdAccessToken`。完整框架状态必须在沙箱专用密钥和 owner/run AAD 下加密后入 PG，不能直接写框架 checkpoint、SSE、日志或可交付工作区。E2B API Key不进持久框架状态。
- `HarnessAgent.Builder` 真实字节码没有 `.sandboxContext(...)` 方法，且 `.abstractFilesystem(...)` 与 `.sandboxFilesystemSpec(...)` 互斥；若开启文件工具（未调用 `disableFilesystemTools()`）却未显式传入二者之一，`HarnessAgentBuilderSupport.resolveFilesystem` 会静默回退到宿主机本地磁盘 `LocalFilesystemSpec`，同时跳过 `ShellExecuteTool`。因此必须为沙箱任务提供独立的 `HarnessFactory.sandboxAgent(...)`，显式绑定 `.abstractFilesystem(new PinnedSandboxFilesystem(fencedSandbox))`、保留未禁用的正式 ShellExecuteTool 自动装配（2.0.4 无 enableExecuteTool 方法）、`.artifactDeliveryTarget(deliveryTarget)`，并在 `RuntimeContext` 放入 `SandboxContext.externalSandbox(fencedSandbox)`；非沙箱任务继续保持 `disableFilesystemTools()` 与 `disableShellTool()`。2.0.4 `SandboxManager.release` 不管理 `externalSandbox`，生命周期由现有 Worker 的租约、取消、归档和回收账本明确控制。
- 启用沙箱后框架隐式注册 8 个工具（`read_file`、`write_file`、`edit_file`、`grep_files`、`glob_files`、`list_files`、`execute`、`deliver_artifact`），必须在 `PermissionMode.DONT_ASK` 的 `PermissionContextState` 中显式注册 `ALLOW`（正式业务写工具 `AgentToolCatalog.WRITES` 仍保持 `ASK`），且 `TaskExecutionMiddleware` 必须结合 `ExecutionLease` 的任务级 `sandbox.enabled` 校验，禁止仅按静态 `TaskKind.AGENT` 放行沙箱工具；未授权任务工具目录保持不变。
- `deliver_artifact`读取字节后调用 `ArtifactDeliveryTarget.deliver(RuntimeContext, ArtifactDeliveryRequest)`，请求携带 `byte[]`。实现有界交付目标，将当前已声明工作区文件映射到服务端预留版本，不能把模型传入的文件名当任意对象键。
- 2.0.4 的 `MarketplaceStager` 仅面向宿主机 `java.nio.file.Path`，当底层是远端沙箱（`workspaceRoot == null`）时对自定义 `AgentSkillRepository` 直接返回 `StageResult.NONE`，不会自动向 E2B 写入脚本文件。因此个人 Skill 除通过 `PersonalCodeSkillRepository`（实现 `RuntimeContextSkillRepository` 与 `LazyResourceCapable`，开放 `load_skill_through_path` 读取说明）暴露给模型外，必须由产品侧工作区装载器从绑定的已发布 `CodeArtifactVersion` 读取文件并投影到本次沙箱只读目录 `/home/user/workspace/skills/{skillSlug}/`（`chmod -R a-w`），不扫描宿主 Skills 目录，不开放通用 `skill_manage`。

兼容性缺口必须在首个 E2B 切片验证：2.0.4 创建请求只传 templateID/timeout，未暴露禁网和 metadata；默认会重试。用注入的受控 OkHttpClient 对**精确的创建端点**补 `allowInternetAccess=false`与服务端操作 metadata，设置 maxRetries=0、禁代理/重定向和秘密日志。元数据仅放随机操作/运行标识，不放用户内容。创建查找/kill 使用小型产品控制面适配，不复制命令执行 SDK。若服务端不接受这些约束或实际出网未被禁止，保持能力不可用并报告，不降级成联网沙箱。

## 6. 权限、预算与生命周期

新任务可选 `sandbox` 参数：支持显式 `enabled`、最多 5 个本人可选 `inputAssetIds`、可选 1 个固定 `reuse` 版本；本次任务已选定的 `contextDocumentIds` / `contextCaptureIds`（`agent_task_materials`）一并纳入本次沙箱 `inputs/` 授权范围。省略 `sandbox` 或 `enabled=false` 则没有代码/文件/产物工具，未在本次任务显式选定的知识材料绝不自动传入 E2B；该边界不能由网页材料、模型或 Skill 自行更改。

沿用 `agent_runs` 按 `(task_id, budget_epoch)` 跨恢复 run 累计扣减、不重置的预算机制（仅用户显式 `resume` 才递增 `budget_epoch`）；为显式启用沙箱的任务单独放宽单 `budget_epoch` 配额为 30 次模型请求、80 次工具调用、600 秒（`600000 ms`）累计活跃时长（同步调整 `agent_runs` 表检查约束、`AgentMapper` 预算 SQL 与 `HarnessAgent.maxIters(30)`），未启用沙箱的普通任务保持 12 次模型请求、32 次工具调用、300 秒不变；命令超时不超过本次剩余预算。首版每账号最多一个运行沙箱，继续受全局 Worker 并发上限约束；限额由持久记录＋Redisson协调，不能只用进程计数。E2B 模板由部署固定到不可变发布标识，不能由模型选镜像、改模板或带入环境秘密。

租约过期不证明远端命令已经停止。旧实例未确认终止时占用原账号名额；恢复者先核实/kill旧实例，再恢复checkpoint。创建及connect都受原任务绝对deadline约束，不能通过重连反复延长远端TTL。

沙箱状态：`reserved → starting → running → exporting → closing → closed`；派发前拒绝为 `failed`，派发后未知为 `unknown`。PG记录远端 ID、deadline、fencing、加密运行状态、checkpoint 和回收进度。临时未知结果不触发重试创建或重跑命令：

- 创建丢响应：按相同 metadata 查找并绑定唯一远端实例；不能确认时保留 unknown，依靠远端硬 TTL 回收，不盲目再建。
- 命令丢响应：记录未知执行，检查同一工作区/进程结果；无法核实则中断并保留最后已保存 checkpoint，不自动重复有副作用的命令。
- 归档丢响应：沿同一 operation/assetId 核实，禁止换键上传；成功但已失租的文件不可发布为当前版本。
- 浏览器断开不停止任务；显式停止、设备撤销、预算耗尽、失租触发真实远端终止。删除沙箱失败留下可重试清理记录，不能假报已销毁。
- 稳定源码及时归档。checkpoint 失败不宣称可恢复；不要只依赖框架结束回调，因为持久化/释放失败可能仅记日志。
- 等审批或中断前，在预算允许时保存受限工作区 checkpoint，然后释放沙箱。任务发生 `steer`（`goal_revision + 1`）时，旧 `goal_revision` 下未发布的 `code_artifact` 草稿失效，工作区 checkpoint 记录 `goal_revision`。重新运行从 PG 任务状态＋S3 文件恢复，不把审批暂停等同任务完成。

保留策略默认：临时 checkpoint/run 文件 7 天；已发布作品不自动过期。清理只按 `asset_ephemeral_objects` 账本逐对象执行；备份对齐 [运维手册](../../operations.md) 的停写离线备份模型（停写要求无其他应用连接，停止后端即自然停止 `SandboxRecoveryWorker` 清理任务，停写前需等待或终止活跃沙箱任务；`asset_ephemeral_objects` 过期不触发 `BackupArchive` 的 `metadata_integrity` 报错）。环境默认关闭，由 `BACKEND_AGENT_SANDBOX_ENABLED` 显式启用；E2B Key、固定 templateId 和独立状态加密主密钥均由后端私有配置提供，不覆盖现有环境文件。

本地配置已核实：用户所说 Agent-env 实际为服务端 `agent-model.env`，其中 `E2B_SANDBOX_API_KEY` 非空。实施时沿用该变量，配置优先读取 `BACKEND_AGENT_SANDBOX_E2B_API_KEY`，未设置时读取 `E2B_SANDBOX_API_KEY`。`scripts/dev.py` 与 `scripts/workspace.py` 当前会清洗子进程环境变量且 `read_private_config` 强制键集完全相等，因此需新增可选键值解析读取 `agent-model.env`，仅在 Java 后端子环境内归一化/透传 `BACKEND_AGENT_SANDBOX_E2B_API_KEY`，不传给 Web 或 reader；不要求用户重复复制 Key，不覆盖该私有文件。此核实只确认存在，不代表真实 E2B 调用已通过。

## 7. 产品 API 与交互

沿 `/api/v1/agent`、ApiResponse、可信 owner 与 no-store；路径为实施契约，类型由 OpenAPI 生成：

| 接口 | 用途 |
| --- | --- |
| `GET /sandbox/capabilities` | 配置/授权就绪、限额和缺项；无 Key/远端令牌 |
| `POST /conversations/{id}/tasks`新增可选 sandbox | 显式受理代码任务、冻结输入与版本；省略保持原行为 |
| `GET /code-artifacts?q=&cursor=&limit=` | 本人已发布作品，limit 默认20、最大50 |
| `GET /code-artifacts/{id}/versions/{version}` | 版本清单、assetId与验证状态；不返回 S3 key |
| `GET /code-artifacts/{id}/versions?cursor=&limit=` | 版本历史，供继续修改/选择旧版本 |
| `POST /code-artifacts/{id}/versions/{version}/skill` | operationId/baseRevision 发布个人 Skill，显式用户操作 |
| `POST /code-skills/{id}/revoke` | operationId/baseRevision 撤销以后装载，不删除旧文件 |

文件下载沿已有 `GET /api/v1/assets/{id}/content` 认证字节流程，源码预览按文本渲染，HTML/SVG 等不以当前应用权限执行。会话快照和 SSE 新增沙箱状态、作品引用与归档错误；SSE 新增事件名统一固定为 `sandbox_state`、`code_artifact_ready`、`code_artifact_failed`、`workspace_checkpointed`（均不超过 22 字符，适配 `agent_events.kind varchar(24)` 并与 V38 文档作品区分），同步更新 `agent_events_kind_check`、`EventPayload` 与前端 `task-stream.ts`，保留既有 sequence/重同步，不给客户端完整框架状态。

Web Composer 首期仅增加“开启代码沙箱”开关与“选择已有代码作品版本”入口，输入材料直接复用 Composer 现有的知识库文档/收集上下文选择器；API 预留可选 `inputAssetIds`，首期不在 Composer 新增独立本地文件上传选择器；普通问答不强制创建沙箱。结果卡可查看源码/依赖、预览安全格式、查看版本、继续修改与再次使用；另提供本人作品选择器，跨会话查找不依赖翻聊天历史。配置缺项时入口明确不可用。使用 `@dontskb/ui` 与现有 tokens、浅深色及移动布局，不做新的设置弹窗系统。

个人 Skill 仅从本人已发布版本产生，包含用途、入口、参数说明和固定版本引用。撤销立即阻止后续加载/执行；默认同时撤销当前未执行调用，已在执行的命令终止并按未知结果规则收尾。模型不能自行发布 Skill，不启用后台自学习或自动任务。

## 8. 切片与验收

1. 执行归档：真实 Java＋E2B执行脚本，源码与结果归档，真实前缀/回执可查，再销毁。确定性测试不需要模型或 E2B Key。
2. 跨任务复用：销毁沙箱、重启 JVM，在另一会话用原脚本字节/依赖处理新输入，产生新结果；版本竞争、归属、未知上传和失租可确定复现。
3. 恢复与 Skill：已保存检查点能继续；设备撤销与取消真实终止；Skill发布/撤销及跨端快照完整可见。

实施计划逐项落实红→绿→相关回归。隔离数据库只用显式 TEST_DATABASE_URL。实际 E2B、真实模型及真实浏览器分开报告；本地仿真传输不能冒充 E2B，浏览器窄屏不能冒充真机、物理输入法、原生壳或屏幕阅读器。

核心验收：**画图脚本生成并保存 → 销毁沙箱 → 重启后端 → 另一会话取同一版本处理新数据 → 成功归档新结果，旧版本字节不变**。

## 9. 依据

- [AgentScope E2B 2.0.4 正式 sources](https://repo.maven.apache.org/maven2/io/agentscope/agentscope-extensions-sandbox-e2b/2.0.4/agentscope-extensions-sandbox-e2b-2.0.4-sources.jar)、[Harness 2.0.4 正式 sources](https://repo.maven.apache.org/maven2/io/agentscope/agentscope-harness/2.0.4/agentscope-harness-2.0.4-sources.jar)。
- [2.0.4 E2bFilesystemSpec](https://github.com/agentscope-ai/agentscope-java/blob/v2.0.4/agentscope-extensions/agentscope-extensions-sandbox/agentscope-extensions-sandbox-e2b/src/main/java/io/agentscope/extensions/sandbox/e2b/E2bFilesystemSpec.java)、[文件交付 SPI](https://github.com/agentscope-ai/agentscope-java/blob/v2.0.4/agentscope-harness/src/main/java/io/agentscope/harness/agent/artifact/ArtifactDeliveryTarget.java)、[Skills](https://github.com/agentscope-ai/agentscope-java/blob/v2.0.4/docs/v2/zh/docs/harness/skill.md)。
- [E2B 默认联网与禁网](https://docs.e2b.dev/network/internet-access)、[暂停/恢复](https://docs.e2b.dev/sandbox/persistence)。这些是提供方当前文档，不能假定 2.0.4 SDK 已透出其全部接口。
- 当前项目：[附件](../../features/assets.md)、[Agent运行](../../agent-runtime.md)、[架构](../../architecture.md)、[测试](../../testing.md)。
