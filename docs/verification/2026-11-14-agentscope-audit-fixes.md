# AgentScope 2.0.4 接入修复与验证（2026-11-14）

依据[全接入审查](2026-11-14-agentscope-usage-audit.md)与[实施计划](../superpowers/plans/2026-11-14-agentscope-audit-fixes.md)修复。

完成 A1–A6、Model能力/metadata透传、MCP有界优雅关闭和沙箱命令/字节快照一致性修复。优先使用已核实的 AgentScope 2.0.4 正式发布能力，没有以官网新类型或 main 替代当前发布契约。

两个工作树包含大量既有及同期枚举/时间线改动，整个 Git diff 不等于本次变更。生产开关保持关闭；没有提交、推送、部署、日常服务重启或真实外部模型调用。V49仅增量新增reasoning_summary偏好，未重写原迁移。

## 修复内容

| 范围 | 当前实现 |
| --- | --- |
| A1 推理摘要 | AgentModelFactory 显式配置原生 reasoning.summary=auto，个人设置默认关闭并冻结进模型版本。删除 ReasoningTextTranslator，不把终止时的 raw 元数据伪装为实时增量；不支持摘要时不自动降级重发。 |
| A2 工具进度 | StatelessResponsesModel 即时转发工具片段，交原生累加器组装；终止前仍校验调用身份、完整 JSON 对象及正常结束，损坏/未完成参数不得派发。AgentScopeEngine 消费原生开始事件，持久化 preparing:tool 展示进度；Web 显示准备动作，准备不计执行预算。 |
| A3 恢复 | ApprovalResumption 将全 PENDING 交原生空输入恢复并重新走权限；真实2.0.4外部阶段是 ALLOWED 加 assistant external-request 标记，必须有匹配正式回执。孤立 ALLOWED、矛盾状态和未知结果不自动重派。 |
| A4 记忆 | PersonalMemoryModel 经原生 MemoryGetTool 读取完整合法产品规模，去除固定2000行裁剪。50条、每条1024码点且大量换行的末条仍进入模型；每次订阅重读权威投影，撤销生效。 |
| A5 MCP | BoundedMcpClientWrapper/ExplicitCatalogMcpTransport 只握手；CatalogProbes 显式分页，20页/20工具/累计序列化页64KiB/整体15秒，单响应512KiB。冻结目录执行不再发现，远端列表通知不能触发无界加载。 |
| A6 Plan | ResearchPlanMode 复用原生 PlanModeManager/PlanWriteTool，仅适配研究入口与提示，消除不存在的 plan_exit 指令；研究不获得正式写权限。PlanFilesystem 的 exists/offset/limit 语义同时修正。 |
| Model 包装 | 转发上下文窗口、两项原生结构化输出能力和 ChatResponse metadata；保留加密推理、store=false。 |
| MCP 生命周期 | 原生 closeGracefully 最多2秒，异常/超时回退 immediate close；finally释放HTTP并清理initialized/cache，利用SDK原生幂等。真实本地会话DELETE/latch覆盖正常、超时和网络断开。 |
| 沙箱一致性 | 命令前后保存快照，后快照成功才发布命令结果；恢复分页检查全部账本，未知/缺后快照/顺序不明明确阻塞。已知回放恢复匹配文件字节且不重新执行；81条合法命令可恢复，无80条总量上限。 |

框架继续负责工具循环、权限、流式组装、Plan及Memory工具；应用负责owner、预算、fencing、正式写入/回执和恢复判据，没有引入历史兼容或自动回退。

## 前端、迁移与契约

- 模型设置复用 SettingsRow/Switch，新增“显示推理摘要”；Key不回显。`V49__agent_model_reasoning_summary.sql` 为不可变版本新增boolean字段。
- 模型设置 GET/PUT 显式提供 reasoningSummary；PUT必填，与严格JSON反序列化一致。currentAction文档说明preparing阶段，仍使用持久化 authenticated fetch SSE。
- 从服务端OpenAPI重新生成客户端镜像和TypeScript类型，未手改生成文件；生成时保留同期时间线契约。
- 实际浏览器发现待确认任务没有整任务停止入口：先用pending-cancel.test.tsx复现，再为running和waiting_confirmation提供composer停止；停止不批准提案。
- 同步agent-runtime、dependencies、architecture、模型设置专题、客户端运行说明和索引。原审查报告保留历史结论并链接本报告。

