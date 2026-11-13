# E2B 沙箱执行与可复用作品 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans，当前会话按任务顺序实施，不自动派发子 Agent。Steps use checkbox (`- [ ]`) syntax for tracking。本文件只规划，未授权提交、推送、合并或部署。

**Goal:** Agent 在 E2B 中执行和修正代码，按用户确认的 S3 目录保存可复用脚本版本与结果；沙箱销毁、JVM重启后仍可跨会话使用原版本。

**Architecture:** AgentScope Java 2.0.4提供模型工具循环、E2B执行、文件交付和Skills读取。现有agent模块负责执行授权、租约、预算、作品版本、发布回执与恢复，asset模块提供受控前缀的幂等不可变上传。PG保存权威状态，S3保存文件，Redis只协调；Web沿统一任务快照、SSE和组件接入。

**Tech Stack:** Java25、Spring MVC/Servlet、PostgreSQL/Flyway、MyBatis-Plus、Redisson、AWS S3 SDK v2、AgentScope2.0.4 E2B扩展；React/TypeScript、@dontskb/ui、生成Java OpenAPI客户端。

**Spec:** [E2B执行与作品设计](../specs/2026-11-14-agent-sandbox-design.md)。执行者必须一起阅读，设计中的数值、状态和路径均为本计划约束。

## Global Constraints

- `S=/Users/donts/Desktop/DontsKb-server`；`C=/Users/donts/Desktop/DontsKb`。下文未标C的文件与命令均相对S。先检查两仓库status与相关diff，不覆盖富文本、Tavily、模型翻译器及其他既有修改。
- 只在当前Java单体agent/asset模块与客户端实现；保持Java25、MVC、JDBC、PG、Redisson、S3、opaque Bearer。长任务在现有Worker执行，不阻塞Servlet线程，不在事务中调用模型/E2B/S3。
- 只用AgentScope2.0.4正式公共API；依赖版本沿根属性收敛，Jackson2框架与Jackson3产品边界不混用。E2B默认重试、联网、状态令牌、空delete实现按设计第5节处理。
- S3真实前缀固定为`agent/{ownerId}/conversations/{conversationId}/tasks/{taskId}/{inputs|runs|snapshots}/...`与`agent/{ownerId}/artifacts/{artifactId}/versions/v{version}/{source|environment|resources|outputs}/...`。不搬迁`objects/`历史数据，不对整个前缀设置清理。
- 每包最多32文件、32MiB，单新文件与checkpoint tar最多6MiB；相对路径最多256个UTF-16单元和8段。代码预算不突破原任务预算；首版每owner同时最多1个运行沙箱，Worker总并发上限不扩大。
- 沙箱网络默认关闭；固定模板与依赖，禁止任意安装/公开端口/宿主文件/数据库/模型Key/业务Bearer。Task request不含sandbox时工具集与轻量问答保持原行为。
- 所有资产按可信owner查；任务固定版本；同operation精确重放，异内容/异目的地冲突。版本不可覆盖，发布检查fencing/goalRevision/baseVersion，S3上传成功不等于业务发布成功。
- 默认临时checkpoint/run文件7天过期，已发布作品不自动过期；只清理本功能拥有且记录可回收的对象，备份期间暂停。Skill发布需显式用户操作，不自动学习、不自动执行后台任务。
- 新增增量迁移。当前最大V39，计划预留V40/V41/V42/V43；执行前重新查最大版本，如已占用则顺延并同步计划，不改已应用迁移。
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

## Task 1: 受控S3寻址与原上传语义（切片1基础）

**Files:** Create `asset/api/placement/{AssetPlacement,TaskFilePlacement,TaskFileArea,ArtifactFilePlacement,ArtifactFileArea}.java`、`asset/domain/model/AssetObjectKeys.java`、`asset/api/AssetMaintenanceApi.java`及其application/persistence适配、`V40__asset_managed_placements.sql`；Modify `asset/api/AssetUploadApi.java`、`asset/application/IdempotentAssetUploads.java`、`asset/domain/model/Asset.java`、`asset/application/AssetService.java`；Test `asset/.../AgentAssetPlacementTest.java,ManagedAssetLifecycleTest.java`、`backend-app/.../integration/ManagedAssetPersistenceTest.java`、既有`IdempotentAssetUploadTest.java`及`S3StorageTest.java`。

