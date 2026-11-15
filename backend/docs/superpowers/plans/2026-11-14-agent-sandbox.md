# E2B 沙箱执行与可复用作品 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans，当前会话按任务顺序实施，不自动派发子 Agent。Steps use checkbox (`- [ ]`) syntax for tracking。本文件跟踪已确认计划的实施与证据，未授权提交、推送、合并或部署。

**Goal:** Agent 在 E2B 中执行和修正代码，按用户确认的 S3 目录保存可复用脚本版本与结果；沙箱销毁、JVM重启后仍可跨会话使用原版本。

**Architecture:** AgentScope Java 2.0.4提供模型工具循环、E2B执行、文件交付和Skills读取。现有agent模块负责执行授权、租约、预算、作品版本、发布回执与恢复，asset模块提供受控前缀的幂等不可变上传。PG保存权威状态，S3保存文件，Redis只协调；Web沿统一任务快照、SSE和组件接入。

**Tech Stack:** Java25、Spring MVC/Servlet、PostgreSQL/Flyway、MyBatis-Plus、Redisson、AWS S3 SDK v2、AgentScope2.0.4 E2B扩展；React/TypeScript、@dontskb/ui、生成Java OpenAPI客户端。

**Spec:** [E2B执行与作品设计](../specs/2026-11-14-agent-sandbox-design.md)。执行者必须一起阅读，设计中的数值、状态和路径均为本计划约束。

## Global Constraints

- 用户追加的部署边界优先：业务服务器不得安装或启动浏览器/Playwright驱动，不挂Docker socket。Mermaid/draw.io固定渲染放E2B私有固定模板；删除本机执行路径，不提供本地回退。前端预览保持现状。先完成下面Task0，再推进Task1–8。

- `S=/Users/donts/Desktop/DontsKb-server`；`C=/Users/donts/Desktop/DontsKb`。下文未标C的文件与命令均相对S。先检查两仓库status与相关diff，不覆盖富文本、Tavily、模型翻译器及其他既有修改。
- 只在当前Java单体agent/asset模块与客户端实现；保持Java25、MVC、JDBC、PG、Redisson、S3、opaque Bearer。长任务在现有Worker执行，不阻塞Servlet线程，不在事务中调用模型/E2B/S3。
- 只用AgentScope2.0.4正式公共API；依赖版本沿根属性收敛，Jackson2框架与Jackson3产品边界不混用。E2B默认重试、联网、状态令牌、空delete实现按设计第5节处理。
- S3真实前缀固定为`agent/{ownerId}/conversations/{conversationId}/tasks/{taskId}/{inputs|runs|snapshots}/...`与`agent/{ownerId}/artifacts/{artifactId}/versions/v{version}/{source|environment|resources|outputs}/...`。不搬迁`objects/`历史数据，不对整个前缀设置清理。
- 每包最多32文件、32MiB，单新文件与checkpoint tar最多6MiB；相对路径最多256个UTF-16单元和8段。普通任务单 `budget_epoch` 保持 12 次模型请求 / 32 次工具调用 / 300s 不变；显式开启沙箱的任务单 `budget_epoch` 放宽为 30 次模型请求 / 80 次工具调用 / 600s（`600000 ms`）累计活跃时长，跨租约恢复 run 累计扣减不重置，仅用户显式 `resume` 递增 `budget_epoch`。首版每owner同时最多1个运行沙箱，Worker总并发上限不扩大。
- 沙箱网络默认关闭；固定模板与依赖，禁止任意安装/公开端口/宿主文件/数据库/模型Key/业务Bearer。Task request不含sandbox时工具集与轻量问答保持原行为。
- 所有资产按可信owner查；任务固定版本；同operation精确重放，异内容/异目的地冲突。版本不可覆盖，发布检查fencing/goalRevision/baseVersion，S3上传成功不等于业务发布成功。
- 默认临时checkpoint/run文件7天过期，已发布作品不自动过期；`runs/` 与 `snapshots/` 落 `asset` 模块独立 `asset_ephemeral_objects` 表，不写入不可变 `assets` 主表，只清理本功能拥有且记录可回收的临时对象，过期删 S3 字节保留审计行且不破坏 `MaintenanceDatabase` / `BackupArchive` 联合备份校验；离线停写备份期间应用与 `SandboxRecoveryWorker` 停止。Skill发布需显式用户操作，不自动学习、不自动执行后台任务。
- 架构与 Checkstyle 门禁：`asset.api.placement` 保持纯 JDK 值类型（无 Jackson/Spring 依赖）以通过 `ArchitectureTest.domainMustNotDependOnFrameworks`；`agent` 模块严格遵守 `config/checkstyle-agent.xml`（禁用 `var`、所有 `if`/`for` 必带花括号、所有字段含 `private` 必写 Javadoc、record 组件必写 `@param`、单方法圈复杂度 `<= 20`、同文件重复字符串字面量 `<= 2`、Builder 对象先赋具名局部变量再传参）。
- 新增增量迁移。实施前基线为V39；实际新增V40–V43业务表、V44保留期索引及V45孤立临时上传索引，不改已应用迁移。
- 不覆盖`.env`/`agent-model.env`，不打印Key/令牌，不重启Docker Desktop、不删他人容器/卷/附件/数据库；数据库测试只用显式专用TEST_DATABASE_URL。
- `C/apps/web/src/app/capabilities.ts`的`backendCapabilities.agent=false`、`legacyAgentEnabled=false`不改。不提交、推送、合并、部署；各任务只形成可审查工作树差异。

## Review Focus

1. E2B默认联网＋重试创建，create响应丢失可能留下重复计费实例：Task3必须证明禁网、单POST、按原metadata核实、未知时不再次创建。
2. E2bSandboxState含envdAccessToken且delete为空：Task3/5必须证明加密持久、无任务/框架/日志泄漏、真实远端kill及可重试回收，而非只关闭本地对象。
3. S3成功、PG发布失败或失租，不能伪造交付成功：Task1/4必须覆盖同operation异目录冲突、未知PUT核实、CAS/fencing与重启重放。
4. “上次脚本”跨会话、并发改版本、源会话不可见：Task2/4/6必须证明owner过滤、明确版本、不可变字节、来源非级联和匹配歧义恢复。
5. 源码包中的符号链接、归档炸弹、HTML/SVG和秘密文件：Task1/4/5/6必须在读取/解压/预览前有界拒绝，失败可修正且不扩大权限。

## 文件结构与接口接缝

