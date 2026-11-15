# Tavily 四类工具实现与验证

本次实现Java Agent的Search、Extract、Crawl、Research，范围和参数见[Tavily工具](../features/tavily.md)，执行记录见[计划](../superpowers/plans/2026-11-11-tavily-tools.md)。没有提交、推送或部署；生产Web的Agent/legacy开关保持false，公开OpenAPI没有差异。

## 实现

- 应用层`application/tavily`负责研究幂等、授权、提交状态和完成门禁；`TavilyGateway`与`TavilyResearchStore`是端口。
- `infrastructure/tavily`固定调用官方端点，Bearer只在头中传递，无代理/跳转/应用重试，4并发、60秒完整期限、512KiB响应限制和真实连接取消；通过统一JsonUtils解析JDK值，没有新依赖。
- `engine/tavily/TavilyTools`把四种能力注册为五个函数（研究提交/查询分开）。现有ACL、工具预算、冻结材料、引用、任务租约和会话撤销继续生效；未配置密钥时不装配工具，正式业务写入仍需原审批。
- V36增量迁移创建`agent_tavily_research`；先持久提交意图，只有拿到真实ID才绑定。owner/task/目标修订和凭据版本共同限制查询，唯一键与CAS防重复提交/迟到覆盖。未知提交不自动重发；未完成研究不能因模型返回文本而完成任务。
- Web只增加五种动作名称和三种研究阻塞说明，复用既有来源查看器，没有新增页面、组件体系或HTTP接口。

## 证据与红→绿

本轮证据目录：`.local/tavily-implementation/20261111-hjoipw0b/`。目录在服务端本地，日志不含真实凭据。起始差异与哈希留档，原有Responses模型改动、环境文件和OpenAPI哈希核对未变；`UnifiedHarnessTest`保留原始并行差异，仅追加本次DI/目录适配。

| 场景 | 红证据 | 绿证据 |
| --- | --- | --- |
| 五工具目录 | `red-catalog.log`：缺少五项 | `regression-final.log` / `regression-counts.json` |
| 请求校验/实际HTTP适配 | `red-transport.log`：尚无能力类，属于编译红；随后真实回环测试覆盖请求、Bearer、跳转、响应限制、超时与取消 | `green-deterministic.log`、最终101项Agent回归 |
| Research权威状态 | `red-research-compile.log`：缺类；`red-post-submit-lease.log`：已知ID在随后失租时丢失 | `regression-final.log`：10项状态测试通过 |
| 取消派发分类 | `red-cancel-before-dispatch-valid.log`：派发前取消错误记UNKNOWN | `regression-final.log`：派发前FAILED、派发后UNKNOWN且禁止重发 |
| 框架工具循环/预算/完成门禁 | `red-tools.log`、`red-harness.log`：能力未接入；真实2.0.4 Harness确定性模型调用验证 | `green-harness.log`、最终回归 |
| 真实PG迁移/MyBatis | `red-persistence.log`：V35无新表、3项目标失败 | `persistence-final.log`：V1–V36迁移成功，3项通过 |
| 空报告与大内容 | `red-response-budget.log`：空报告被接受、转义输出132197字节 | `green-deterministic.log`与最终reader测试 |
| 中文工具/阻塞文案 | `red-client-labels.log`：8项失败 | `client-test-final.log`：2文件33项通过 |

编译红只证明未实现新接口，不等价于行为缺陷复现；报告中单独区分。新增测试不依赖真实模型密钥。

## 本轮实际命令与结果

```bash
# 完整类名列表原样保存在证据目录regression-classes.txt
./mvnw -q -pl agent,backend-app -am -Dspotless.check.skip=true \
  -Dtest='AgentModelFactoryTest,CaptureConfirmReplayTest,CompletionReviewerTest,DocumentCreateProposalTest,DocumentReadEvidenceTest,EditHarnessTest,EditToolProtocolTest,EventSignalTest,ExternalActionBudgetTest,ExternalActionWorkerTest,FrameworkResumeTest,Harness204Test,HistoryWindowTest,LargeEditCompletionTest,MaterialBudgetTest,McpActionHarnessTest,McpActionPolicyTest,McpSecurityTest,McpTransportTest,ModelBoundaryTest,PersonalMemoryTest,ResearchHarnessTest,ResearchPolicyTest,StatelessResponsesModelTest,TaskPolicyTest,TavilyClientTest,TavilyHarnessTest,TavilyRequestTest,TavilyResearchTest,TavilyResponseReaderTest,TavilyToolCatalogTest,TavilyToolsTest,UnifiedHarnessTest,OpenApiContractTest,ModuleTopologyTest,ArchitectureTest,DtoBuilderContractTest,DtoConstructionArchitectureTest,ProductionExpressionStyleTest,AgentStoreNamingTest' -Dsurefire.failIfNoSpecifiedTests=false test
```

