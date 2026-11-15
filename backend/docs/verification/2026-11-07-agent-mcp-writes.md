# 2026-11-07 受控 MCP 写入与未知结果核实

## 实际进度

本轮继续阶段4，补上此前只读MCP切片中缺少的外部服务写入：服务连接目录 → 设备提案授权 → 服务操作任务 → AgentScope
2.0.4原生ASK → 不可变完整参数审批 → 后台官方MCP客户端执行 → 持久操作回执 → 原生外部结果恢复与目标完成检查。

响应丢失时持久化为未知，刷新后只能查询原操作，不重发写入。停止不会抹去远端已经提交的真实回执，也不会因迟到回执复活已取消任务。简单问答、知识研究、文章/收集审批和记忆流程保持原边界。生产
`backendCapabilities.agent=false` 与永久关闭的legacy开关未开放；无提交、推送、合并或部署。

此为本地实现和协议验收，不是完整设计的真实环境验收。真实模型、实际外部MCP服务及原生物理设备仍未验证。阶段5没有复杂研究质量证据，不加入子Agent。

## 代码与契约

Java `agent` 新增 `McpActionPolicy/ExternalReceipt`、`McpActionContent/ExternalActionLease`、`ExternalActionStore`、
`MybatisExternalActions/ExternalActionMapper`、`ExternalActionWorker` 和 `McpActionTools`。调整 `McpGateway/McpProperties`
、连接权限快照、`HarnessFactory/AgentScopeEngine`、原生审批恢复、任务完成检查和审批HTTP层。全部位于现有模块化单体，没有独立平台或旧Pi回退。

同级DontsKb客户端 `apps/web/src/features/personal-agent` 增加服务操作发送、设备提案授权、完整参数审批、执行/未知状态、原操作核实与离线核实UUID恢复；复用
`@dontskb/ui` 和tokens，沿用共享移动页面/认证流式桥。`apps/web/scripts/agent-acceptance.mjs` 覆盖本轮真实页面流程。

新增Flyway：

- `V29__agent_external_operations.sql`
  ：任务action、mcp_action提案、executing/unknown状态、proposal-only-connection授权、外部操作/租约/fencing/派发次数和reconcile操作日志。
- `V30__agent_external_verification_budgets.sql`：独立核实请求与时间预留，累计用量投影保留原任务预算。

公开API仍为 `/api/v1/agent`：任务新增 `kind=action`；提案新增 `kind=mcp_action` 及 `executing/unknown`；连接授权新增
`proposal-only-connection`；新增 `POST /proposals/{id}/reconcile`，请求与确认一样传 `operationId,digest`
，返回提案快照。confirm只提交本地确认和外部操作，返回executing，不在Servlet等待远端。OpenAPI镜像、生成类型和CLI正文schema均已重新生成，无手改生成类型。

## 部署与远端契约

仅部署侧 `write-tools` 指定、目录具有操作身份/输入摘要/资源/版本字段，并配置只读 `receipt-tool`
的工具可申请。风险从部署配置取得，远端readOnlyHint=true也不能跳过审批。远程低风险、内容修改和高风险均逐次审批，设备授权仅允许提出提案。任意未知或未满足契约的写工具继续禁止。

参数最多12KiB，完整提案最多16KiB并内联PG，超限拒绝；不在新审批事务内访问S3/MCP。模型不能指定operationId/inputHash或凭据字段。远程稳定operationId为提案UUID，inputHash来自规范连接/工具/参数；用户重复确认不创建新远程命令。

远端适配器必须提供按operationId幂等、baseRevision原子CAS和权威操作查询，返回文本JSON字段
`operationId,status,inputHash,targetId,revision,resultHash`
。applied必须匹配操作/输入/目标/版本/结果摘要；pending/not_found保持未知。字段存在不证明目标服务实现了原子性，真实适配器上线前须独立验证这些语义。没有跨任务资源锁；不同新任务仍依赖远端CAS和独立人工审批。