新增文件仅在对应任务需要时创建，禁止先建空目录。`dto/`内6参及以上对象用Builder并保留构造校验；敏感toString/Builder脱敏。文件后缀沿当前角色词汇表。

| 目录或既有入口 | 责任 |
| --- | --- |
| `asset/api/placement/`、`asset/domain/model/AssetObjectKeys.java` | 受控位置值、真实key生成；不依赖agent实现 |
| `agent/application/sandbox/`及dto/port | 代码授权、执行账本、checkpoint、取消/回收用例 |
| `agent/application/codeartifact/`及dto/port | 文件清单、版本预留、发布/装载、回执 |
| `agent/application/codeskill/`及dto/port | 本人固定版本Skill发布/撤销 |
| `agent/infrastructure/sandbox/` | 2.0.4桥接、控制面、执行状态加密、文件边界 |
| `agent/infrastructure/engine/sandbox/` | 模型工具与文件交付目标；不负责业务确认事务 |
| `agent/infrastructure/persistence/{sandbox,codeartifact,codeskill}/` | Mybatis Store、Mapper与Row |
| `agent/interfaces/http/{sandbox,codeartifact,codeskill}/` | HTTP映射与公开DTO |
| `C/apps/web/src/features/personal-agent/code/` | 文件卡、源码预览、作品选择和复用交互 |
| `HarnessFactory`、`AgentScopeEngine`、`AgentTool`、`AgentToolCatalog`、`TaskExecutionMiddleware`、`AgentWorker` | 仅接入新增能力，原ACL、预算、审批和恢复保留 |

公共用例值在各功能dto定义；基础目录全路径为`agent/src/main/java/com/donts/backend/agent/`、`asset/src/main/java/com/donts/backend/asset/`。测试目录分别为`agent/src/test/java/com/donts/backend/agent/`、`asset/src/test/java/com/donts/backend/asset/`，集成测试在`backend-app/src/test/java/com/donts/backend/integration/`。

---

## Task 0: 将现有图表渲染完整迁移E2B（先行纵向切片）

**Files:** 替换`infrastructure/content/render/ContainerArtifactRenderer.java`为`E2bArtifactRenderer.java`及受控E2B连接/协议适配，删除业务包`RenderWorker.java`和直接Playwright依赖；新增`scripts/e2b-renderer/`固定远端JS与模板构建、确定性和真实E2B验收脚本。原vendor字节/hash保留用于模板；移除本机renderer Docker启动/构建路径。更新配置、启动环境白名单与运行/测试文档。

- [x] TDD先红：真实结果解析、错误定位、全部页面、禁止任意指令/图片伪造、超量输出、创建未知不重派发、取消必须kill原沙箱、清理失败不可假报成功；静态架构测试证明业务包无Playwright、Chromium启动或docker run。
- [x] 使用2.0.4 E2B正式适配执行固定远端渲染程序；创建禁网、无环境秘密、metadata+幂等创建标识、关闭隐式重试/代理/重定向；只有固定输入数据可进入脚本。硬TTL兜底，本次实例在成功、解析错误、超时和中断后都终止；无配置明确不可用。
- [x] 模板仅带固定浏览器/Playwright、字体、vendor与固定脚本，业务机不运行浏览器；构建发生在E2B，Key只在本地构建工具/Java后端，源材料及Key不进入模板。
- [x] 真实E2B验收Mermaid中文、多页draw.io、语法错误定位、取消/超时和清理；再真实Java/PG/S3/审批链路保存PNG及源asset、确认回执与断线恢复，不能以本地mock代替真实E2B。
- [x] 生成契约仅在公开HTTP有变化时运行；保持生产开关关闭，原先既有文档/计划修订保留。此切片不宣称通用脚本保存/跨会话复用已完成，剩余Task1–8继续按依赖执行。

Task0结果：实际E2B/PG/S3/审批与Web浏览器通过，详细命令、既有规范失败和外部故障边界见[验证记录](../../verification/2026-11-14-e2b-rendering.md)。默认verify仍有既有ReasoningTextTranslator样式失败，不称全绿；该记录只代表当时的Task0；通用执行进展见下列勾选及[本轮报告](../../verification/2026-11-14-agent-sandbox.md)。

## Task 1: 受控S3寻址与独立临时对象账本（切片1基础）

**Files:** Create `asset/api/placement/{AssetPlacement,TaskFilePlacement,TaskFileArea,ArtifactFilePlacement,ArtifactFileArea}.java`、`asset/api/{AssetMaintenanceApi,TemporaryAssetView}.java`、`asset/domain/model/AssetObjectKeys.java`、`asset/domain/model/EphemeralObject.java`、`V40__asset_managed_placements.sql` 及 `asset` application/persistence 适配；Modify `asset/api/AssetUploadApi.java`、`asset/application/IdempotentAssetUploads.java`、`asset/domain/model/Asset.java`、`asset/application/AssetService.java`；Verify `backend-app/src/main/java/com/donts/backend/maintenance/{MaintenanceDatabase,BackupArchive}.java` 兼容性；Test `asset/.../AgentAssetPlacementTest.java,ManagedAssetLifecycleTest.java`、`backend-app/.../integration/ManagedAssetPersistenceTest.java`、`MaintenanceIT` 及既有 `IdempotentAssetUploadTest.java`、`S3StorageTest.java`。

