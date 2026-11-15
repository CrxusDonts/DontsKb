# 通用个人 Agent 阶段 1 实施与验证（2026-11-07）

## 交付边界

按已确认方案 A 实现了**阶段 1 的生产代码切片和本地纵向验证**，并提前加入必要的幂等、顺序排队、停止、预算和租约安全基础。没有完成整个设计，也未完成真实模型兼容性验收。客户端
`apps/web/src/app/capabilities.ts` 的 Agent 开关继续为 false；仅 Vite DEV 且 `VITE_AGENT_PREVIEW=true` 时可访问新
`/agent`。本次没有提交、推送、合并或部署。

已可验证：创建/重开本人会话、持续文字问答、运行中排队、停止、刷新恢复、任务/片段/结果快照、认证 SSE 续传、错误后新任务。阶段 2
的研究/知识工具/材料/引导/完整续跑，阶段 3 的业务审批/回执/侧栏，阶段 4 的 MCP/长期记忆/完整跨端均未开放。阶段 5
没有质量证据，未加入子 Agent。

## 实现位置与契约

Java 后端新增 `DontsKb-server/agent` 业务模块，分 domain/application/infrastructure/interfaces；身份扩展为公开
`ExecutionIdentity`，不跨入身份内部实现。公开契约为 Java 静态 OpenAPI；客户端生成 客户端
`packages/api-client/backend-openapi.yaml` 和 `src/backend-schema.d.ts`，没有手改生成类型。CLI 仍只暴露外部知识能力，不增加内置运行循环。

新增 **V21__agent_question_answer.sql**：产品
conversations/tasks/runs/events/results、model_connections/configured_models，以及独立 `agent_scope_session_state`。未修改
V1–V20。普通答案限64KiB，当前没有大型材料或S3结果能力。

| 公开 API                                              | 实现                                  |
|-------------------------------------------------------|---------------------------------------|
| GET `/api/v1/agent/models`                            | 服务端非秘密模型绑定与可受理状态      |
| GET/POST `/api/v1/agent/conversations`                | 最近50个会话、幂等创建                |
| GET `/api/v1/agent/conversations/{id}/snapshot`       | 一致快照与 sequence                   |
| POST `/api/v1/agent/conversations/{id}/tasks`         | 幂等受理、默认排队、每会话最多100任务 |
| POST `/api/v1/agent/tasks/{id}/cancel`                | 撤销排队或请求框架停止                |
| GET `/api/v1/agent/conversations/{id}/events?after=…` | authenticated fetch SSE；无 URL 凭据  |

Web 新实现位于 `apps/web/src/features/personal-agent`，不消费旧Pi DTO。复用 `@dontskb/ui`
、tokens、AgentScroller和AgentResponse。草稿、待受理操作和当前会话按origin/owner/conversation隔离；未知受理沿用原操作标识，明确拒绝允许修改输入。旧AgentProvider继续不初始化。

## 框架与安全核对