## 红→绿证据

日志根为服务端`.local/agentscope-usage-audit-20261114/`。编译和并行质量门禁失败不算目标行为红。

| 范围 | 实际RED | 最终GREEN |
| --- | --- | --- |
| A1/Model | native-settings-isolated-red.log：10中5失败；native-capabilities-red.log：7中2失败 | 摘要配置、能力、null/非对象拒绝通过，纳入完整Maven |
| 原生实时HTTP | streaming-red.log：1失败，请求缺原生summary | 本地HTTP/latch阻止终止时已收到原生摘要和工具片段，最终Maven通过 |
| A2/进度 | progress-harness-red.log：9中2失败；progress-web-red.log：6中1失败 | 模型/Engine/契约定向45项通过；浏览器上游未结束时已有准备进度且工具预算为0 |
| A3/A4 | task-2-isolated-red-final.log、task-2-mixed-marker-red.log：PENDING恢复、长记忆、矛盾外部状态失败 | 正式Maven25项通过；包含真实ReActAgent、SchemaOnlyTool外部标记和撤销 |
| A5/关闭 | task-3-isolated-red.log；task-3-session-red.log真实DELETE实验3/3失败 | 正式Maven24项通过，含有界发现及真实网络优雅关闭/回退 |
| A6/沙箱 | task-4-isolated-red.log：9中7失败；restore：14中4失败；fatal/page各新增1失败 | 正式Maven43项通过，tar字节跨run恢复且新SDK执行0次 |
| 设置/契约 | settings-web-red.log：7中1失败；summary-contract-red.log：6中1失败 | UI7项、契约6项通过；实际保存/CAS/离线草稿/JVM重启原版本验收通过 |
| 待确认停止 | pending-cancel-red.log：2中1失败，无onStop | pending-cancel-green.log：2/2通过，再重跑Web和浏览器 |

独立最终代码审查没有Critical/Important。MCP关闭缺口先补真实会话红测试再修复；详细分工与各轮命令在`.superpowers/sdd/2026-11-14-agentscope-audit-fixes/`报告中保留。

## 实际命令与结果

完整当前Maven（无测试排除，Checkstyle开启）：

```sh
./mvnw -Pagent-integration verify -Dspotless.check.skip=true -Dsurefire.failIfNoSpecifiedTests=false
```

`.local/agent-tests/537f015115a4/jdbc-acceptance.log`：BUILD SUCCESS。逐类汇总903项unit，0失败/错误、33项按条件跳过；专用PostgreSQL/JDBC集成38项，0失败/错误/跳过。不能把33项跳过算执行通过。45/25/24/43定向集不与完整回归累加。

原样`python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb`曾被全仓Spotless的342处并行格式差异阻断，**原样入口不能报告全绿**。仅格式化本次42个Java文件，不覆盖其他模块。完整profile由临时本地运行器仅附加上述format-skip和no-specified-tests参数；每轮实际命令在scoped-maven-command.json。早期诊断性排除同期时间线测试的尝试不作为最终证据；最终无测试排除。

在上述已验证的当前JAR上，分别运行专用Java/PG/Redis/S3和浏览器：

```sh
python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb --skip-jdbc
python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb --scenario model-settings --skip-jdbc
```

两条均退出0。主场景证据`.local/agent-tests/71dcdcf20920/`覆盖真实认证SSE、审批写入/冲突/未知核实、排队/引导、停止、记忆、MCP SDK协议及长内容桌面/移动浅深色；provider和外部MCP业务端为本轮合成服务。模型设置证据`.local/agent-tests/d748db12197b/`覆盖加密配置、幂等/CAS、重启后旧任务保持原模型/Key/摘要版本、新任务用新版本；浏览器保存清空密码、冲突和离线重载保留草稿。`--skip-jdbc`复用已完成903+38回归的构建，仍新建隔离服务执行HTTP/浏览器，不复用旧浏览器结果。

