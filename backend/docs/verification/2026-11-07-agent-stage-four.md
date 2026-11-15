# Agent 收集、只读 MCP、个人记忆与共享客户端验证

历史编号说明：下文旧 Vxx 已并入当前 V1，SQL 链接指向当前基线；本记录仍保留当时的日期、SQL 背景与验收结果，不表示在新基线重跑。

2026-11-07。按已确认方案 A 继续当前两个
checkout，未提交、推送、合并或部署。前序见[文章审批切片](2026-11-07-agent-stage-three-articles.md)
，现行范围见[运行专题](../agent-runtime.md)。

## 实际范围

阶段3新增收集文字条目、设备短时低风险授权、收集情境及不可变提案调整。阶段4新增部署 profile 连接/加密凭据/目录探测、服务端只读工具
ACL 与审计、PG 用户确认记忆、共享移动页面和跨登录会话恢复。远程写工具完全禁用，阶段4完整方案尚未完成；生产 Web Agent 开关保持关闭，旧
Pi 请求永久关闭且不回退。

- `agent` 新增
  CaptureTools、CaptureGrantStore、McpGateway/McpTools/McpConnectionStore、PersonalMemoryStore/PersonalMemoryModel/PersonalMemoryWorkspace
  及其 MyBatis、HTTP、DTO。
- `capture.api.CaptureAgentApi` 复用既有事务创建/读取，只新建未发布纯文字卡片，不处理附件、纯URL或修改已有卡片。
- 实际 2.0.4 Harness MemoryGetTool + 只读虚拟 WorkspaceManager 每次模型请求读取 PG 确认数据，临时注入不写入
  checkpoint；纠正、撤销、清空及操作回执脱敏均有真实适配回归。
- MCP 采用实际 2.0.4 McpAsyncClientWrapper/McpTool 与 0.17.2 SDK。Apache5
  固定实际socket的已校验IP，保留Host/SNI/证书验证；16个网络槽位、20秒绝对期限、原始512KiB/最终文字64KiB/参数16KiB预算，无代理、重定向、STDIO。原始框架/协议/wire/header日志关闭。
- 任务受理冻结grant/目录摘要；初始化后、真正派发与结果写回复核owner/session/grant。只读权限来自部署
  allowlist，不来自远端hint。同call绑定输入摘要，恢复复用原冻结证据，不重新查询并混用旧SHA。
- AES-256-GCM密文含主密钥版本、nonce与owner/connection AAD。连接凭据不进入API/URL/浏览器持久存储。运维profile/版本密钥约束见运行专题。

Flyway新增 [V25收集授权](../../backend-app/src/main/resources/db/migration/V1__initial_schema.sql)、[V26记忆](../../backend-app/src/main/resources/db/migration/V1__initial_schema.sql)、[V27连接与授权](../../backend-app/src/main/resources/db/migration/V1__initial_schema.sql)、[V28输入摘要](../../backend-app/src/main/resources/db/migration/V1__initial_schema.sql)
，沿用 V21–V24；无重写基线或自动DDL。PG权威任务与审批、框架JDBC状态及业务事务分别提交；Redis仅协调，大材料进私有S3。

公开HTTP新增连接profiles/CRUD/probe/grants、个人memories/settings、会话capture-grants，任务collect和卡片上下文、外部证据材料来源；[OpenAPI](../../backend-app/src/main/resources/static/openapi.yaml)
已同步客户端生成类型。新Java类型与旧Nest生成契约分别处理。

## 本轮命令与结果

