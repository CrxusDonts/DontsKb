# 通用个人 Agent：收集、只读连接、记忆与共享客户端切片

日期：2026-11-07。依据已确认方案 A 增量实施于当前 DontsKb 与同级 DontsKb-server，不提交、推送、合并或部署；保留已有未提交工作。前序证据见[阶段2研究](2026-11-07-agent-stage-two.md)、[阶段3文章审批](2026-11-07-agent-stage-three-articles.md)。

## 实际产品流程与阶段

阶段1/2及阶段3的文章审批继续可运行。本轮补上阶段3的收集箱文字条目与授权、不可变提案调整，交付阶段4的只读 MCP、用户确认记忆与共享移动页面纵向链路。阶段4全部设计尚未完成，生产 `backendCapabilities.agent=false`；`legacyAgentEnabled=false` 独立保持关闭，不向旧 Pi/Nest 请求或回退。

- 收集：显式附加已保存卡片，冻结正文；整理后预览新条目，确认只创建未发布纯文字卡片，返回真实业务回执。可给当前登录设备/会话最长一小时的 `create_capture_note/new-inbox-text` 授权，只有之后受理的任务可使用；可撤销，其他登录会话不继承。纯 URL、附件与已有卡片修改不在本轮授权范围。
- 审批调整：待确认提案可“调整要求”，推进目标 revision、取消旧候选并保留审计及已提交结果；新的不可变候选独立审批，不自动重绑文章 baseRevision。丢响应继续按原操作核实，明确拒绝释放该操作。
- MCP：部署者预配置目标，用户连接、探测真实目录、查看参数与风险、逐项授予设备只读权限、查询并冻结证据、撤销。远程 `readOnlyHint` 不授予权限；低风险写入、正式修改、高风险和未知工具均显示禁用。
- 记忆：默认关闭；用户主动确认偏好/事实，可查看来源与修订、纠正、撤销、清空。每次模型请求使用 PG 最新确认内容，撤销同时清除旧操作回执正文，不把临时注入复制到框架 checkpoint；已生成会话历史仍保留。
- 客户端：共享 Web 桌面/移动页面包含完整任务、材料、审批及个人设置，文章与收集箱可进入情境侧栏。另一浏览器登录会话恢复同一任务，同时保留设备授权隔离。认证 fetch SSE、原生 Response 流与 AbortSignal 复用已有桥接。

## 模块、关键实现和数据

Java `agent` 新增 CaptureTools/CaptureGrantStore、PersonalMemoryStore/PersonalMemoryModel/PersonalMemoryWorkspace，以及 McpConnectionStore/McpGateway/McpTools 和对应 MyBatis、HTTP、DTO。`capture.api.CaptureAgentApi` 公开既有创建与读取用例，仍经原业务事务与归属检查；不向 Agent 公开 capture 内部实现。文章仍复用 `knowledge.api.KnowledgeEditApi`。

AgentScope 核对 Maven 正式 2.0.4 sources：继续使用 HarnessAgent/Plan/Skills/Toolkit/Permission/JDBC；Memory 使用该版本现行 Harness MemoryGetTool（旧 LongTermMemory 已废弃），MCP 使用 McpAsyncClientWrapper/McpTool 与实际 0.17.2 SDK。只读虚拟 WorkspaceManager 不创建宿主文件/SQLite。产品没有本地代码/文件/进程工具、自动化或工作流编辑器。

MCP 使用现有 Apache5 依赖实现 SDK HttpClient 适配，为实际 socket 固定已校验 IP，保留 Host/SNI/证书验证，拒绝代理、重定向、私网及跨源；网络执行上限16、每次20秒、原始响应512KiB、文字/目录64KiB、工具参数16KiB。凭据为带版本 AES-256-GCM、owner/连接绑定 AAD；浏览器不持久存储明文。SDK/框架及 Apache 原始敏感日志关闭。任务受理冻结工具与目录摘要，真正派发与结果写回重验活授权；相同 callId 绑定规范输入摘要，重放复用原冻结证据。

| 新增增量迁移 | 内容 |
| --- | --- |
| `V25__agent_capture_grants.sql` | 设备收集授权、collect/capture_note、卡片材料来源 |
| `V26__agent_personal_memories.sql` | 确认记忆、设置、幂等操作日志 |
| `V27__agent_mcp_connections.sql` | 加密连接、目录、设备工具授权、任务权限与调用审计 |
| `V28__agent_mcp_call_fingerprints.sql` | 稳定调用输入摘要及证据一致性 |