**Interfaces:**
- 新增重载`AssetUploadApi.uploadOnce(String owner, String operationId, AssetPlacement placement, String fileName, String mediaType, byte[] bytes): AssetView`；原5参方法保持随机key行为。
- sealed `AssetPlacement`仅允许TaskFilePlacement、ArtifactFilePlacement。前者字段为conversationId/taskId/area/slotId/relativePath，slotId分别为inputId/runId/checkpointId；后者为artifactId/version/area/relativePath。ID均为服务端UUID，owner另取可信调用参数。
- `AssetObjectKeys.key(String owner, AssetPlacement placement): String`与`Asset.preparePlaced(..., AssetPlacement): Asset`生成/校验；fileName仍是展示名。内部幂等比较加入规范化placement，不需要公开任意key入口。
- `AssetMaintenanceApi.readTemporary(String owner,String assetId): AssetDownload`、`expireTemporary(String owner,String operationId,String assetId): void`仅内部使用。V40持久登记placement及临时对象状态/操作；普通AssetApi的get/read/listOwned拒绝RUNS/SNAPSHOTS，文章不能绑定这些临时ID。维护入口拒绝普通附件、INPUTS与ARTIFACT版本；过期保留审计元数据，S3删除丢响应沿原ID核实。不得由agent直接调用ObjectStorage.discardNew。

- [ ] 写失败测试：`taskAndArtifactKeysFollowConfirmedPrefixes`、`sameOperationDifferentPlacementConflicts`、`unknownPutReusesReservedKey`、`rejectsInvalidPathsBeforeStorage`。断言精确S3 key、原operation重复不增加对象、改目录409；`../x`、绝对路径、`a//b`、反斜杠、257单元/9段、NFC重复拒绝。ManagedAssetLifecycleTest断言临时对象不能经普通附件读取/绑定、过期重试稳定、维护入口不能删除作品或原附件。
- [ ] 运行红：`./mvnw -q -pl asset -am -Dspotless.check.skip=true -Dtest='AgentAssetPlacementTest,ManagedAssetLifecycleTest,IdempotentAssetUploadTest' -Dsurefire.failIfNoSpecifiedTests=false test`；新增寻址测试因缺接口或原随机key失败，记录原因。
- [ ] 最小实现重载与键策略，保留原putNew条件创建、原ID核实、6MiB校验及失败不删未知对象。比较持久候选的placement/key，不能只比较SHA/大小/文件名。不得让agent直接引用ObjectStorage或S3客户端。
- [ ] 重跑上述测试绿；再跑`AssetFlowTest,AssetProtocolTest,S3StorageTest,DirectUploadFlowTest,DirectUploadCleanupTest`同样的Maven选择，证明旧附件key/配额/直传不变。
- [ ] 给专用PG/S3测试增加V40登记、实际prefix列举、GET摘要和临时过期断言；仅在本次创建的桶/容器运行，不把mock调用计作S3通过。同步附件专题“内部受控位置”说明，执行触碰文件格式与diff检查，不提交。

## Task 2: 任务代码授权与作品版本持久模型（切片1基础）

**Files:** Create `application/sandbox/{SandboxRuns,dto/SandboxTaskOptions,dto/SandboxRun,dto/SandboxTaskView,port/SandboxStore}.java`、`application/codeartifact/{CodeArtifacts,dto/CodeArtifactManifest,dto/CodeArtifactRef,dto/CodeArtifactVersion,dto/CodeArtifactReceipt,port/CodeArtifactStore}.java`；对应`infrastructure/persistence/`实现；Create `V41__agent_sandbox_and_code_artifacts.sql`。Modify `application/task/AgentService.java`、`TaskStore.java`、`interfaces/http/conversation/dto/CreateTaskRequest.java`；Test `SandboxAdmissionTest,CodeArtifactVersionTest`及`integration/SandboxPersistenceTest.java`。

