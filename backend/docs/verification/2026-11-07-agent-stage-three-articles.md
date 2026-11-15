# 通用个人 Agent：研究与文章审批实施报告（2026-11-07）

## 完成边界

阶段2的复杂研究链路已完成代码和本地确定性验收；阶段3的**文章审批纵向切片**
已完成并验证。阶段3整体尚未完成：收集箱低风险授权与收集卡片情境仍待实施。阶段4的MCP连接/工具目录、长期记忆和原生移动端完整任务流程未实现；阶段5没有研究质量证据，未加入产品子Agent。

当前生产 `backendCapabilities.agent=false`，只有本地Vite DEV显式 `VITE_AGENT_PREVIEW=true`
可使用新入口。旧Pi请求使用独立且恒为false的legacy开关，未来打开新Agent入口也不会恢复旧链路。本次没有提交、推送、合并或部署；未清理既有工作树、日常数据库或用户资源。

## 本地真正可运行的流程

- 轻量问答；复杂研究的原生Plan、可信Skills、本人知识搜索、冻结材料和S3分页、实际阅读记录、完成自检及一次补齐。
- 会话顺序排队、排队目标编辑/撤销、显式引导、停止、预算预留、会话撤销、断线/进程重启后的同任务显式继续。
- 文章原生正文读取、保留blockId的语义修改、原生Permission/HITL、不可变完整预览、用户确认/拒绝、baseRevision冲突与正式回执。
- 确认第一篇后恢复Harness，继续第二篇目标；消费正式回执后才进行整体目标覆盖检查。确认写入和任务完成是不同事实。
- 确认HTTP响应被丢弃后按原操作查询、同操作重试；浏览器离线后保留审批意图，刷新再核实/重试。
- 文章情境侧栏与Agent中心共享任务；只显式附加已保存文章身份，确认前协调本地草稿，结果到达后读取最新正文并沿用编辑会话的修订保护。

这些流程采用真实Java/JDBC/Redis/S3/HTTP/SSE和浏览器；模型服务明确为合成传输，不是模型质量验收。

## 模块与迁移

- Java `agent`：`KnowledgeMaterials`、`KnowledgeTools`、`PlanFilesystem`、`TrustedSkills`、`TaskExecutionMiddleware`、
  `EditTools`、`ApprovalResumption`、`FencedAgentStateStore`、任务/审批存储与HTTP。
- `knowledge.api.KnowledgeEditApi` 与 `api.edit`：公开现有语义计划/预览/提交协议；`KnowledgeEditFacade`
  复用既有编译、CAS、正文投影、历史与不可变操作回执，不向Agent开放内部仓储或应用实现。
- `asset.api.AssetUploadApi` / `IdempotentAssetUploads`：上传前持久稳定操作键和对象身份；未知PUT结果按相同对象与字节核实，不换键覆盖。
- Web `features/personal-agent`：生成协议客户端、SSE恢复、composer、材料查看、完整提案与回执、按提案独立持久的未知写入记录、编辑会话保护、文章情境侧栏。
- V22：研究任务、材料、阅读记录、目标操作和完成检查；V23：附件上传幂等准备日志；V24：不可变提案、确认操作日志、待确认状态。V21为前一切片已有的任务/JDBC框架表。本次没有改写已应用基线迁移。

PostgreSQL保存权威产品任务/审批/回执；官方JdbcAgentStateStore独立提交执行断点。框架ASK和外部结果通过2.0.4正式API恢复，不能据此跳过业务确认。编辑目标revision变化后，过时ASK断点只保留审计；同revision继续仍使用同一框架断点，预算及业务结果不清零。

## 新增公开协议

`/api/v1/agent` 新增上下文候选、冻结材料分页、排队目标PATCH、steer/resume，以及 `GET /proposals/{id}`、
`POST /proposals/{id}/confirm`、`POST /proposals/{id}/reject`、`GET /operations/{operationId}`
。任务类型包括answer/research/edit，快照含计划、材料、自检和有界提案摘要，SSE增加activity/approval。确认只接收operationId/digest，不接受客户端重构的操作列表。

新提案30分钟有效；确认重验owner、当前与发起设备会话、状态、目标revision、摘要、资源归属和文章修订。正式文章保存、语义操作回执、提案状态及确认操作日志在同一业务事务；最终任务结果在后续完整目标检查通过时单独提交。已提交回执不会因停止或后续失败被改写成未执行。

当前限制：材料每条64KiB、每任务20条/1MiB，分页12000字符；文章原生结构读取64KiB，提案封套4MiB，提案/材料大于16KiB进入私有S3；完成检查证据48000字符，文字答案64KiB。超限明确受阻。12次模型请求/32次工具/300秒主动时间按每次用户授权持久预留；引导、HITL等待后的继续不重置，只有用户显式“继续任务（新预算）”开启新授权。