**Interfaces:**
- `V40__asset_managed_placements.sql` 执行 `ALTER TABLE assets ALTER COLUMN object_key TYPE varchar(512)`（支撑 197–440+ 字符真实 S3 key），建立长期受控位置表 `asset_placements`，并建立独立临时对象表 `asset_ephemeral_objects`（`id`、`owner_id`、`operation_id`、`object_key varchar(512) UNIQUE`、`state CHECK (state IN ('stored','expired'))`、`size_bytes`、`sha256`、`expires_at`、`expired_operation_id`、`expired_at`）。
- 新增重载 `AssetUploadApi.uploadOnce(String owner, String operationId, AssetPlacement placement, String fileName, String mediaType, byte[] bytes): AssetView`；原 5 参方法保持随机 key 行为。该入口**仅接受**长期不可变位置（`TaskFileArea.INPUTS` 与 `ArtifactFilePlacement`），写入 `assets` 主表 + `asset_placements`；传入 `RUNS` / `SNAPSHOTS` 直接拒绝。
- sealed `AssetPlacement` 仅允许 `TaskFilePlacement`、`ArtifactFilePlacement`，且 `asset/api/placement/*` 保持纯 JDK 类型，不引入任何 Jackson/Spring 注解。前者字段为 `conversationId`/`taskId`/`area`/`slotId`/`relativePath`，`slotId` 分别为 `inputId`/`runId`/`checkpointId`；后者为 `artifactId`/`version`/`area`/`relativePath`。ID 均为服务端 UUID，owner 另取可信调用参数。
- `AssetObjectKeys.key(String owner, AssetPlacement placement): String` 与 `Asset.preparePlaced(..., AssetPlacement): Asset` 生成/校验；`fileName` 仍是展示名。内部幂等比较加入规范化 placement，不公开任意 key 入口。
- `AssetMaintenanceApi` 仅内部使用，定义 `putTemporary(String owner, String operationId, TaskFilePlacement placement, String fileName, String mediaType, byte[] bytes): TemporaryAssetView`、`readTemporary(String owner, String temporaryId): AssetDownload`、`expireTemporary(String owner, String operationId, String temporaryId): void`；**仅接受** `TaskFileArea.RUNS` / `SNAPSHOTS`，底层经 `asset` 模块 `ObjectStorage` 条件创建与删除，不写入 `assets` 主表。普通公开 `AssetApi` 只查询 `assets`，文章天然无法绑定临时 ID。`expireTemporary` 删除 S3 字节并将 `asset_ephemeral_objects.state` 置为 `'expired'`，保留审计元数据且不影响 `MaintenanceDatabase.inspect` + `BackupArchive` 对 `assets` 全表的联合备份校验；S3 删除丢响应沿原 ID/key 核实。不得由 `agent` 直接调用 `ObjectStorage.discardNew`。

- [x] 写失败测试：`taskAndArtifactKeysFollowConfirmedPrefixes`、`objectKeyOver160CharsPersistsCleanly`（覆盖 200–440 字符真实 S3 key）、`sameOperationDifferentPlacementConflicts`、`unknownPutReusesReservedKey`、`rejectsInvalidPathsBeforeStorage`、`expiredTemporaryObjectsDoNotBreakBackupInspection`。断言精确 S3 key、原 operation 重复不增加对象、改目录 409；`../x`、绝对路径、`a//b`、反斜杠、257 单元/9 段、NFC 重复拒绝；`AssetUploadApi` 拒绝 `RUNS`/`SNAPSHOTS`、`AssetMaintenanceApi` 拒绝 `INPUTS`/作品/普通附件；`expireTemporary` 删 S3 字节后保留审计行且 `MaintenanceDatabase.inspect` + `BackupArchive` 校验通过。
- [x] 运行红：`./mvnw -q -pl asset,backend-app -am -Dspotless.check.skip=true -Dtest='AgentAssetPlacementTest,ManagedAssetLifecycleTest,IdempotentAssetUploadTest' -Dsurefire.failIfNoSpecifiedTests=false test`；新增寻址与临时对象测试因缺接口或原 `varchar(160)` 失败，记录原因。
- [x] 最小实现重载、独立临时对象账本与键策略，保留原 `putNew` 条件创建、原 ID 核实、6MiB 校验及失败不删未知对象。比较持久候选的 placement/key，不能只比较 SHA/大小/文件名。不得让 `agent` 直接引用 `ObjectStorage` 或 S3 客户端。
- [x] 重跑上述测试绿；再跑 `AssetFlowTest,AssetProtocolTest,S3StorageTest,DirectUploadFlowTest,DirectUploadCleanupTest` 同样的 Maven 选择，证明旧附件 key/配额/直传不变。
- [x] 给专用 PG/S3 测试增加 V40 扩容与双表登记、实际 prefix 列举、GET 摘要、临时过期断言及 `MaintenanceIT` 联合备份校验回归；仅在本次创建的桶/容器运行，不把 mock 调用计作 S3 通过。同步附件专题“内部受控位置”说明，执行触碰文件格式与 diff 检查，不提交。

## Task 2: 任务代码授权、沙箱配额与作品版本持久模型（切片1基础）

**Files:** Create `application/sandbox/{SandboxRuns,dto/SandboxOptions,dto/SandboxRun,dto/SandboxTaskView,port/SandboxStore}.java`、`application/codeartifact/{CodeArtifacts,dto/CodeArtifactManifest,dto/CodeArtifactRef,dto/CodeArtifactVersion,dto/CodeArtifactReceipt,port/CodeArtifactStore}.java`；对应`infrastructure/persistence/`实现；Create `V41__agent_sandbox_and_code_artifacts.sql`。Modify `application/task/AgentService.java`、`TaskStore.java`、`infrastructure/persistence/task/{AgentMapper,MybatisTaskStore}.java`、`interfaces/http/conversation/dto/CreateTaskRequest.java`；Test `SandboxAdmissionTest,CodeArtifactVersionTest`及`integration/SandboxPersistenceTest.java`。

**Interfaces:**
- `SandboxOptions(boolean enabled,List<String> inputAssetIds,CodeArtifactRef reuse)`；CodeArtifactRef为`(String artifactId,int version)`。受理时校验最多5资产、总预算、归属与已发布版本；任务已选 `contextDocumentIds` / `contextCaptureIds`（`agent_task_materials`）与可选 `inputAssetIds` 共同构成本次沙箱授权输入，清单参与原 task operation 幂等指纹，新增可选参数保持旧请求行为。`steer`（`goal_revision + 1`）更新 `session_digest` 并使旧 `goal_revision` 未提交代码作品草稿失效。
- `V41__agent_sandbox_and_code_artifacts.sql` 除创建沙箱授权、运行与代码作品表外，同步迁移：(1) 更新 `agent_runs` 检查约束：`model_requests BETWEEN 0 AND 30`、`tool_calls BETWEEN 0 AND 80`；(2) 更新 `agent_events_kind_check`：在 `V35` 既有 `('task','message_delta','thinking_delta','result','error','activity','approval')` 基础上新增 `'sandbox_state','code_artifact_ready','code_artifact_failed','workspace_checkpointed'`（均 `<= 22` 字符，适配 `kind varchar(24)`）。
- `AgentMapper` 的 `reserve`、`reserveTool`、`heartbeat`、`finishRun`、`expire` 按任务是否显式启用沙箱动态应用单 `budget_epoch` 上限（启用沙箱：`30` 次模型请求 / `80` 次工具调用 / `600000 ms`；未启用沙箱：维持 `12` / `32` / `300000 ms` 零变化）。
- TaskStore新增带末尾`SandboxOptions`的enqueue/admitted重载，原签名委托禁用选项；任务上下文与受理同事务保存。`SandboxStore.options(String owner,String taskId): SandboxOptions`按task读取冻结值；不扩大ExecutionLease构造器。enabled=false同时带输入或reuse为无效请求，不能产生含糊授权。
- `SandboxRuns.begin(ExecutionLease lease): SandboxRun`；`SandboxRuns.authorize(ExecutionLease lease,String sandboxRunId): void`；`SandboxRuns.state(ExecutionLease lease): SandboxTaskView`。初次无sandbox授权不得begin。
- `CodeArtifacts.reserve(ExecutionLease lease,CodeArtifactManifest manifest,String operationId,Integer baseVersion): CodeArtifactVersion`；`CodeArtifacts.get(String owner,CodeArtifactRef ref): CodeArtifactVersion`。manifest包含可选既有artifactId、入口、固定templateId/运行时标识、文件角色/相对路径/工作区路径与期望摘要；校验由用例承担，SDK对象不进入dto。
- Store持久化task-code-context、sandbox-runs、code-artifacts、versions、files、operations；预留/发布分离。FK与owner约束严格，来源会话/任务关系不级联删除作品。所有新对象带显式@JsonInclude和Builder规则，且 `agent` 模块严格遵守 `checkstyle-agent.xml`（无 `var`、字段 Javadoc、record `@param`）。