沿用 V21–V24 权威任务/事件/JDBC框架表、材料、附件幂等与文章审批。Flyway 创建正式表，运行时不开自动 DDL；Redis 只协调，较大证据仍进私有 S3。框架提交与业务事务继续分离，模型/工具结束不自动判定任务完成。

公开 `/api/v1/agent` 新增 `connection-profiles`、`connections` 创建/目录探测/撤销、`connections/{id}/grants` 与 `connection-grants/{id}`、`memories` CRUD/清空、`memory-settings`、会话 `capture-grants` 与授权撤销；任务 kind 新增 collect，显式 contextCaptureIds，材料增加 captureId/externalSource。完整协议见 [Java 镜像 OpenAPI](../../../packages/api-client/backend-openapi.yaml) 与[运行专题](../../agent-runtime.md)。原生类型由权威 Java OpenAPI 生成；未手改生成类型。

Web 关键文件位于 `apps/web/src/features/personal-agent`：memory-settings、connection-settings、capture-permissions、proposal-viewer、personal-agent-api、共享布局 CSS；capture-workbench 与文章侧栏复用同一任务控制面。组件与颜色来自 @dontskb/ui 和既有 tokens。

## 实际执行验证

| 命令 | 本轮实际结果 |
| --- | --- |
| Java：`python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb` | 最终一次完整通过，证据 `.local/agent-tests/b3352f73e856`。Agent 19项单元、收集公开API 2项、附件幂等、架构/拓扑/OpenAPI定向检查；真实数据库22项（18持久化、3MCP、1S3），正式Flyway、HTTP、认证SSE、JAR重启恢复及13组浏览器流程 |
| `OpenApiContractTest` 匿名接口回归 | 先红后绿，随后纳入上述最终全链路验证；2项契约检查通过 |
| `corepack pnpm --filter @dontskb/web test` | 178文件、1155项通过 |
| `corepack pnpm --filter @dontskb/web check` / `build` | 通过，Vite有既有大chunk提示 |
| `corepack pnpm --filter @dontskb/api-client check` / `test` | 通过，9项测试 |
| `corepack pnpm --filter @dontskb/cli check` / `test` | 通过，18文件、188项测试 |
| `corepack pnpm --filter @dontskb/api-client backend:generate --source /Users/donts/Desktop/DontsKb-server/backend-app/src/main/resources/static/openapi.yaml` | 通过，Java协议镜像及类型已生成 |
| `corepack pnpm --filter @dontskb/api openapi:generate` | 通过，旧 Nest 生成类型无新增差异 |
| `node apps/cli/scripts/generate-java-content-schema.mjs` | 通过，CLI内容schema已同步检查 |
| `corepack pnpm --filter @dontskb/mobile mobile:build:debug --config src-tauri/tauri.local.conf.json` | 通过，当前 Android debug APK 本地构建；未发行 |
| Java：`python3 -m unittest discover -s scripts/tests` | 28项通过 |
| Java：`./mvnw -q verify` | 未通过：仍为知识模块下述5项已有正文往返断言失败；不能报告Java全量绿色 |

知识模块失败与前序切片相同，涉及并行修改的 attrs/null/空对象正文保真，未覆盖其工作：NativeContentContractTest.roundTripsNativeContentWithoutPublishingPrototypeRoot；ContentNodeObjectsTest.absentAndExplicitlyEmptyAttributeObjectsKeepDistinctWireShapes；ContentNodeObjectsTest.typedNodesRetainTheirOriginalWireShape；NativeEditorFlowTest.mergedCellsCanCoverAnOtherwiseEmptyRowButUncoveredRowsRemainInvalid；NativeEditorFlowTest.realSchemaTenFixtureRoundTripsEveryNodeMarkAttributeAndExplicitNullWithoutTranslation。简单文章原子审批已实测，但不能据此宣称任意复杂正文修改全部通过。

最终契约检查另发现并修复 YAML 整理误删匿名 `security: []` 的问题，新增匿名接口不继承全局 Bearer 的红/绿回归；恢复原非Agent声明与格式，校验非Agent语义只剩错误码及收集来源的预期增量。

定向真实适配另外验证：101次授权/撤销后继续续期；初始化暂停期间撤销不会派发 tools/call；同call不同输入冲突，同输入复用原材料/SHA；SDK错误正文不进入应用日志；记忆纠正与撤销确实改变下一次 provider 请求。独立只读审查提出的7项 Important 与追加流式 close 问题已修复，最后复核无残存 Critical/Important。流式 close 新增测试先红后绿，独立保存 socket/runner 取消句柄，覆盖 headers future 已完成的窗口。