**Interfaces:**
- `SandboxTaskOptions(boolean enabled,List<String> inputAssetIds,CodeArtifactRef reuse)`；CodeArtifactRef为`(String artifactId,int version)`。受理时校验最多5资产、总预算、归属与已发布版本，清单参与原task operation幂等指纹，新增可选参数保持旧请求行为。
- TaskStore新增带末尾`SandboxTaskOptions`的enqueue/admitted重载，原签名委托禁用选项；任务上下文与受理同事务保存。`SandboxStore.options(String owner,String taskId): SandboxTaskOptions`按task读取冻结值；不扩大ExecutionLease构造器。enabled=false同时带输入或reuse为无效请求，不能产生含糊授权。
- `SandboxRuns.begin(ExecutionLease lease): SandboxRun`；`SandboxRuns.authorize(ExecutionLease lease,String sandboxRunId): void`；`SandboxRuns.state(ExecutionLease lease): SandboxTaskView`。初次无sandbox授权不得begin。
- `CodeArtifacts.reserve(ExecutionLease lease,CodeArtifactManifest manifest,String operationId,Integer baseVersion): CodeArtifactVersion`；`CodeArtifacts.get(String owner,CodeArtifactRef ref): CodeArtifactVersion`。manifest包含可选既有artifactId、入口、固定templateId/运行时标识、文件角色/相对路径/工作区路径与期望摘要；校验由用例承担，SDK对象不进入dto。
- Store持久化task-code-context、sandbox-runs、code-artifacts、versions、files、operations；预留/发布分离。FK与owner约束严格，来源会话/任务关系不级联删除作品。所有新对象带显式@JsonInclude和Builder规则。

- [ ] 先写红：`codeRequiresExplicitAdmission`、`admissionReplayIncludesInputsAndReuseVersion`、`ownerCannotSelectOtherOwnersAssetOrArtifact`、`versionReservationIsMonotonicAndCasBound`、`unpublishedVersionCannotLoad`。断言无授权工具目录不变、异输入operation冲突、跨owner404、并发baseVersion仅一个发布、空版本号允许但旧字节不变。
- [ ] 运行红：`./mvnw -q -pl agent,backend-app -am -Dspotless.check.skip=true -Dtest='SandboxAdmissionTest,CodeArtifactVersionTest,SandboxPersistenceTest' -Dsurefire.failIfNoSpecifiedTests=false test`；无TEST_DATABASE_URL时持久化测试不得回退日常DB，随后用Task8新增专用脚本运行真实红/绿。
- [ ] 增量建表/实现domain与Store；权威会话身份由ExecutionIdentity取得，所有publish/状态变化走`TaskStore.fenced(lease,...)`；远程操作不放入此事务。task request省略sandbox维持原幂等与工具集。
- [ ] 增加真实PG并发与进程重开测试：先在V40缺Agent表红，再迁移V41绿，检查owner、版本CAS、operation回执与来源关联独立；只用本次专用TEST_DATABASE_URL。
- [ ] 重跑新增测试及`TaskPolicyTest,UnifiedHarnessTest,FrameworkResumeTest`相关回归；记录快照DTO新增字段/契约待Task6正式生成，工作树不提交。

## Task 3: AgentScope E2B受控执行（切片1执行）

**Files:** Modify `pom.xml`、`agent/pom.xml`、`backend-app/src/main/resources/application.yaml`；Create `infrastructure/sandbox/{E2bSessionBridge,E2bRunSession,FencedSandbox,E2bControlClient,E2bCreatePolicy,SandboxStateVault,SandboxProperties}.java`、`application/sandbox/port/SandboxControl.java`；Modify `HarnessFactory.java,AgentScopeEngine.java,AgentTool.java,AgentToolCatalog.java,TaskExecutionMiddleware.java`；Test `Sandbox204ContractTest,SandboxTransportTest,SandboxSecurityTest,SandboxHarnessTest`。