- [x] 先写红：`codeRequiresExplicitAdmission`、`admissionReplayIncludesInputsAndReuseVersion`、`ownerCannotSelectOtherOwnersAssetOrArtifact`、`versionReservationIsMonotonicAndCasBound`、`unpublishedVersionCannotLoad`。断言无授权工具目录不变、异输入operation冲突、跨owner404、并发baseVersion仅一个发布、空版本号允许但旧字节不变。
- [x] 运行红：`./mvnw -q -pl agent,backend-app -am -Dspotless.check.skip=true -Dtest='SandboxAdmissionTest,CodeArtifactVersionTest,SandboxPersistenceTest' -Dsurefire.failIfNoSpecifiedTests=false test`；无TEST_DATABASE_URL时持久化测试不得回退日常DB，随后用Task8新增专用脚本运行真实红/绿。
- [x] 增量建表/实现domain与Store；权威会话身份由ExecutionIdentity取得，所有publish/状态变化走`TaskStore.fenced(lease,...)`；远程操作不放入此事务。task request省略sandbox维持原幂等与工具集。
- [x] 增加真实PG并发与进程重开测试：先在V40缺Agent表红，再迁移V41绿，检查owner、版本CAS、operation回执与来源关联独立；只用本次专用TEST_DATABASE_URL。
- [x] 重跑新增测试及`TaskPolicyTest,UnifiedHarnessTest,FrameworkResumeTest`相关回归；记录快照DTO新增字段/契约待Task6正式生成，工作树不提交。

## Task 3: AgentScope E2B受控执行与任务级工具隔离（切片1执行）

**Files:** Modify `pom.xml`、`agent/pom.xml`、`backend-app/src/main/resources/application.yaml`、`scripts/dev.py`、`scripts/workspace.py`；Create `infrastructure/sandbox/{E2bSessionBridge,E2bRunSession,FencedSandbox,E2bControlClient,E2bCreatePolicy,SandboxStateVault,SandboxProperties}.java`、`application/sandbox/port/SandboxControl.java`；Modify `HarnessFactory.java,AgentScopeEngine.java,AgentTool.java,AgentToolCatalog.java,TaskExecutionMiddleware.java`；Test `Sandbox204ContractTest,SandboxTransportTest,SandboxSecurityTest,SandboxHarnessTest`。

**Interfaces:**
- 固定依赖`io.agentscope:agentscope-extensions-sandbox-e2b:2.0.4`。只登记并实际引入这个扩展，不新增Node代理或通用E2B SDK。
- `E2bSessionBridge.open(ExecutionLease lease): E2bRunSession`；E2bRunSession为基础设施AutoCloseable，提供 `sandbox(): FencedSandbox` 与 `context(): SandboxContext`（`SandboxContext.externalSandbox(fencedSandbox)`），不返回产品HTTP。FencedSandbox实现已核对的Sandbox委托接口，命令前后核实活动身份/lease，并保留有界输出与取消。
- `HarnessFactory.sandboxAgent(...)` 装配（针对 `2.0.4` 字节码约束）：设置 `.maxIters(30)`、`.abstractFilesystem(new PinnedSandboxFilesystem(fencedSandbox))`、保留正式SDK按`AbstractSandboxFilesystem`自动注册`ShellExecuteTool`（2.0.4无`enableExecuteTool()`方法）、`.artifactDeliveryTarget(deliveryTarget)`（**严禁**与 `.sandboxFilesystemSpec(...)` 混用，**严禁**在未传 `abstractFilesystem` 时开启文件工具以免回退宿主机 `LocalFilesystemSpec`），并在 `RuntimeContext` 传入 `SandboxContext.externalSandbox(fencedSandbox)`；非沙箱任务继续保持 `disableFilesystemTools()` 与 `disableShellTool()`。将框架隐式注册的 8 个工具（`read_file`、`write_file`、`edit_file`、`grep_files`、`glob_files`、`list_files`、`execute`、`deliver_artifact`）纳入 `AgentTool` / `AgentToolCatalog` 沙箱工具集；在 `PermissionContextState`（`PermissionMode.DONT_ASK`）中为沙箱工具显式配置 `PermissionBehavior.ALLOW`，正式业务写工具 `AgentToolCatalog.WRITES` 保持 `ASK`。
- `SandboxControl.findCreation(String operationId): List<RemoteSandboxRef>`、`kill(String remoteId): void`用于产品核实/回收；RemoteSandboxRef只有远端ID、原随机operation和状态，不带token。
- `SandboxStateVault.seal(String owner,String runId,String frameworkJson): String`、`open(...): String`；独立配置`BACKEND_AGENT_SANDBOX_STATE_MASTER_KEY`，缺失时能力不可用。
- 后端配置新增`BACKEND_AGENT_SANDBOX_ENABLED=false`、`BACKEND_AGENT_SANDBOX_E2B_API_KEY`、`BACKEND_AGENT_SANDBOX_TEMPLATE_ID`及上述主密钥；API/domain固定受控值，不接受用户自定义远端端点。模板为预装Python/Node依赖的不可变发布ID。
- 用户现有私有配置已核实为`S/agent-model.env`的非空`E2B_SANDBOX_API_KEY`。YAML使用`${BACKEND_AGENT_SANDBOX_E2B_API_KEY:${E2B_SANDBOX_API_KEY:}}`兼容读取；不改原文件、不要求复制Key。`scripts/workspace.py` 的 `clean_environment()` 会剥离未白名单变量，且 `scripts/dev.py` 的 `read_private_config()` 强制键集完全匹配，需在两脚本新增可选键值读取逻辑解析 `S/agent-model.env`，仅在 Java 后端子环境内归一化/透传 `BACKEND_AGENT_SANDBOX_E2B_API_KEY`（Web/reader 与本地预览启动器不得继承该值）。测试脚本的env-file读取白名单也须包含此别名。