写入派发从原预算预留一次工具/60秒。明确点击核实才授权一次独立、最多60秒的只读查询；不重置模型任务预算，累计核实用量保留，每项操作最多20次外部派发。核实成功但原模型预算耗尽时，回执仍保存，后续模型执行需明确授权新预算。执行/未知提案存在时禁止steer/resume掩盖未决操作。

## 审查与回归

独立只读审查指出的三项问题已修复：

1. 等待会话锁后使用旧任务/租约，可能在取消或租约过期后继续派发。现在锁后重新查询，并清理MyBatis一级缓存，最后再检查live
   fencing。
2. 迟到回执可能按锁前状态重排已取消任务。现在锁后读取最新任务，保留真实回执但不复活取消状态。
3. 原任务预算耗尽后无法核实未知结果。现在显式核实使用独立且有限的只读预算，原用量持续保留。

并发测试等待真实 `pg_stat_activity` 锁阻塞后才取消/使租约失效，记录确定性红/绿结果（RED证据
`42f8fa2c9775/jdbc-acceptance.log`，最终GREEN证据 `c4a48b217837/jdbc-acceptance.log`
）；测试内清除PG统计快照以观察真实等待。另补请求体准备期间撤销的红/绿测试，将最终授权检查放到实际HTTP executeOpen前。

## 本次实际验证

服务器工作目录为 `/Users/donts/Desktop/DontsKb-server`，客户端为 `/Users/donts/Desktop/DontsKb`。日志保存在
`/tmp/dontskb-agent-204/mcp-action-*.log` 和本次忽略证据目录；不启用trace/HAR、不读取或修改.env。

