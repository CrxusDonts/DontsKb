# 通用个人 Agent 阶段 2：复杂研究纵向切片

阶段 2 的代码和本地确定性纵向验收已完成。模型传输明确为合成服务；没有真实模型质量或兼容性证据，生产 Agent 开关继续关闭。阶段 3 实施中，阶段 4 尚未交付；阶段 5 没有引入依据。

## 可运行链路

真实 HarnessAgent 2.0.4 原生 Plan、受信任 Skills 与 Toolkit → 本人知识搜索/读取 → 冻结版本和分页材料 → 模型覆盖/依据/限制自检及一次补齐 → 产品确定性完成判定。支持排队编辑、显式引导目标 revision、停止、同任务显式继续和框架 JDBC 检查点恢复。

每次用户授权限 12 次模型请求、32 次工具、300 秒主动时间；引导和进程恢复保留原预算。显式“继续任务（新预算）”才开启新授权轮次，累计用量保留。单份材料64KiB，最多20份、合计1MiB，单页12000字符；大于16KiB的材料通过已持久操作键上传私有S3。租约失效后的不确定上传按原键恢复，不覆盖字节。

关键实现为 Java `agent` 模块中的 `KnowledgeMaterials`、`KnowledgeTools`、`PlanFilesystem`、`TrustedSkills`、`TaskExecutionMiddleware`、`FencedAgentStateStore`，以及客户端 `features/personal-agent`。Flyway 新增 V22 研究任务、材料和检查记录；V23 是资源上传操作日志。业务只通过 knowledge.api / asset.api 访问；框架内部执行状态没有充当正式业务回执。

## 当前验证证据

- `python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb`：专用 PG/Redis/S3、真实 Flyway/JDBC 11+1 项、原生工具循环、authenticated fetch SSE、重启/恢复与浏览器通过。后端证据目录 `.local/agent-tests/c877b1c05dfe`。
- `python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb --skip-jdbc`：同一已验收后端构建的 HTTP/浏览器重跑通过，证据 `.local/agent-tests/43121b8bba41`。移动材料截图额外断言实际 colorScheme=dark；没有用截图文件名推断主题。
- Web 全量 175 文件/1145 测试、TypeScript 检查、Vite 构建通过。API 客户端类型/9项测试、Python脚本28项测试通过。
- 运行了要求的 `corepack pnpm --filter @dontskb/api openapi:generate`；Java 静态 OpenAPI 另通过 `@dontskb/api-client backend:generate --source .../DontsKb-server/backend-app/src/main/resources/static/openapi.yaml` 生成。CLI Java 内容 schema 脚本运行，生成内容未变。
- `./mvnw -q verify` 全量失败于既有 knowledge 的5项原生 attrs/null/空对象回环断言：`NativeContentContractTest.roundTripsNativeContentWithoutPublishingPrototypeRoot`、`ContentNodeObjectsTest.absentAndExplicitlyEmptyAttributeObjectsKeepDistinctWireShapes`、`ContentNodeObjectsTest.typedNodesRetainTheirOriginalWireShape`、`NativeEditorFlowTest.mergedCellsCanCoverAnOtherwiseEmptyRowButUncoveredRowsRemainInvalid`、`NativeEditorFlowTest.realSchemaTenFixtureRoundTripsEveryNodeMarkAttributeAndExplicitNullWithoutTranslation`。未覆盖或重置并行编辑中的正文适配代码。

真实模型、真实外部 MCP、原生桌面/移动桥接、物理中文输入法、设备软键盘和屏幕阅读器均未验收。浏览器响应式视口和程序 composition 事件不替代这些验收。未提交、推送、合并或部署。