- [x] 核对正式sources/POM/二进制公共签名，写红契约测试：`sdkDeleteDoesNotCountAsRemoteTermination`、`createHasNoImplicitRetryAndDisablesEgress`、`stateTokenIsEncryptedAndNotLogged`、`creationUnknownDoesNotDispatchAgain`、`nonSandboxTaskRejectsSandboxToolsEvenUnderAgentKind`。SandboxSecurityTest另断言已有Key别名可绑定、显式BACKEND变量优先。脚本单测断言Key只进入Java子环境。本地传输服务精确检查创建只有一次POST、禁网字段/metadata、重定向拒绝、原operation查找绑定；不以最新SDK行为推断。
- [x] 运行红：`./mvnw -q -pl agent,backend-app -am -Dspotless.check.skip=true -Dtest='Sandbox204ContractTest,SandboxTransportTest,SandboxSecurityTest,SandboxHarnessTest' -Dsurefire.failIfNoSpecifiedTests=false test`；先证明未接能力或默认重试/联网导致目标断言失败。
- [x] 接SDK及受控OkHttpClient：精确POST /sandboxes才补`allow_internet_access=false`和原operation metadata，maxRetries=0，无代理/跳转/秘密日志。未知创建先查metadata；无法确认保持unknown和原硬TTL，不再POST。JSON只在边界经现有JsonUtils/JDK值传递，不在产品注入Jackson2 mapper。
- [x] 用 `HarnessFactory.sandboxAgent`（`PinnedSandboxFilesystem` + `externalSandbox`）接入现有 Harness；仅有 sandbox 授权任务挂载并放行 8 个沙箱工具及个人 Code Skill，**禁止**仅按静态 `TaskKind.AGENT` 放行。`TaskExecutionMiddleware` 结合 `ExecutionLease` 的任务级 `sandbox.enabled` 校验并先 reserve 预算，不将沙箱内工作区写入套用文章 ASK；文章/MCP 正式写规则不变。所有工具运行均在可取消的后台执行上下文。
- [x] 跑绿及`Harness204Test,AgentToolPolicyTest,UnifiedHarnessTest,ModelBoundaryTest,ArchitectureTest,ModuleTopologyTest`；依赖tree与最终JAR核查Jackson/OkHttp/Reactor收敛。必须证明真实取消调用远端kill，而非仅取消本地订阅。
- [x] 在真实E2B单独验收创建/执行/禁网/kill；Key仅从私有环境读取，无Key时列未验证并保持开关关闭。此时先用HTTP/Java入口验证执行，UI不提前宣称可用。同步依赖/配置文档，不提交。

## Task 4: 文件交付、不可变发布与跨会话装载（切片1交付＋切片2）

**Files:** Create `infrastructure/engine/sandbox/{CodeArtifactTools,AssetArtifactDeliveryTarget}.java`、`infrastructure/sandbox/WorkspaceFiles.java`；Complete `application/codeartifact/CodeArtifacts.java`及Store；Modify `AgentTool.java,AgentToolCatalog.java,HarnessFactory.java,AgentWorker.java`；Test `CodeArtifactDeliveryTest,CodeArtifactReservationTest,CodeArtifactReuseTest,CodeArtifactTargetTest`、`integration/CodeArtifactPersistenceTest.java`。

**Interfaces:**
- 新模型工具固定命名：`prepare_code_artifact`预留并冻结文件清单，`commit_code_artifact`发布，`find_code_artifacts`本人检索，`load_code_artifact`按artifactId/version装载；文件字节交付复用框架`deliver_artifact`。工具常量由enum定义，名称不再散落Set.of。
- `CodeArtifacts.receive(ExecutionLease lease,String draftId,String relativePath,byte[] bytes): AssetView`按预留清单生成Task1 placement，稳定operation绑定draftId＋路径；`CodeArtifacts.commit(ExecutionLease lease,String draftId): CodeArtifactReceipt`仅全清单已完成才发布；`load(ExecutionLease lease,CodeArtifactRef ref): CodeArtifactVersion`先冻结/授权再经WorkspaceFiles装载。
- `AssetArtifactDeliveryTarget.deliver(RuntimeContext,ArtifactDeliveryRequest): ArtifactDeliveryResult`只接当前run已prepare的工作区文件，以source路径查目标角色/相对路径；fileName/force不允许改归属或覆盖。无prepare、跨run、摘要改变/超量返回可修正错误。
- `WorkspaceFiles.importInputsAndReuse(ExecutionLease lease,CodeArtifactVersion reuse): void` 在沙箱会话初始化时，将本次任务的 `agent_task_materials`（导出只读文档/收集快照与 `inputs/manifest.json`，必要时经 `TaskFileArea.INPUTS` 存证）及可选 `inputAssetIds` 从 `AssetApi` 有界读并验证 SHA 后投影至只读 `/home/user/workspace/inputs/`，并按 `reuse` 装载固定不可变 `CodeArtifactVersion`；`exportDeclared(...)`只读普通文件，拒绝链接、设备文件、越界和敏感文件。

- [x] 写红：`deliveredFileNeedsCommittedReceipt`、`unknownUploadUsesOriginalOperation`、`fencedPublisherCannotCompleteVersion`、`sameNameForceCannotOverwrite`、`reuseInDifferentConversationPreservesSourceHash`、`sourceConversationIsNotArtifactOwner`。断言S3成功而PG失败不ready，重启沿原operation恢复，跨会话源码/依赖hash完全相同，旧版本仍可读。
- [x] 写边界红：空/重复路径、清单改变、单文件6MiB+1、33文件、总量32MiB+1、符号链接指向秘密文件、缺源码/环境说明、未退出成功却被标记运行成功。错误带code/path/expected供模型修正，不无限换ID绕预算。
- [x] 运行红：`./mvnw -q -pl agent,backend-app -am -Dspotless.check.skip=true -Dtest='CodeArtifactDeliveryTest,CodeArtifactReservationTest,CodeArtifactReuseTest,CodeArtifactTargetTest,CodeArtifactPersistenceTest' -Dsurefire.failIfNoSpecifiedTests=false test`。
- [x] 实现prepare→deliver每文件→commit；当前run仅一个活动draft，跨run只能恢复持久draft不能自动新建同副作用。任务完成前检查声明的交付是否齐全；没有文件目标的计算问答可正常完成，若当前 `goalRevision` 已 `prepare_code_artifact` / `deliver_artifact` 但未 `commit_code_artifact`，先返回可修正提示引导模型提交，仍未提交则阻塞为 `code_artifact_incomplete`。成功退出和质量核验分开显示。
- [x] 实现检索与装载：已发布且本人版本才可用；匹配不唯一由模型澄清；固定模板/依赖记录随版本恢复，不依靠重生成代码。`baseVersion`冲突保留本次候选，不能覆盖新版本。给snapshot/event增加已发布引用，但不放完整文件字节。
- [x] 专用PG/S3与真实JAR验收绿：执行→归档→kill→JVM重启→另一会话装载原版本处理新数据，列举真实S3前缀并核对两次源码hash。Task8真实E2B模式另跑，仿真传输只报告确定性工具循环；补相关文章/审批回归，不提交。