| 命令或入口                                                                                                                                                                                                                                                                                                                                 | 实际结果                                                                                                                                                                        |
|--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb`                                                                                                                                                                                                                                                                 | `c4a48b217837`：真实Flyway到V30、PG29项通过（Persistence18/MCP3/ExternalAction7/S3材料1），官方Harness及真实HTTP/SSE通过；该次浏览器被嵌套article定位器错误中止，后续修正并重跑 |
| `python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb --skip-jdbc`                                                                                                                                                                                                                                                     | `00451d1c0ff1`：冻结已构建JAR，真实HTTP/SSE、浏览器14组流程通过、20张截图；模型/MCP均为明确合成协议服务                                                                         |
| `./mvnw -q -pl agent -am test -Dtest=McpActionPolicyTest,McpActionHarnessTest,McpTransportTest,McpSecurityTest,PersonalMemoryTest,TaskPolicyTest,HistoryWindowTest,ResearchPolicyTest,ResearchHarnessTest,EditHarnessTest,Harness204Test,ModelBoundaryTest,FrameworkResumeTest,MaterialBudgetTest -Dsurefire.failIfNoSpecifiedTests=false` | Agent23项通过，不需要模型密钥                                                                                                                                                   |
| `./mvnw -q -pl backend-app -am test -Dtest=OpenApiContractTest -Dsurefire.failIfNoSpecifiedTests=false`                                                                                                                                                                                                                                    | OpenAPI2项通过                                                                                                                                                                  |
| `./mvnw -q package -DskipTests`                                                                                                                                                                                                                                                                                                            | 最终Java应用打包通过；测试结果单独列示                                                                                                                                          |
| `./mvnw -q verify`                                                                                                                                                                                                                                                                                                                         | 失败：knowledge209项中5项正文属性/null往返失败；未覆盖并行知识正文改动，不能报告全量Java通过                                                                                    |
| `corepack pnpm --filter @dontskb/web test`                                                                                                                                                                                                                                                                                                 | 179文件1156项通过                                                                                                                                                               |
| `corepack pnpm --filter @dontskb/web exec vitest run tests/unit/features/personal-agent tests/unit/features/agent/agent-capabilities.test.tsx`                                                                                                                                                                                             | 最终定向8文件23项通过，包括未知操作刷新后沿用原核实UUID                                                                                                                         |
| `corepack pnpm --filter @dontskb/web check`、`corepack pnpm --filter @dontskb/web build`                                                                                                                                                                                                                                                   | TypeScript和生产构建通过                                                                                                                                                        |
| `corepack pnpm --filter @dontskb/api-client check`、`corepack pnpm --filter @dontskb/api-client test`                                                                                                                                                                                                                                      | 类型检查与9项测试通过                                                                                                                                                           |
| `corepack pnpm --filter @dontskb/cli test`                                                                                                                                                                                                                                                                                                 | 188项通过                                                                                                                                                                       |
| `corepack pnpm --filter @dontskb/api openapi:generate`                                                                                                                                                                                                                                                                                     | 已执行                                                                                                                                                                          |
| `corepack pnpm --filter @dontskb/api-client backend:generate --source /Users/donts/Desktop/DontsKb-server/backend-app/src/main/resources/static/openapi.yaml`                                                                                                                                                                              | 已执行，包含reconcile说明修正                                                                                                                                                   |
| `node apps/cli/scripts/generate-java-content-schema.mjs`                                                                                                                                                                                                                                                                                   | 已执行                                                                                                                                                                          |
| `python3 -m unittest discover -s scripts/tests`                                                                                                                                                                                                                                                                                            | 28项通过                                                                                                                                                                        |
| `corepack pnpm --filter @dontskb/mobile mobile:build:debug --config src-tauri/tauri.local.conf.json`                                                                                                                                                                                                                                       | debug APK构建通过；未安装/发布                                                                                                                                                  |
| `/Users/donts/Library/Android/sdk/platform-tools/adb devices -l`                                                                                                                                                                                                                                                                           | 无连接设备                                                                                                                                                                      |
| `corepack pnpm exec biome check apps/web/src/features/personal-agent apps/web/scripts/agent-acceptance.mjs apps/web/tests/unit/features/personal-agent`                                                                                                                                                                                    | 25文件通过                                                                                                                                                                      |
| `python3 scripts/check_docs.py`（server）及客户端受影响6份文档链接检查                                                                                                                                                                                                                                                                     | server83份、client6份，零断链                                                                                                                                                   |
| 两仓库 `git diff --check`                                                                                                                                                                                                                                                                                                                  | 通过                                                                                                                                                                            |

后续截图复核还修正了刷新后主题恢复为浅色、入场时颜色尚未稳定的证据问题，并以条件轮询等待视口/模拟inset布局就绪，避免即时测量旧尺寸；没有放宽composer位置断言。

浏览器是实际Chromium页面和真实Java/PG/S3/SSE，模型及MCP为本次合成HTTP/JSON-RPC服务。覆盖390/1440浅深色、长内容滚动、固定composer、审批冲突、离线恢复、跨登录会话、设置及新增服务写入。原生inset/键盘重叠只是布局模拟；程序化composition不是物理中文输入法。

证据目录 `/Users/donts/Desktop/DontsKb-server/.local/agent-tests/00451d1c0ff1` 包含 `report.json`、`http-report.json`、
`browser-report.json` 和截图。本轮新增：`mcp-action-approval-mobile-light.png`、`mcp-action-unknown-mobile-dark.png`、
`mcp-action-receipt-desktop-dark.png`。最终截图已增加显式浅深色文字颜色、color-scheme和标题颜色断言，并关闭截图中的入场动画；已实际查看三张新增截图。

## 未验证与后续

- 没有真实模型请求质量/兼容性或真实外部MCP适配器的幂等/CAS/查询证据，合成协议成功不能替代。
- 无物理设备；未验证原生跨端实际运行、中文输入法、软键盘、屏幕阅读器及真实外部SSE服务。
- 全量Java失败为 NativeContentContractTest 1项、ContentNodeObjectsTest 2项、NativeEditorFlowTest
  2项，涉及属性空对象/显式null/原生树往返，未改写其并行工作；真实模型配置、真实外部服务及设备是后续环境验收前提，不擅自获取或改写凭据。
- 服务操作任务当前仅列目录与准备提案，需要明确资源与baseRevision；同任务外部读取资源再修改尚未接入。
- 当前仍为服务端安装的单个模型绑定，完整设计中的用户自定义模型连接管理尚未实现；远程自动写入授权也未开放。不能宣称整个设计已完成。
- 阶段5须先取得复杂研究质量证据，现不实现只读子Agent。生产开关保持关闭。