**Interfaces:**
- 固定依赖`io.agentscope:agentscope-extensions-sandbox-e2b:2.0.4`。只登记并实际引入这个扩展，不新增Node代理或通用E2B SDK。
- `E2bSessionBridge.open(ExecutionLease lease): E2bRunSession`；E2bRunSession为基础设施AutoCloseable，提供`context(): SandboxContext`，内含externalSandbox，不返回产品HTTP。FencedSandbox实现已核对的Sandbox委托接口，命令前后核实活动身份/lease，并保留有界输出与取消。
- `SandboxControl.findCreation(String operationId): List<RemoteSandboxRef>`、`kill(String remoteId): void`用于产品核实/回收；RemoteSandboxRef只有远端ID、原随机operation和状态，不带token。
- `SandboxStateVault.seal(String owner,String runId,String frameworkJson): String`、`open(...): String`；独立配置`BACKEND_AGENT_SANDBOX_STATE_MASTER_KEY`，缺失时能力不可用。
- 后端配置新增`BACKEND_AGENT_SANDBOX_ENABLED=false`、`BACKEND_AGENT_SANDBOX_E2B_API_KEY`、`BACKEND_AGENT_SANDBOX_TEMPLATE_ID`及上述主密钥；API/domain固定受控值，不接受用户自定义远端端点。模板为预装Python/Node依赖的不可变发布ID。
- 用户现有私有配置已核实为`S/agent-model.env`的非空`E2B_SANDBOX_API_KEY`。YAML使用`${BACKEND_AGENT_SANDBOX_E2B_API_KEY:${E2B_SANDBOX_API_KEY:}}`兼容读取；不改原文件、不要求复制Key。核对`scripts/workspace.py`、`scripts/dev.py`及本地预览启动器的环境过滤，仅在Java子环境内归一化/透传；Web/reader不得继承该值。测试脚本的env-file读取白名单也须包含此别名。

- [ ] 核对正式sources/POM/二进制公共签名，写红契约测试：`sdkDeleteDoesNotCountAsRemoteTermination`、`createHasNoImplicitRetryAndDisablesEgress`、`stateTokenIsEncryptedAndNotLogged`、`creationUnknownDoesNotDispatchAgain`。SandboxSecurityTest另断言已有Key别名可绑定、显式BACKEND变量优先。脚本单测断言Key只进入Java子环境。本地传输服务精确检查创建只有一次POST、禁网字段/metadata、重定向拒绝、原operation查找绑定；不以最新SDK行为推断。
- [ ] 运行红：`./mvnw -q -pl agent,backend-app -am -Dspotless.check.skip=true -Dtest='Sandbox204ContractTest,SandboxTransportTest,SandboxSecurityTest,SandboxHarnessTest' -Dsurefire.failIfNoSpecifiedTests=false test`；先证明未接能力或默认重试/联网导致目标断言失败。
- [ ] 接SDK及受控OkHttpClient：精确POST /sandboxes才补`allowInternetAccess=false`和原operation metadata，maxRetries=0，无代理/跳转/秘密日志。未知创建先查metadata；无法确认保持unknown和原硬TTL，不再POST。JSON只在边界经现有JsonUtils/JDK值传递，不在产品注入Jackson2 mapper。
- [ ] 用externalSandbox接入现有Harness；仅有sandbox授权任务增加框架文件/execute工具，并将其固定工具身份纳入enum目录。TaskExecutionMiddleware先reserve预算，不将沙箱内工作区写入套用文章ASK；文章/MCP正式写规则不变。所有工具运行均在可取消的后台执行上下文。
- [ ] 跑绿及`Harness204Test,AgentToolPolicyTest,UnifiedHarnessTest,ModelBoundaryTest,ArchitectureTest,ModuleTopologyTest`；依赖tree与最终JAR核查Jackson/OkHttp/Reactor收敛。必须证明真实取消调用远端kill，而非仅取消本地订阅。
- [ ] 在真实E2B单独验收创建/执行/禁网/kill；Key仅从私有环境读取，无Key时列未验证并保持开关关闭。此时先用HTTP/Java入口验证执行，UI不提前宣称可用。同步依赖/配置文档，不提交。

## Task 4: 文件交付、不可变发布与跨会话装载（切片1交付＋切片2）

**Files:** Create `infrastructure/engine/sandbox/{CodeArtifactTools,AssetArtifactDeliveryTarget}.java`、`infrastructure/sandbox/WorkspaceFiles.java`；Complete `application/codeartifact/CodeArtifacts.java`及Store；Modify `AgentTool.java,AgentToolCatalog.java,HarnessFactory.java,AgentWorker.java`；Test `CodeArtifactDeliveryTest,CodeArtifactRecoveryTest,CodeArtifactReuseTest,CodeArtifactHarnessTest`、`integration/CodeArtifactPersistenceTest.java`。