## Task 5: checkpoint、租约恢复与可靠回收（切片3基础）

**Files:** Create `application/sandbox/WorkspaceCheckpoints.java`、`infrastructure/sandbox/BoundedWorkspaceArchive.java`、`infrastructure/execution/sandbox/SandboxRecoveryWorker.java`；Complete `SandboxRuns`与Store；Create `V42__agent_workspace_checkpoints.sql`；Modify `agent/pom.xml`、`AgentWorker.java`、`TaskLifecycle.java`及`ApprovalResumption.java`必要接点；Test `WorkspaceCheckpointTest,SandboxAccessTest,SandboxCheckpointRecoveryTest,SandboxRunsTest,SandboxCommandReplayTest`、`integration/CodeArtifactPersistenceTest.java`。

**Interfaces:**
- `WorkspaceCheckpoints.save(ExecutionLease lease): CheckpointView`、`restore(ExecutionLease lease,String checkpointId): void`；`CheckpointView` 含 `temporaryObjectId`（关联 `asset_ephemeral_objects`）、SHA、runId、`goalRevision`、fencing、固定模板标识和 saved 状态，不含框架秘密；任务发生 `steer` 后，旧 `goalRevision` 下未提交的代码作品草稿不跨版本复活。
- `SandboxRuns.requestClose(String owner,String sandboxRunId,String reason): void`、`reconcile(String sandboxRunId): void`、`recoverExpired(): void`；RecoveryWorker按持久账本领取有租约清理，终止外部调用在事务外，完成后CAS记录。
- V42 记录 checkpoint 临时对象引用（`temporaryObjectId`）、加密框架连接状态、清理对象与重试。已发布作品无临时到期字段；临时 `runs/`、`snapshots/` 对象默认 7 天，仅已证明不再需要/无活动引用才能经 Task 1 `AssetMaintenanceApi.putTemporary` / `readTemporary` / `expireTemporary` 读写与过期，不走 `AssetUploadApi`、不进入不可变 `assets` 主表、也不绕过 `asset` 公共边界直接删 S3。

- [x] 写红：`cancelKillsRemoteAndLeavesSavedVersion`、`revokedSessionStopsNextCommandAndTerminatesSandbox`、`expiredFenceCannotPublishCheckpoint`、`cleanupFailureRetriesOriginalRemoteId`、`archiveFailureDoesNotAdvertiseResume`、`oversizedOrTraversalArchiveRejectedBeforeExtraction`。
- [x] 写预算/未知红：未派发预算耗尽为failed而非unknown；派发后命令丢响应标unknown，不自动再执行；远端创建未知查同metadata且硬TTL仍生效；`TaskPolicyTest` / `SandboxRunsTest` / `SandboxPersistenceTest` 覆盖普通任务 `12 / 32 / 300s` 与沙箱任务 `30 / 80 / 600s` 边界，以及租约过期恢复 run 在同一 `budget_epoch` 下累计扣减不重置、仅用户显式 `resume` 才递增 `budget_epoch`；每owner最多1运行槽，多JVM竞争只一个成功，旧远端未证明停止前不释放名额。create/connect重放均不能突破原绝对deadline。
- [x] 运行红：`./mvnw -q -pl agent,backend-app -am -Dspotless.check.skip=true -Dtest='WorkspaceCheckpointTest,SandboxAccessTest,SandboxCheckpointRecoveryTest,SandboxRunsTest,SandboxCommandReplayTest' -Dsurefire.failIfNoSpecifiedTests=false test`。IT必须在Task8专用环境另跑，缺环境不算绿。
- [x] 实现有界tar导出/恢复：agent直接声明当前根pom已选的Apache Commons Compress 1.28.0，核实发布包API后使用，不依赖knowledge内部归档类。读取/解压前检查entry数量/总大小/路径/类型，禁链接，不打包依赖缓存和秘密。临时字节统一经 `AssetMaintenanceApi.putTemporary` / `readTemporary` / `expireTemporary` 读写与清理，不写 `AssetUploadApi`。checkpoint已保存后才标记可恢复；失败保留最后有效checkpoint。
- [x] 停止、撤销、失租、预算超限接真实终止，响应丢失核实原remoteId；关闭失败留下closing/unknown待回收。不在framework close回调中吞异常当业务成功。审批暂停前有限归档，browser disconnect不触发cancel；新run从冻结checkpoint恢复。
- [x] 跑绿及真实PG/Redis/E2B断线与JVM中断验收；清理器暂停/重试、不会删除artifacts前缀或其他测试资源均有断言。补备份恢复说明，保留加密主密钥而不把其当测试产物，不提交。

## Task 6: 正式HTTP、SSE契约、Web结果与复用入口（切片1/2用户流程）

**Files:** Create `interfaces/http/{sandbox/SandboxController,codeartifact/CodeArtifactController}.java`、`application/codeartifact/CodeArtifactQuery.java`、`backend-app/.../http/SandboxHttpContractTest.java`；Modify `application/conversation/dto/EventPayload.java`、`application/conversation/ConversationEvents.java`、conversation/task snapshot DTO 及 `backend-app/.../static/openapi.yaml`、`OpenApiContractTest.java`；C新增 `apps/web/src/features/personal-agent/code/code-artifact-api.ts`、`code-artifact-card.tsx`、`code-artifact-picker.tsx`、`code-source-viewer.tsx`；Modify `personal-agent-api.ts,task-stream.ts,agent-conversation.tsx,composer/agent-composer.tsx,messages/task-message.tsx`与统一设置相关已有入口；对应C单测（含 `task-stream` 事件解析测试）和`apps/web/scripts/agent-sandbox-acceptance.mjs`。