以 [v2.0.4 release](https://github.com/agentscope-ai/agentscope-java/releases/tag/v2.0.4) 和 Maven 2.0.4 sources JAR
核对公开API，未照搬main。实际使用
HarnessAgent、RuntimeContext、AgentEvent、AgentStateStore/JdbcAgentStateStore、OpenAIChatModel。2.0.4的 `maxRetries(1)`
才代表一次尝试，且禁用子Agent后仍会注册 `wait_async_results`，已显式移除并测试目录为空。

本次实际JAR包含 Harness/Core/JDBC/OpenAI
2.0.4、Reactor3.8.8、框架Jackson2.21.7和产品Jackson3.1.7；没有Jedis/Lettuce/SQLite或WebFlux应用切换。真实Tomcat
MVC验证成功；框架和产品mapper各自隔离，不修改全局JsonCodec。

owner与发起设备会话在受理时冻结；后台只保存不可逆会话引用，运行中复核Sa-Token撤销/到期。框架状态写入和产品事件/结果均校验租约与fencing。每次模型订阅前持久预留，最多12次请求/300秒，传输重定向与自动重试关闭。后台最多2任务，每会话1个活动任务；Servlet不等待长执行。

领取时冻结此前成功问答，最多4轮/24,000
UTF-16字符，超限整轮省略并在详情显示。正常provider终止与应用完整性检查均通过后，才同事务保存结果、检查记录、状态和事件。截断/过滤/缺失终止不能完成。检查策略是
`answer_presence_v1`，不是语义正确性的程序证明。

停止先stopping，再cancelled；关闭页面只断开观察。JVM重启的过期执行保留预算与片段，进入blocked/execution_interrupted，不自动重发未知模型请求。7天过期增量的最大sequence之前必须重新读取快照；最终答案继续保留。

独立只读审查发现并修复：异常finish_reason误完成、多轮上下文缺失、明确拒绝后草稿冻结。新增终止边界、历史窗口、草稿拒绝测试，并重新执行真实JDBC/HTTP/SSE/浏览器链路。

## 本次实际验证

| 命令                                                                                                                                                          | 结果                                                                                  |
|---------------------------------------------------------------------------------------------------------------------------------------------------------------|---------------------------------------------------------------------------------------|
| `./mvnw -q -pl agent -am test`（后端）                                                                                                                        | 通过；Agent 7条；上游common/identity同时通过，无模型密钥                              |
| `python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb`（后端）                                                                            | 通过；真实Flyway/PostgreSQL/Redis/JAR/MVC SSE；真实JDBC 6条，无跳过；合成模型HTTP传输 |
| `corepack pnpm --filter @dontskb/web test`                                                                                                                    | 174文件、1141测试通过                                                                 |
| `corepack pnpm --filter @dontskb/web build`                                                                                                                   | TypeScript与Vite构建通过；已有大chunk警告                                             |
| `corepack pnpm --filter @dontskb/api-client check` / `test`                                                                                                   | 类型检查通过，9测试通过                                                               |
| `corepack pnpm --filter @dontskb/api openapi:generate`                                                                                                        | 通过；只生成旧Nest契约，没有替代Java生成流程                                          |
| `corepack pnpm --filter @dontskb/api-client backend:generate --source /Users/donts/Desktop/DontsKb-server/backend-app/src/main/resources/static/openapi.yaml` | 通过；Java快照与类型同步                                                              |
| `node apps/cli/scripts/generate-java-content-schema.mjs`                                                                                                      | 通过；内容schema范围未变化                                                            |
| `python3 -m unittest discover -s scripts/tests`（后端）                                                                                                       | 28通过                                                                                |

服务器 `python3 scripts/check_docs.py` 检查79份Markdown无断链；客户端本次涉及文档的相对链接检查无缺失。新增前端文件Biome检查通过，两仓库
`git diff --check` 通过。

浏览器由 `apps/web/scripts/agent-acceptance.mjs`
驱动当前Web与真实Java，不拦截业务响应，不启用trace/HAR。检查390/1440浅深色、真实发送/停止、错误后继续、长回答滚动、固定composer、当前会话/草稿/结果刷新恢复及程序化composition保护。没有浏览器运行时错误。

最终完整链路证据位于后端 `.local/agent-tests/56d02aea6d90/`：`report.json`、`http-report.json`、`browser-report.json`、
`jdbc-acceptance.log`。截图为 `screenshots/desktop-light.png`、`desktop-dark.png`、`mobile-light.png`、`mobile-dark.png`、
`mobile-error.png`。这些画面使用合成材料，未包含真实业务内容。

## 全量检查中的未通过项

`./mvnw -q verify` 在当前工作区的 knowledge 模块仍有5条正文属性往返失败：

- NativeContentContractTest.roundTripsNativeContentWithoutPublishingPrototypeRoot
- ContentNodeObjectsTest.absentAndExplicitlyEmptyAttributeObjectsKeepDistinctWireShapes
- ContentNodeObjectsTest.typedNodesRetainTheirOriginalWireShape
- NativeEditorFlowTest.mergedCellsCanCoverAnOtherwiseEmptyRowButUncoveredRowsRemainInvalid
- NativeEditorFlowTest.realSchemaTenFixtureRoundTripsEveryNodeMarkAttributeAndExplicitNullWithoutTranslation

共同表现是缺失attrs变成空对象。开始后检测到 `knowledge/api/content/TiptapNodes.java`
有并行修改；未覆盖或混入本次Agent实现。不能声明全量后端通过。Agent专用验收使用显式选择的Agent/协议/架构测试，构建真实JAR并执行6条JDBC接受与HTTP/浏览器验收；这些结果不替代上述失败。

## 尚未验证及下一步

真实模型未配置本次专用测试凭据，未发起真实计费请求；合成provider不能证明模型语义质量、厂商兼容性或真实取消计费。MCP未接入/未实测。未验证原生macOS/Android、真实跨设备操作、手机软键盘、物理中文输入法或屏幕阅读器。当前只有Web响应式任务流与服务端跨会话快照，不能称移动端完整任务流程已完成。

阶段2继续实现Plan/Skills、知识工具、冻结业务材料、语义rubric、引导与完整恢复。后续再加入审批/回执/MCP/记忆；阶段1目前不需要新增产品取舍。开放生产入口前，仍需真实模型专项验收及当前全量后端失败解决。