## 当前执行的验证

| 命令/验证                                                                                                                                                     | 结果                                                                                                                                                                 |
|---------------------------------------------------------------------------------------------------------------------------------------------------------------|----------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb --skip-browser`                                                                     | 通过。证据 `.local/agent-tests/71071f9cb778`；Agent 13项单元、1项附件幂等单元、真实数据库15项、真实S3 1项、模块架构/拓扑/OpenAPI，以及实际HTTP/SSE/重启/审批恢复验收 |
| `python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb --skip-jdbc`                                                                        | 同一已验证构建的最终HTTP/浏览器重跑通过；证据 `.local/agent-tests/742941956197`。真实大提案S3、两篇顺序审批/原预算继续、丢确认响应、冲突/拒绝通过                    |
| `corepack pnpm --filter @dontskb/web test`                                                                                                                    | 177文件、1150项通过                                                                                                                                                  |
| `corepack pnpm --filter @dontskb/web build` / `check`                                                                                                         | 通过；Vite仍有现有大chunk提示                                                                                                                                        |
| `corepack pnpm --filter @dontskb/api-client check` / `test`                                                                                                   | 通过；9项测试                                                                                                                                                        |
| `corepack pnpm --filter @dontskb/api openapi:generate`                                                                                                        | 已运行并通过；旧Nest生成物未改变                                                                                                                                     |
| `corepack pnpm --filter @dontskb/api-client backend:generate --source /Users/donts/Desktop/DontsKb-server/backend-app/src/main/resources/static/openapi.yaml` | 已运行，纳入Java生成协议差异，未手改生成类型                                                                                                                         |
| `node apps/cli/scripts/generate-java-content-schema.mjs`                                                                                                      | 通过，CLI内容schema无新增生成差异                                                                                                                                    |
| `python3 -m unittest discover -s scripts/tests`                                                                                                               | 28项通过                                                                                                                                                             |
| 受影响Web文件Biome、两仓库`git diff --check`、本地文档链接                                                                                                    | 通过                                                                                                                                                                 |
| `./mvnw -q verify` 全量                                                                                                                                       | **失败于下列5项既有knowledge回环断言**；本次新增定向检查未失败                                                                                                       |

全量Java的5项失败与阶段1/2基线相同：

- `NativeContentContractTest.roundTripsNativeContentWithoutPublishingPrototypeRoot`
- `ContentNodeObjectsTest.absentAndExplicitlyEmptyAttributeObjectsKeepDistinctWireShapes`
- `ContentNodeObjectsTest.typedNodesRetainTheirOriginalWireShape`
- `NativeEditorFlowTest.mergedCellsCanCoverAnOtherwiseEmptyRowButUncoveredRowsRemainInvalid`
- `NativeEditorFlowTest.realSchemaTenFixtureRoundTripsEveryNodeMarkAttributeAndExplicitNullWithoutTranslation`

它们涉及并行编辑中的原生attrs/null/空对象保真；未覆盖相关他人修改。不能把当前Java全量检查报告成绿色，也不能据此声称任意复杂富文本的全部修改场景已验收。

## 浏览器与截图

最终目录 `.local/agent-tests/742941956197/screenshots` 保留桌面/移动浅深色、长回答滚动和固定composer、长材料分页、审批未知、并发冲突、文章侧栏截图。实际执行脚本为
`apps/web/scripts/agent-acceptance.mjs`，无请求拦截、trace或HAR；`browser-report.json` 的运行错误为0。

关键文件：`approval-mobile-light.png`、`approval-unknown-mobile-dark.png`、`approval-conflict-desktop-dark.png`、
`article-context-sidebar.png`、`research-material-mobile-dark.png`。深色材料另外断言实际computed colorScheme，不以文件名充当主题证据。

独立审查发现并修复：首提案成功便完成整个任务；同文档旧响应覆盖另一个未知审批。已用两文章实际Harness续跑和按提案独立存储回归验证。浏览器另发现并修复重同步卸载审批面板的问题。编辑引导增加了真实JDBC断点隔离与预算保留回归。

## 尚未验证与后续

真实模型密钥/连接不可用，未做模型兼容性、语义质量或费用实测；没有真实外部MCP连接。原生桌面/移动桥接、跨端完整流程、物理中文输入法、真实移动软键盘及屏幕阅读器未验收。程序composition事件和390px视口不能替代物理设备。

后续按原方案顺序完成阶段3收集箱低风险授权及收集情境，再进入阶段4连接授权/MCP、可纠正撤销的长期记忆和跨端完整任务流程。当前不需要重新决定产品方案；启用生产前仍需真实模型配置和相应真实验收，未提前开放入口。