**Interfaces:**
- 实现设计第7节前五条API；query为owner过滤游标页，默认20、最大50；元数据视图无S3 key、远端token与环境秘密。跨owner统一404，配置缺项不提前受理代码任务。
- `CodeArtifactQuery.list(owner,q,cursor,limit): CodeArtifactPage`、`get(owner,ref): CodeArtifactVersion`、`versions(owner,id,cursor,limit): CodeArtifactVersionPage`；source文件按assetId沿既有authenticated content接口读取。
- ConversationSnapshot任务项增加`SandboxTaskView sandbox`与`List<CodeArtifactSummary> codeArtifacts`；事件代码统一为 `sandbox_state`、`code_artifact_ready`、`code_artifact_failed`、`workspace_checkpointed`（`<= 22` 字符），沿现有 sequence 重放及 snapshot 重同步，**同步更新** `EventPayload`、OpenAPI schema 与 `C/apps/web/src/features/personal-agent/task-stream.ts` 的 `EVENT_KINDS` 白名单（防止未知 `kind` 抛 `TaskResyncRequired`）。TaskStore增加类型化`sandboxEvent(ExecutionLease lease,SandboxEventView event): void`，实现仅允许此事件枚举。
- C API 从生成 BackendComponents 取类型；Web Composer 首期仅增加“开启代码沙箱”开关与“复用已有代码作品版本（`reuseRef`）”选择，输入材料沿用 Composer 现有知识库文档/收集上下文选择器（`contextDocumentIds` / `contextCaptureIds`）；HTTP 请求体与生成客户端预留可选 `inputAssetIds`，**首期不在 Composer 新做独立本地文件上传选择器**；普通问答请求不带 sandbox。代码能力不可用时显示缺项，不用 fixture 填充结果。

- [x] HTTP先红：未认证401、跨owner404、无Key/主密钥/模板不能受理、unknown字段400、分页边界、operation异输入409、源码内容使用已有鉴权下载、snapshot/SSE不含秘密。
- [x] UI先红：代码授权默认关闭；选旧版本再另设备发布不切换；无个人作品空态可操作；冲突/断网保留选择；再次使用在新任务绑定原版本；源码/HTML/SVG以纯文本或既有隔离预览显示，不执行任意应用同源脚本。
- [x] 运行红：服务端`-Dtest='SandboxHttpContractTest,OpenApiContractTest'`，C运行`corepack pnpm --filter @dontskb/web test -- tests/unit/features/personal-agent/code/`；确认失败原因是缺契约/组件。
- [x] 实现HTTP、生成类型、Web最小流程与错误恢复。controller只映射；用户能从结果查看源码/依赖/版本，选择继续修改或再次使用；保留轻量composer、焦点和固定输入区，复用@dontskb/ui和真实tokens。
- [x] 在C执行`corepack pnpm --filter @dontskb/api-client backend:generate --source /Users/donts/Desktop/DontsKb-server/backend-app/src/main/resources/static/openapi.yaml`与`node apps/cli/scripts/generate-java-content-schema.mjs`，纳入镜像/类型/schema，禁止手改；随后Web定向、全量test/check/build及API-client/CLI相关回归。
- [x] 真实Java＋浏览器验收保存/源码/版本冲突/断网/停止与恢复；桌面和窄屏浅深色、长源码滚动、composer固定、焦点/IME事件顺序留截图；认证禁trace/HAR。生产flags不改，不把截图当物理输入法/真机/屏幕阅读器验收。

## Task 7: 从固定作品发布/撤销个人Skill及沙箱只读投影（切片3）

**Files:** Create `application/codeskill/{CodeSkills,dto/CodeSkillCommand,dto/CodeSkillView,port/CodeSkillStore}.java`、`infrastructure/engine/sandbox/PersonalCodeSkillRepository.java`及Store/HTTP映射；Modify `infrastructure/sandbox/WorkspaceFiles.java`、`HarnessFactory.java`、`AgentToolCatalog.java`；Create `V43__agent_code_skills.sql`；Modify C作品卡与统一Agent设置入口；Test `CodeSkillPolicyTest,CodeSkillHarnessTest`、`integration/CodeArtifactPersistenceTest.java`与C代码Skill单测。

**Interfaces:**
- `CodeSkills.publish(String owner,CodeSkillCommand command): CodeSkillView`；command含operationId/baseRevision/artifactRef/name/description/entrypoint/参数说明；仅本人已发布源码版本可绑定，所有字段校验后生成Skill说明，不接受模型直接发布。
- `CodeSkills.revoke(String owner,String id,String operationId,long baseRevision): CodeSkillView`；`active(String owner): List<CodeSkillView>`。发布与撤销操作精确重放，撤销不删历史文件。
- 针对 `2.0.4` `MarketplaceStager` 在远端沙箱（`workspaceRoot == null`）直接返回 `StageResult.NONE` 的局限，采用双层只读投影：
  1. `PersonalCodeSkillRepository` 实现 `RuntimeContextSkillRepository` 与 `LazyResourceCapable`（按 `RuntimeContext.getUserId()` 严格匹配可信 `ownerId` 且 `status = 'active'` 过滤，`save`/`delete` 拒绝），并将 `load_skill_through_path` 纳入沙箱任务的 `AgentToolCatalog` 与 `PermissionBehavior.ALLOW`；
  2. 由 `WorkspaceFiles` 在沙箱任务启动（或按需加载前重核未 `revoke`）时，从绑定的已发布 `CodeArtifactVersion` 经 `AssetApi` 有界读取源码与资源文件，解包投影至本次 E2B 沙箱只读目录 `/home/user/workspace/skills/{skillSlug}/`（剥离写权限 `chmod -R a-w`，禁符号链接），使 `execute` 可直接运行固定版本脚本，不依赖仅支持宿主机 `Path` 的 `MarketplaceStager`。Skill文件本身不带额外权限，load/exec前重核撤销与ACL。