| 验证                                                                         | 结果                                                                                                                                                                                               |
|------------------------------------------------------------------------------|----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb`   | 最终一次完整通过，`.local/agent-tests/b3352f73e856`：19 Agent单元、capture公开API 2项、附件幂等、模块架构/拓扑/OpenAPI；真实PG/S3共22项、真实JAR HTTP/SSE、会话撤销、重启/明确恢复和13组浏览器流程 |
| `OpenApiContractTest`                                                        | 匿名声明回归先红后绿；2项契约检查纳入最终完整运行通过                                                                                                                                              |
| `python3 -m unittest discover -s scripts/tests`                              | 28项通过                                                                                                                                                                                           |
| `./mvnw -q verify`                                                           | knowledge 209项中5项失败，见下；不能视为全仓绿色                                                                                                                                                   |
| 客户端 `corepack pnpm --filter @dontskb/web test`                            | 178文件、1155项通过；check/build通过                                                                                                                                                               |
| 客户端 api-client check/test                                                 | 通过，9项；权威Java OpenAPI生成已执行                                                                                                                                                              |
| 客户端 CLI check/test                                                        | 通过，18文件188项，Java内容schema同步检查已执行                                                                                                                                                    |
| 客户端 `corepack pnpm --filter @dontskb/api openapi:generate`                | 通过，旧生成物未新增差异                                                                                                                                                                           |
| 客户端 Android `mobile:build:debug --config src-tauri/tauri.local.conf.json` | 当前debug APK构建通过，未发行                                                                                                                                                                      |

定向接受测试包括18项AgentPersistenceAcceptance、3项AgentMcpAcceptance、1项AgentMaterialStorageAcceptance。使用本次自建PG/Redis/S3，显式TEST_DATABASE_URL，未读取.env或连接日常库；只回收自己的容器/进程。实际官方MCP客户端连本地合成JSON-RPC服务，实际模型HTTP/SSE也为合成provider，不是外部模型/MCP验收。

最终契约核对修复 YAML 整理误删匿名 `security: []` 的问题；新增红/绿回归保证登录/健康/公开博客/设备授权端点不继承全局
Bearer。恢复非Agent原声明与格式，并比对非Agent语义只剩本轮错误码与收集来源增量。

新增确定性回归包含：101次历史授权后仍可续期、初始化期间撤销后无tools/call、输入冲突/原证据重放、目录inputSchema、错误正文不泄漏日志；McpTransportTest先复现headers
future已完成导致close不取消socket，再以独立请求取消句柄修复，绿灯后重新完整隔离验收。独立只读审查已复核7项原Important及新增close问题，无残存Critical/Important。

全量Java五项失败与前序相同，未覆盖并行正文改动：

- NativeContentContractTest.roundTripsNativeContentWithoutPublishingPrototypeRoot
- ContentNodeObjectsTest.absentAndExplicitlyEmptyAttributeObjectsKeepDistinctWireShapes
- ContentNodeObjectsTest.typedNodesRetainTheirOriginalWireShape
- NativeEditorFlowTest.mergedCellsCanCoverAnOtherwiseEmptyRowButUncoveredRowsRemainInvalid
- NativeEditorFlowTest.realSchemaTenFixtureRoundTripsEveryNodeMarkAttributeAndExplicitNullWithoutTranslation

## 浏览器、限制与后续

共享浏览器验收没有请求拦截/trace/HAR，覆盖真实Java/PG/S3/认证SSE与Harness循环、1440/390浅深色、长滚动/固定composer、草稿/错误恢复、审批冲突/未知结果、收集、不同登录会话与设备授权、记忆纠正/撤销、MCP目录授权/查询/撤销、提案目标调整。截图与browser-report保留在
`.local/agent-tests/b3352f73e856`目录，同一次运行保存当前构建数据库/原生/HTTP记录，浏览器运行错误0。native inset与keyboard
overlap仅通过CSS变量模拟。

真实模型密钥、外部MCP配置和Android物理设备均缺少，不能把合成协议服务、APK构建或浏览器移动视口说成真实外部服务、真机、软键盘、物理中文输入法或屏幕阅读器验收。
`adb devices -l`未发现设备。

下一阶段仍需远程写入不可变提案/独立审批、操作幂等与未知结果核实，用户模型管理和原生跨端实测。先处理知识正文现有5项失败，再进行真实服务验收和生产开放决策。阶段5没有复杂研究质量证据，未加入产品子Agent。当前不需要重新确认方案或授权本地测试；生产开放/部署仍需用户另行明确授权。

文档链接检查82份Markdown零断链，客户端7份受影响文档零断链；受影响24份Web文件Biome通过；两仓库git diff --check通过。

新增收集来源边界回归：普通 `POST /api/v1/captures` 拒绝 `source=agent`，该来源仅由 CaptureAgentApi
正式业务路径生成；测试先红后绿，并纳入真实HTTP验收。读取/过滤仍可返回Agent来源。