文档链接检查：服务器82份Markdown零断链；客户端7份受影响Markdown零断链。24份受影响Web源码/测试/浏览器文件Biome通过；两仓库 `git diff --check` 通过。

## 浏览器与截图证据

执行 `apps/web/scripts/agent-acceptance.mjs`，没有请求拦截、trace/HAR；真实 Java/PG/S3/认证 SSE 与实际 Harness 循环，provider 与 MCP 协议服务明确为合成。13组流程包括 1440/390 浅深色、长内容滚动、固定composer、草稿刷新、停止及错误恢复、Plan/材料分页、排队/引导、未知审批与并发冲突、收集与跨会话、记忆、连接、调整要求和原生inset模拟。最终截图目录与检查记录保存在服务器 `.local/agent-tests/b3352f73e856/`；同一次运行保存数据库、HTTP和浏览器记录，浏览器运行错误0。

新增截图：`capture-approval-mobile-light.png`、`cross-session-capture-mobile.png`、`personal-memory-mobile-dark.png`、`mcp-directory-mobile-dark.png`、`agent-native-insets-simulated.png`。前序的审批冲突/未知结果、文章侧栏与桌面/移动浅深色截图也保留。

## 未验证边界、问题和下一阶段

- 无真实模型密钥：未验收真实模型供应商兼容性、研究质量和token费用；合成传输不能代替真实模型完成质量。
- 没有真实外部 MCP 配置：已执行实际官方客户端对本地协议服务，未验收外部SaaS、远端SSE或真实数据；该首轮证据只覆盖只读；此后已加入受控远程写入，见下方增补章节。真实外部服务仍未验收。
- `adb devices -l` 无设备；Android debug APK 构建与共享页面/流式桥单元通过，不代表原生恢复、真实软键盘、物理中文输入法、屏幕阅读器或真实跨设备验收。CSS keyboard overlap 仅模拟布局。
- 当前只提供部署侧模型绑定，用户自定义模型管理尚未交付。收集授权只创建未发布纯文字卡片，不能修改既有条目或处理附件。
- 下一阶段应先解决现有知识正文5项失败，再以真实模型/外部MCP及原生设备验收本轮切片；受控远程写入已按下方增补章节实施，真实外部服务仍需独立验证。只有研究质量证据显示确有必要，才进入阶段5只读并行子Agent。

不需要重新确认方案 A；没有提交、推送、合并或部署。真实外部验证所需密钥/服务/设备以及日后生产开放，是后续条件，不能自动认为已授权部署。

新增收集来源边界回归：普通 `POST /api/v1/captures` 拒绝 `source=agent`，该来源仅由 CaptureAgentApi 正式业务路径生成；测试先红后绿，并纳入真实HTTP验收。读取/过滤仍可返回Agent来源。

当前 Android debug APK：`apps/mobile/src-tauri/gen/android/app/build/outputs/apk/universal/debug/app-universal-debug.apk`；SHA256 `307d772fe5d548015076270e6fa780078bd3158d94c7cdc37c4a7facfdc1e984`。这是本地产物，不是发行或原生Agent真机验收。

## 增补：受控远程写与回执核实（2026-11-08）

受控MCP写入已实现：部署端明确write-tools/风险/receipt-tool契约，proposal-only设备权限仅可提案；AgentScope 2.0.4原生ASK暂停后由用户批准不可变参数，后台官方MCP客户端派发，以提案UUID/输入摘要保持远端操作身份，确认回执后继续原目标。readOnlyHint不替代服务器ACL。丢响应只查询原操作，不自动重发写入；取消不撤销已经发生的远端事实。

V29新增外部操作、模式/租约/fencing、不可变提案executing/unknown及操作日志；V30新增独立核实预算与累计用量。两项为已有增量迁移，本轮修复未重写或新增迁移。实现细节与此前真实本地协议证据见[受控MCP报告](2026-11-07-agent-mcp-writes.md)。`ea0d7b2076d2` 是后续前端设计对齐的历史证据目录（server `.local/agent-tests/ea0d7b2076d2`），不是本轮重跑，不替代本轮结果。

本轮修复S4-1预算耗尽未派发却unknown、S4-2派发前失败分类、E1大正文完成检查硬阻塞、E2过期收集确认重放。逐项红→绿、当前完整隔离验收目录、实际输出和未验证边界见[四项Important修复报告](2026-11-08-agent-review-fixes.md)。模型传输/JSON-RPC服务仍为明确合成验收端；真实模型、真实外部MCP、真机/物理输入法/原生壳/软键盘/屏幕阅读器均不能由上述证据代替。生产和legacy开关仍关闭，无提交、推送、合并或部署。