- [x] 先红：`skillRequiresExplicitOwnerPublication`、`draftAndOtherOwnerVersionCannotPublish`、`revocationBlocksCachedLoadAndPendingExecution`、`skillCannotEnableNetworkOrBusinessWrites`、`publicationReplayIsStable`。
- [x] 运行红：`./mvnw -q -pl agent,backend-app -am -Dspotless.check.skip=true -Dtest='CodeSkillPolicyTest,CodeSkillHarnessTest' -Dsurefire.failIfNoSpecifiedTests=false test`；C新增卡片/撤销交互测试先红。
- [x] 最小接入发布/撤销API、V43与只读仓库；不打开通用skill_manage、宿主扫描、自动晋升、curator或自动任务。普通任务无sandbox授权不能因为有Skill而得到execute能力。
- [x] 跑绿＋真实JAR核对下一模型请求看见正确Skill/固定版本；撤销后下次加载和未执行调用拒绝，已执行命令真实终止。补分页/跨owner/operation/CAS测试及HTTP schema后再次正式生成。
- [x] Web复用统一设置与作品卡，显示固定版本与撤销；不要求用户每次手工下载源码。真实浏览器恢复/权限变化验收，相关回归与文档/diff检查后留工作树，不提交。

## Task 8: 隔离脚本、真实E2B验收与交付报告（贯穿各切片）

**Files:** Create `scripts/test_agent_sandbox.py`、`scripts/agent_sandbox_acceptance.py`、`scripts/tests/test_agent_sandbox_protocol.py`；Modify `scripts/test_agent.py`（仅新增明确sandbox场景，不破坏已有场景）及C浏览器脚本；Create `docs/features/agent-sandbox.md`、`docs/verification/2026-11-14-agent-sandbox.md`；Modify `docs/{agent-runtime,dependencies,operations,testing,README}.md`及C受影响专题。

**Interfaces / commands to implement:**

```sh
# S；自建本次PG/Redis/S3，显式TEST_DATABASE_URL，无模型/E2B Key可跑
python3 scripts/test_agent_sandbox.py --client-root /Users/donts/Desktop/DontsKb
# 真实E2B；只读取既有私有env文件，不打印、不覆盖，省略Key明确失败
python3 scripts/test_agent_sandbox.py --client-root /Users/donts/Desktop/DontsKb --real-e2b --env-file /absolute/private/agent-model.env
# 真实模型另行显式启用；与synthetic transport报告分离
python3 scripts/test_agent_sandbox.py --client-root /Users/donts/Desktop/DontsKb --real-e2b --real-model --env-file /absolute/private/agent-model.env
```

默认无Key模式执行真实PG/S3业务归档测试和HTTP/浏览器受理拒绝；syntheticSandbox=true表示未验证真实沙箱，不用合成执行冒充远端E2B。真实模式证据标记realSandboxVerified/modelVerified与实际provider；只销毁本次创建且有operation标签的资源，提供方Key不进子前端环境。

- [x] 脚本先红：缺显式测试连接失败、真实模式缺Key失败、模拟创建丢响应仅一次POST、状态token不进日志、真实/合成标签不可混淆；`python3 -m unittest discover -s scripts/tests`跑红后最小实现绿。
- [x] 从Task1起提供专用数据库入口`--database-only --test-class ManagedAssetPersistenceTest`，Task2改选SandboxPersistenceTest，Task4可选CodeArtifactPersistenceTest，Task5检查点/保留期和Task7技能复用CodeArtifactPersistenceTest的真实适配测试；不保留不存在的占位测试类，白名单固定。支持`--schema-target`证明V39缺寻址元数据、V40缺Agent表后逐次红绿；禁止回退现有库。
- [x] 每切片定向Maven与真实适配先绿，记录红→绿日志。全部完成后在S运行`./mvnw verify`、完整`python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb`及上述sandbox脚本。无法运行真实模型/E2B时保留未验证，不替换成fixture后宣称验收。
- [x] 核心真实验收：固定模板生成画图脚本→源码/结果归档→列举用户选定真实S3层级→kill并核实实例不存在→JVM重启→另一会话原版本处理新输入→源码hash相同且输出不同→旧版本仍可读；再覆盖未知PUT、版本冲突、预算耗尽、取消、撤销、失租与有界恢复。另须执行两项强制门禁核验：(1) 临时 `runs/`、`snapshots/` 执行 `expireTemporary` 清理 S3 字节后，`MaintenanceIT` / `maintenance.py backup` 完整性核验仍通过；(2) 未开启沙箱的普通 `AGENT` 任务调用 `execute` / `write_file` 被拒绝且保持 `12 / 32 / 300s` 预算不变。
- [x] C运行Web全量test/check/build、API-client test/check、CLI test/check、改动文件Biome；保留真实浏览器桌面/窄屏浅深色/长内容/冲突/断线恢复截图。无需新建测试去镜像低影响copy，重点验证事件与真实跨端快照。
- [x] 仅对触碰Java跑Spotless；S运行`python3 -m unittest discover -s scripts/tests`、`python3 scripts/check_docs.py`；C运行`corepack pnpm check:docs`；两仓库`git diff --check`。重新生成后验证镜像一致、生成无漂移、flags关闭、秘密扫描安全。
- [x] 报告正常完整命令的真实结果。若有既有并行基线失败，例如当前受保护ReasoningTextTranslator样式，不覆盖、不悄悄排除；单列原始失败及定向通过，过滤运行必须显式说明，禁止声称全部绿。
- [x] 完成文档、证据目录、迁移清单、API和未验证边界；按实际切片勾选计划。执行期间需要评审时按届时授权安排，不自动派发多Agent，不提交/推送/部署。

## 完成定义与本次计划自查

- 不能以“E2B能运行print”宣称交付：必须完成持久保存、销毁后复用、正式回执和可操作UI。
- 普通问答不创建沙箱；生产入口关闭；无Key确定性测试可独立运行；没有真实E2B证据时明确不开放其生产能力。
- 设计覆盖：目录/附件→Task1；授权/表与版本→Task2；框架/真实E2B边界→Task3；交付/复用→Task4；预算/取消/恢复/清理→Task5；协议/前端→Task6；Skill→Task7；全部真实验证→Task8。
- 自查已对齐所有接口名和32文件/32MiB/6MiB/5输入等数值；每条Review Focus均有对应红测试。大文件流式交付、任意依赖联网安装、完整内存快照加速、独立作品编辑器、终端、自动学习与定时任务均明确后置。
- 当前进度以各Task勾选和验证报告为准；Task0–8实现与本轮验证已完成，真实模型和E2B跨JVM复用、浏览器、保留期与回收均有证据；标准verify的既有样式失败和一次模型失败单列，不视为所有默认命令全绿。没有提交、推送或部署。

实施核对：上文描述性用例名对应实际测试方法，实际执行类和红→绿日志以[验证记录](../../verification/2026-11-14-agent-sandbox.md)为准。最终独立评审的临时归档崩溃清理、不可用草稿开关与Skill重激活上限均先补失败测试，再最小修复；V45只新增原上传操作扫描索引。