**Interfaces:**
- 新模型工具固定命名：`prepare_code_artifact`预留并冻结文件清单，`commit_code_artifact`发布，`find_code_artifacts`本人检索，`load_code_artifact`按artifactId/version装载；文件字节交付复用框架`deliver_artifact`。工具常量由enum定义，名称不再散落Set.of。
- `CodeArtifacts.receive(ExecutionLease lease,String draftId,String relativePath,byte[] bytes): AssetView`按预留清单生成Task1 placement，稳定operation绑定draftId＋路径；`CodeArtifacts.commit(ExecutionLease lease,String draftId): CodeArtifactReceipt`仅全清单已完成才发布；`load(ExecutionLease lease,CodeArtifactRef ref): CodeArtifactVersion`先冻结/授权再经WorkspaceFiles装载。
- `AssetArtifactDeliveryTarget.deliver(RuntimeContext,ArtifactDeliveryRequest): ArtifactDeliveryResult`只接当前run已prepare的工作区文件，以source路径查目标角色/相对路径；fileName/force不允许改归属或覆盖。无prepare、跨run、摘要改变/超量返回可修正错误。
- `WorkspaceFiles.importVersion(ExecutionLease lease,CodeArtifactVersion version): void`从AssetApi有界读并验证SHA后写受限路径；`exportDeclared(...)`只读普通文件，拒绝链接、设备文件、越界和敏感文件。

- [ ] 写红：`deliveredFileNeedsCommittedReceipt`、`unknownUploadUsesOriginalOperation`、`fencedPublisherCannotCompleteVersion`、`sameNameForceCannotOverwrite`、`reuseInDifferentConversationPreservesSourceHash`、`sourceConversationIsNotArtifactOwner`。断言S3成功而PG失败不ready，重启沿原operation恢复，跨会话源码/依赖hash完全相同，旧版本仍可读。
- [ ] 写边界红：空/重复路径、清单改变、单文件6MiB+1、33文件、总量32MiB+1、符号链接指向秘密文件、缺源码/环境说明、未退出成功却被标记运行成功。错误带code/path/expected供模型修正，不无限换ID绕预算。
- [ ] 运行红：`./mvnw -q -pl agent,backend-app -am -Dspotless.check.skip=true -Dtest='CodeArtifactDeliveryTest,CodeArtifactRecoveryTest,CodeArtifactReuseTest,CodeArtifactHarnessTest,CodeArtifactPersistenceTest' -Dsurefire.failIfNoSpecifiedTests=false test`。
- [ ] 实现prepare→deliver每文件→commit；当前run仅一个活动draft，跨run只能恢复持久draft不能自动新建同副作用。任务完成前检查声明的交付是否齐全；没有文件目标的计算问答可正常完成，未提交文件目标阻塞为`artifact_delivery_incomplete`。成功退出和质量核验分开显示。
- [ ] 实现检索与装载：已发布且本人版本才可用；匹配不唯一由模型澄清；固定模板/依赖记录随版本恢复，不依靠重生成代码。`baseVersion`冲突保留本次候选，不能覆盖新版本。给snapshot/event增加已发布引用，但不放完整文件字节。
- [ ] 专用PG/S3与真实JAR验收绿：执行→归档→kill→JVM重启→另一会话装载原版本处理新数据，列举真实S3前缀并核对两次源码hash。Task8真实E2B模式另跑，仿真传输只报告确定性工具循环；补相关文章/审批回归，不提交。

## Task 5: checkpoint、租约恢复与可靠回收（切片3基础）

**Files:** Create `application/sandbox/WorkspaceCheckpoints.java`、`infrastructure/sandbox/BoundedWorkspaceArchive.java`、`infrastructure/execution/sandbox/SandboxRecoveryWorker.java`；Complete `SandboxRuns`与Store；Create `V42__agent_workspace_checkpoints.sql`；Modify `agent/pom.xml`、`AgentWorker.java`、`TaskLifecycle.java`及`ApprovalResumption.java`必要接点；Test `WorkspaceCheckpointTest,SandboxCancellationTest,SandboxRecoveryTest,SandboxBudgetTest`、`integration/SandboxLifecycleIT.java`。