其他实际执行：

```sh
corepack pnpm --filter @dontskb/api-client backend:generate --source /Users/donts/Desktop/DontsKb-server/backend-app/src/main/resources/static/openapi.yaml
corepack pnpm --filter @dontskb/api-client check
corepack pnpm --filter @dontskb/web test
corepack pnpm --filter @dontskb/web check
corepack pnpm --filter @dontskb/web build
corepack pnpm exec biome check <本次9个客户端文件>
python3 -m unittest discover -s scripts/tests
python3 scripts/check_docs.py
corepack pnpm check:docs
git diff --check
```

pnpm命令在客户端、Python在服务端执行；diff分别在两仓库执行。最终Web计数、构建与卫生输出见收尾记录，不用历史报告代替。

最后一轮`web-test-post-cancel.log`：207测试文件、1449测试全部通过；`web-check-post-cancel.log`退出0；`web-build-final.log`退出0（保留既有大chunk告警）；API生成和api-client类型检查退出0。`python-tests-final.log`：49项通过。Biome对9个文件检查通过（先write只格式化1个新测试），服务端本次42文件定向Spotless通过，全仓门禁限制如上。JSDOM存在既有navigation未实现提示，未宣称零告警。结构化摘要见[verification-results.json](2026-11-14-agentscope-audit-fixes/verification-results.json)。

收尾实际输出：服务端`Checked 163 Markdown files; 0 broken local links.`，客户端`Checked 287 Markdown files; 0 broken local links.`；两仓库`git diff --check`均退出0；服务端OpenAPI与客户端镜像`cmp`退出0；42文件定向Spotless最终check退出0，9文件Biome最终check无修改。生产`backendCapabilities.agent=false`、`legacyAgentEnabled=false`已复核。日常运行实例没有重启，本轮可运行证据来自隔离实例。

## 浏览器与边界

| 场景 | 证据 |
| --- | --- |
| 上游未完成，桌面浅色准备进度 | [截图](2026-11-14-agentscope-audit-fixes/native-stream-light.png) |
| 同阶段移动宽度深色/固定composer | [截图](2026-11-14-agentscope-audit-fixes/native-stream-dark.png) |
| 系统设置桌面浅色 | [截图](2026-11-14-agentscope-audit-fixes/model-settings-desktop-light.png) |
| 系统设置移动宽度深色 | [截图](2026-11-14-agentscope-audit-fixes/model-settings-mobile-dark.png) |
| 设置冲突保留草稿 | [截图](2026-11-14-agentscope-audit-fixes/model-settings-conflict.png) |
| 审批未知结果保留原操作并核实 | [截图](2026-11-14-agentscope-audit-fixes/approval-unknown-mobile-dark.png) |
| 移动端错误恢复 | [截图](2026-11-14-agentscope-audit-fixes/mobile-error.png) |

[浏览器结果](2026-11-14-agentscope-audit-fixes/browser-report.json)记录11类流程、7组布局测量与空page-error列表；[模型设置结果](2026-11-14-agentscope-audit-fixes/model-settings-browser-report.json)单独记录真实配置UI流程。截图已经打开目视复核，移动宽度准备进度、固定composer和未知审批恢复可见。

原生流式实验使用本轮合成provider的真实HTTP SSE；latch阻止结束时，真实Servlet/authenticated fetch/浏览器仍收到摘要和准备进度，排除了本次链路必须等待整轮结束的缓冲。它不证明真实供应商首片速度或摘要支持。

未调用真实模型、真实外部MCP或E2B；本地真实SDK网络实验及合成服务不替代外部验收。沙箱恢复使用真实tar和受控SDK，未进行远端进程崩溃/E2B回收实验。未验证物理中文输入法、真机软键盘、原生壳、屏幕阅读器、生产代理或多副本SSE。保留2.0.4受控桥接与检查点结构的版本耦合，升级仍需固定版契约回归。