`regression-final.log`：Agent 33类101项通过；backend-app 7类101项中100通过、1失败。失败为任务开始前已有的`ReasoningTextTranslator.java:28`触发`ProductionExpressionStyleTest`；该文件内容哈希与起始一致，未覆盖并行工作。Architecture/OpenAPI/模块/DTO/命名检查通过，不能宣称整个命令全绿。

```bash
python3 scripts/test_tavily.py
python3 scripts/test_tavily.py --live --agent-env agent-model.env
./mvnw -q -pl backend-app -am -DskipTests -Dspotless.check.skip=true package
python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb --skip-jdbc
```

- `persistence-final.log`：专用临时PG、显式TEST_DATABASE_URL，3项通过；只回收本轮创建的容器。
- `live-tavily-final.log`：1项真实服务测试通过，实际Search返回来源，Extract取得网页正文，Crawl取得站内内容，Research mini提交后按同一ID取得完成报告和来源。第一次真实Crawl过泛的入口返回零条，保留失败日志；改用精确公开文档URL后完成两次四接口验证，没有把零条结果伪称爬取成功。未记录密钥、远端作业ID或报告正文。
- `build.log`：构建成功。
- `agent-http-browser.log`：命令最终失败，不能报通过。完整HTTP/SSE场景成功，结果见`.local/agent-tests/4a350bd4a787/http-report.json`（21项检查）；真实PG/Redis/S3、JAR重启、审批/回执/预算/续传均运行，模型与MCP是明确标记的本地合成协议。该命令`--skip-jdbc`复用本轮已构建JAR，另有Tavily专用真实JDBC验收。
- 浏览器在`apps/web/scripts/agent-acceptance.mjs:83`的既有`kind=auto`断言处失败（实际`agent`），没有走完桌面/移动流程，不能提供本轮完整UI截图验收。该脚本本轮未修改；细节在同目录`browser.log`与`browser-failure-details.json`。

```bash
# 客户端根目录
corepack pnpm --filter @dontskb/web test
corepack pnpm --filter @dontskb/web check
corepack pnpm exec biome check apps/web/src/features/personal-agent/messages/task-message.tsx \
  apps/web/src/features/personal-agent/task-banner.tsx \
  apps/web/tests/unit/features/personal-agent/messages/task-message.test.tsx \
  apps/web/tests/unit/features/personal-agent/task-banner.test.tsx

# 服务端根目录；仅格式化本次新文件，未碰并行模型与capture违规
./mvnw -q -pl agent,backend-app \
  '-DspotlessFiles=.*/tavily/.*[.]java,.*/Tavily[^/]*Test[.]java' spotless:check
python3 -m unittest discover -s scripts/tests
python3 scripts/check_docs.py
git diff --check
```

Web全量194文件1372项通过；类型检查通过；Biome 4文件通过；Spotless范围检查通过；脚本测试33项通过；文档链接检查通过。两仓库`git diff --check`通过。日志分别在`client-full.log`、`client-check-final.log`、`client-biome-final.log`、`spotless-final.log`、`script-tests.log`、`docs-final.log`。

## 本地运行

沿既有私有预览启动器重启Web/Java/reader，实际环境文件为`agent-model.env`，未覆盖它。已核实新Java进程中的Tavily密钥与文件相同、主Agent本地预览开启、运行JAR与构建字节一致。证据`runtime.json`：Java `/health/ready`、Web `/agent`、reader `/health`均200；Web代理匿名 `/api/v1/auth/me`为预期401。端口仍为8080/5173/4321；不把Vite SPA兜底页视作后端健康证明。

## 评审与未验证边界

完成一次独立fresh代码评审，无Critical/Important。Minor后置：供应商异常返回大量无效来源时，重复limitations可能超过64KiB；现有材料硬限制会拒绝保存，不会超限落库，但研究可能无法完成。后续可对limitations去重并加2000条无效来源的确定性测试。本次不扩大为额外清理。

评审未判断项的裁定：并行模型规范失败和旧浏览器断言均非本次引入，保留并报告；真实模型选工具、自动轮询、远端取消和跨凭据恢复不宣称已验证或实现。保留计划与本地证据，不因技能默认建议而擅自提交或删除工作产物。

真实Tavily四API成功不证明真实模型会正确选用工具；本轮真实Harness使用确定性模型，未完成“真实模型→工具→真实Tavily→最终答案”的联合验收。真实外部MCP、生产发布、原生壳、真机、物理中文输入法及屏幕阅读器也未验收。停止只取消本地HTTP等待，不能宣称远端Research取消或费用退还。未知提交且无远端ID需人工核对，不自动重发。