**Interfaces:**
- `WorkspaceCheckpoints.save(ExecutionLease lease): CheckpointView`、`restore(ExecutionLease lease,String checkpointId): void`；CheckpointView含assetId、SHA、runId、fencing、固定模板标识和saved状态，不含框架秘密。
- `SandboxRuns.requestClose(String owner,String sandboxRunId,String reason): void`、`reconcile(String sandboxRunId): void`、`recoverExpired(): void`；RecoveryWorker按持久账本领取有租约清理，终止外部调用在事务外，完成后CAS记录。
- V42记录checkpoint文件资产、加密框架连接状态、清理对象与重试。已发布作品无临时到期字段；临时对象默认7天，仅已证明不再需要/无活动引用才能经Task1维护入口过期，不能绕过asset公共边界直接删S3。

- [ ] 写红：`cancelKillsRemoteAndLeavesSavedVersion`、`revokedSessionStopsNextCommandAndTerminatesSandbox`、`expiredFenceCannotPublishCheckpoint`、`cleanupFailureRetriesOriginalRemoteId`、`archiveFailureDoesNotAdvertiseResume`、`oversizedOrTraversalArchiveRejectedBeforeExtraction`。
- [ ] 写预算/未知红：未派发预算耗尽为failed而非unknown；派发后命令丢响应标unknown，不自动再执行；远端创建未知查同metadata且硬TTL仍生效；恢复累计工具/模型预算，不重置；每owner最多1运行槽，多JVM竞争只一个成功，旧远端未证明停止前不释放名额。create/connect重放均不能突破原绝对deadline。
- [ ] 运行红：`./mvnw -q -pl agent,backend-app -am -Dspotless.check.skip=true -Dtest='WorkspaceCheckpointTest,SandboxCancellationTest,SandboxRecoveryTest,SandboxBudgetTest' -Dsurefire.failIfNoSpecifiedTests=false test`。IT必须在Task8专用环境另跑，缺环境不算绿。
- [ ] 实现有界tar导出/恢复：agent直接声明当前根pom已选的Apache Commons Compress 1.28.0，核实发布包API后使用，不依赖knowledge内部归档类。读取/解压前检查entry数量/总大小/路径/类型，禁链接，不打包依赖缓存和秘密。临时字节沿AssetMaintenanceApi.readTemporary读取。checkpoint已保存后才标记可恢复；失败保留最后有效checkpoint。
- [ ] 停止、撤销、失租、预算超限接真实终止，响应丢失核实原remoteId；关闭失败留下closing/unknown待回收。不在framework close回调中吞异常当业务成功。审批暂停前有限归档，browser disconnect不触发cancel；新run从冻结checkpoint恢复。
- [ ] 跑绿及真实PG/Redis/E2B断线与JVM中断验收；清理器暂停/重试、不会删除artifacts前缀或其他测试资源均有断言。补备份恢复说明，保留加密主密钥而不把其当测试产物，不提交。

## Task 6: 正式HTTP、Web结果与复用入口（切片1/2用户流程）

**Files:** Create `interfaces/http/{sandbox/SandboxController,codeartifact/CodeArtifactController}.java`、`application/codeartifact/CodeArtifactQuery.java`、`backend-app/.../http/SandboxHttpContractTest.java`；Modify conversation/task snapshot DTO及`backend-app/.../static/openapi.yaml`、`OpenApiContractTest.java`；C新增 `apps/web/src/features/personal-agent/code/code-artifact-api.ts`、`code-artifact-card.tsx`、`code-artifact-picker.tsx`、`code-source-viewer.tsx`；Modify `personal-agent-api.ts,agent-conversation.tsx,composer/agent-composer.tsx,messages/task-message.tsx`与统一设置相关已有入口；对应C单测和`apps/web/scripts/agent-sandbox-acceptance.mjs`。

**Interfaces:**
- 实现设计第7节前五条API；query为owner过滤游标页，默认20、最大50；元数据视图无S3 key、远端token与环境秘密。跨owner统一404，配置缺项不提前受理代码任务。
- `CodeArtifactQuery.list(owner,q,cursor,limit): CodeArtifactPage`、`get(owner,ref): CodeArtifactVersion`、`versions(owner,id,cursor,limit): CodeArtifactVersionPage`；source文件按assetId沿既有authenticated content接口读取。
- ConversationSnapshot任务项增加`SandboxTaskView sandbox`与`List<CodeArtifactSummary> codeArtifacts`；事件代码为`sandbox_state`、`artifact_ready`、`artifact_failed`、`workspace_checkpointed`，沿现有sequence重放及snapshot重同步。TaskStore增加类型化`sandboxEvent(ExecutionLease lease,SandboxEventView event): void`，实现仅允许此事件枚举。
- C API从生成BackendComponents取类型；composer可选sandbox权限/inputAssetIds/reuseRef，提交时冻结；普通问答请求不带sandbox。代码能力不可用时显示缺项，不用fixture填充结果。

- [ ] HTTP先红：未认证401、跨owner404、无Key/主密钥/模板不能受理、unknown字段400、分页边界、operation异输入409、源码内容使用已有鉴权下载、snapshot/SSE不含秘密。
- [ ] UI先红：代码授权默认关闭；选旧版本再另设备发布不切换；无个人作品空态可操作；冲突/断网保留选择；再次使用在新任务绑定原版本；源码/HTML/SVG以纯文本或既有隔离预览显示，不执行任意应用同源脚本。
- [ ] 运行红：服务端`-Dtest='SandboxHttpContractTest,OpenApiContractTest'`，C运行`corepack pnpm --filter @dontskb/web test -- tests/unit/features/personal-agent/code/`；确认失败原因是缺契约/组件。
- [ ] 实现HTTP、生成类型、Web最小流程与错误恢复。controller只映射；用户能从结果查看源码/依赖/版本，选择继续修改或再次使用；保留轻量composer、焦点和固定输入区，复用@dontskb/ui和真实tokens。
- [ ] 在C执行`corepack pnpm --filter @dontskb/api-client backend:generate --source /Users/donts/Desktop/DontsKb-server/backend-app/src/main/resources/static/openapi.yaml`与`node apps/cli/scripts/generate-java-content-schema.mjs`，纳入镜像/类型/schema，禁止手改；随后Web定向、全量test/check/build及API-client/CLI相关回归。
- [ ] 真实Java＋浏览器验收保存/源码/版本冲突/断网/停止与恢复；桌面和窄屏浅深色、长源码滚动、composer固定、焦点/IME事件顺序留截图；认证禁trace/HAR。生产flags不改，不把截图当物理输入法/真机/屏幕阅读器验收。

## Task 7: 从固定作品发布/撤销个人Skill（切片3）

**Files:** Create `application/codeskill/{CodeSkills,dto/CodeSkillCommand,dto/CodeSkillView,port/CodeSkillStore}.java`、`infrastructure/engine/sandbox/PersonalCodeSkillRepository.java`及Store/HTTP映射；Create `V43__agent_code_skills.sql`；Modify C作品卡与统一Agent设置入口；Test `CodeSkillPolicyTest,CodeSkillHarnessTest`、`integration/CodeSkillPersistenceTest.java`与C代码Skill单测。

**Interfaces:**
- `CodeSkills.publish(String owner,CodeSkillCommand command): CodeSkillView`；command含operationId/baseRevision/artifactRef/name/description/entrypoint/参数说明；仅本人已发布源码版本可绑定，所有字段校验后生成Skill说明，不接受模型直接发布。
- `CodeSkills.revoke(String owner,String id,String operationId,long baseRevision): CodeSkillView`；`active(String owner): List<CodeSkillView>`。发布与撤销操作精确重放，撤销不删历史文件。
- PersonalCodeSkillRepository实现2.0.4真实`AgentSkillRepository`方法，按可信owner冻结当前可见列表；`save/delete`拒绝。load/exec前重核撤销与ACL，源码通过受限投影进入任务沙箱；Skill文件本身不带额外权限。

- [ ] 先红：`skillRequiresExplicitOwnerPublication`、`draftAndOtherOwnerVersionCannotPublish`、`revocationBlocksCachedLoadAndPendingExecution`、`skillCannotEnableNetworkOrBusinessWrites`、`publicationReplayIsStable`。
- [ ] 运行红：`./mvnw -q -pl agent,backend-app -am -Dspotless.check.skip=true -Dtest='CodeSkillPolicyTest,CodeSkillHarnessTest' -Dsurefire.failIfNoSpecifiedTests=false test`；C新增卡片/撤销交互测试先红。
- [ ] 最小接入发布/撤销API、V43与只读仓库；不打开通用skill_manage、宿主扫描、自动晋升、curator或自动任务。普通任务无sandbox授权不能因为有Skill而得到execute能力。
- [ ] 跑绿＋真实JAR核对下一模型请求看见正确Skill/固定版本；撤销后下次加载和未执行调用拒绝，已执行命令真实终止。补分页/跨owner/operation/CAS测试及HTTP schema后再次正式生成。
- [ ] Web复用统一设置与作品卡，显示固定版本与撤销；不要求用户每次手工下载源码。真实浏览器恢复/权限变化验收，相关回归与文档/diff检查后留工作树，不提交。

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

默认验收的本地合成E2B传输明确标记syntheticSandbox=true，不能声称远端隔离或真实E2B已通过。真实模式证据标记realSandboxVerified/modelVerified与实际provider；只销毁本次创建且有operation标签的资源，提供方Key不进子前端环境。

- [ ] 脚本先红：缺显式测试连接失败、真实模式缺Key失败、模拟创建丢响应仅一次POST、状态token不进日志、真实/合成标签不可混淆；`python3 -m unittest discover -s scripts/tests`跑红后最小实现绿。
- [ ] 从Task1起提供专用数据库入口`--database-only --test-class ManagedAssetPersistenceTest`，Task2改选SandboxPersistenceTest，Task4可选CodeArtifactPersistenceTest，Task5可选SandboxLifecycleIT，Task7可选CodeSkillPersistenceTest；白名单固定。支持`--schema-target`证明V39缺寻址元数据、V40缺Agent表后逐次红绿；禁止回退现有库。
- [ ] 每切片定向Maven与真实适配先绿，记录红→绿日志。全部完成后在S运行`./mvnw verify`、完整`python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb`及上述sandbox脚本。无法运行真实模型/E2B时保留未验证，不替换成fixture后宣称验收。
- [ ] 核心真实验收：固定模板生成画图脚本→源码/结果归档→列举用户选定真实S3层级→kill并核实实例不存在→JVM重启→另一会话原版本处理新输入→源码hash相同且输出不同→旧版本仍可读；再覆盖未知PUT、版本冲突、预算耗尽、取消、撤销、失租与有界恢复。
- [ ] C运行Web全量test/check/build、API-client test/check、CLI test/check、改动文件Biome；保留真实浏览器桌面/窄屏浅深色/长内容/冲突/断线恢复截图。无需新建测试去镜像低影响copy，重点验证事件与真实跨端快照。
- [ ] 仅对触碰Java跑Spotless；S运行`python3 -m unittest discover -s scripts/tests`、`python3 scripts/check_docs.py`；C运行`corepack pnpm check:docs`；两仓库`git diff --check`。重新生成后验证镜像一致、生成无漂移、flags关闭、秘密扫描安全。
- [ ] 报告正常完整命令的真实结果。若有既有并行基线失败，例如当前受保护ReasoningTextTranslator样式，不覆盖、不悄悄排除；单列原始失败及定向通过，过滤运行必须显式说明，禁止声称全部绿。
- [ ] 完成文档、证据目录、迁移清单、API和未验证边界；按实际切片勾选计划。执行期间需要评审时按届时授权安排，不自动派发多Agent，不提交/推送/部署。

## 完成定义与本次计划自查

- 不能以“E2B能运行print”宣称交付：必须完成持久保存、销毁后复用、正式回执和可操作UI。
- 普通问答不创建沙箱；生产入口关闭；无Key确定性测试可独立运行；没有真实E2B证据时明确不开放其生产能力。
- 设计覆盖：目录/附件→Task1；授权/表与版本→Task2；框架/真实E2B边界→Task3；交付/复用→Task4；预算/取消/恢复/清理→Task5；协议/前端→Task6；Skill→Task7；全部真实验证→Task8。
- 自查已对齐所有接口名和32文件/32MiB/6MiB/5输入等数值；每条Review Focus均有对应红测试。大文件流式交付、任意依赖联网安装、完整内存快照加速、独立作品编辑器、终端、自动学习与定时任务均明确后置。
- 当前仅计划与设计文档已写入，所有实施复选框保持未勾选。没有提交或执行模型/E2B调用。
