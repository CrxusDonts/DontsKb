# Agent 阶段2/3/4：四项Important修复

日期：2026-11-08，Asia/Shanghai。范围仅S4-1、S4-2、E1、E2及指定文档/脚本卫生；未做可选凭据指纹调整，没有扩展其他Minor。保留两个checkout的已有修改/工作树/本地产物；未提交、推送、合并或部署。新Agent与legacy生产开关都保持false，公开HTTP协议与Flyway迁移没有改动。

## 修复与逐项红→绿

| 条目 | 红测实际结果 | 最小修复及绿测 |
| --- | --- | --- |
| S4-1 | `ExternalActionBudgetTest` 1项失败：预算预留失败仍调用 `proposal(...,unknown,...)`，没有rejected | 未派发write持久化rejected及 `budget_exhausted_before_dispatch`，同目标waiting任务进入blocked；该提案可单独reject，任务可显式申请新预算；核实终态只返回rejected，不派发/不增加核实用量。单元1项、真实PG工具32次和时间240001ms两个边界通过 |
| S4-2 | `ExternalActionWorkerTest` 4项中3项失败：首轮授权、末次授权或初始化失败被归unknown；修复后临时回退分类再次4项中3项失败，确认回归能抓住缺陷 | HTTP适配在最终授权与取消检查之后、executeOpen之前报告匹配工具名及operationId的tools/call派发。worker仅在已派发或原lookup已有未知写时保留unknown；其余rejected并保存安全原因码。单元4项、真实撤销/过期fence及官方MCP单次派发观察通过 |
| E1 | `LargeEditCompletionTest` 1项失败，批准的大正文在evidence抛 `PAYLOAD_TOO_LARGE` | 使用有界的已批准变更计划摘录、变化块身份及独立权威回执，显式标明摘要截断/未全文复核。完整候选、回执不改写；删除before+after的48000硬阻塞。单元1项、真实60000字符文章准备/确认/原生恢复/模型完成检查→completed通过，回执完整 |
| E2 | `CaptureConfirmReplayTest` 1项失败：首次expired后同操作重试抛 `OPERATION_CONFLICT` | locked仍先检查owner、operation/action/digest；expired/rejected/cancelled/applied在waiting状态校验前返回已决视图。单元1项、真实HTTP同operationId+digest两次返回expired/200，改变digest仍409，无收集写入 |

红测先于对应生产修复；没有以编译失败充当缺陷复现。S4-2测试回调位置纠正后还运行了分类回退红测。中间遇到新增字符串常量的Checkstyle门禁，仅在本次文件提取常量后重跑，没有放宽质量规则或覆盖capture代码。

红日志：`/tmp/dontskb-agent-review-fixes/s4-1-red.log`、`s4-2-red.log`、`s4-2-red-rollback.log`、`e1-red.log`、`e2-red.log`。最终绿结果在同目录 `targeted.log`、本次完整运行 `jdbc-acceptance.log` 和下述 `tests.json`。个别早期名为green的中间日志记录格式门禁失败，不作为通过证据；以最终摘要为准。

## 实现文件与状态保护

后端：

- `agent/application/port/ExternalActionStore` 增加内部未派发拒绝入口；`MybatisExternalActions/ExternalActionMapper` 以owner/proposal/fence/mode和dispatching/unknown条件更新，保存原因；只影响同目标且仍等待的任务，不复活取消任务。已过期但可证明未派发的同fence写可拒绝；已改lookup或新fence不能被旧worker覆盖。
- `ExternalActionWorker`、`McpGateway`、`BoundedMcpHttpClient/PinnedMcpHttpClient` 增加实际HTTP工具请求的派发观察；初始化、通知、目录查询及被末次授权拦截的请求都不冒充写入派发。保留官方AgentScope/MCP客户端、禁重定向/自动重试和原有网络安全边界。
- `ApprovalService.evidence` 每提案最多4000个JSON字符；已批准变更摘录最多1000个UTF-16字符且避开代理对边界，完整变化ID按1024个JSON字符预算保留前缀。摘要/身份截断及未重新复核全文有明确limitations；`AgentScopeEngine.review` 提醒模型不能声称全文或截断部分已验证。当前最多10份提案，完整回执仍单独传入。
- `MybatisApprovals.confirmCapture` 调整终态返回顺序，保留操作指纹、digest及归属检查。
- 新增上述4个单元测试类，扩展 `AgentExternalActionAcceptance`；`scripts/test_agent.py` 纳入全部新类及三条真实HTTP断言。

客户端没有业务行为改动，仅按要求对 `apps/web/scripts/java-acceptance.mjs`、`java-extension-acceptance.mjs` 执行Biome格式化。没有运行这两份脚本的业务流程验收；本轮实际运行的是Agent浏览器脚本。

本轮没有新增数据库迁移。V29/V30是已有的受控远程操作/核实预算迁移，没有重写。没有改公开HTTP请求/响应schema，因此无需生成HTTP镜像与类型；内部Java端口新增方法不是公开HTTP协议变化。

## 本轮实际命令与输出

工作目录：服务器 `/Users/donts/Desktop/DontsKb-server`，客户端 `/Users/donts/Desktop/DontsKb`。完整运行证据为server `.local/agent-tests/079b9582f933/`；汇总与源码SHA256冻结在server `.local/agent-review-fixes/2026-11-08-important/`，包括脱敏日志、`tests.json`、`source-sha256.json`、HTTP/浏览器报告。没有复制包含环境变量的Surefire XML。

服务器定向实际执行：

```bash
./mvnw -q -pl agent,backend-app -am -Dspotless.check.skip=true '-Dtest=EditHarnessTest,FrameworkResumeTest,ResearchHarnessTest,MaterialBudgetTest,TaskPolicyTest,ResearchPolicyTest,HistoryWindowTest,ModelBoundaryTest,Harness204Test,OpenApiContractTest,ModuleTopologyTest,ArchitectureTest,McpActionPolicyTest,McpActionHarnessTest,McpSecurityTest,McpTransportTest,PersonalMemoryTest,ExternalActionBudgetTest,ExternalActionWorkerTest,LargeEditCompletionTest,CaptureConfirmReplayTest' -Dsurefire.failIfNoSpecifiedTests=false test
```

退出0，选定21套44项通过。随后完整入口未跳过JDBC、浏览器或格式检查，重新打包并冻结当前JAR：

```bash
python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb
```

实际输出：

```text
Agent deterministic transport acceptance passed. Evidence: /Users/donts/Desktop/DontsKb-server/.local/agent-tests/079b9582f933
Unit 47 DB 33 failed 0
HTTP checks: 18
Browser checks: 17 Errors: []
```

47项为完整脚本选定的23套单元/架构/契约测试，不是整个后端所有领域；33项为Persistence19、MCP3、ExternalAction10、S3材料1，全部0失败/错误/跳过。脚本只使用本次显式 `TEST_DATABASE_URL` 和自行创建的PG/Redis/S3/合成协议进程；按归属清理自身资源，未连接日常库或读取.env。

其他实际命令与输出：

| 命令 | 输出/结果 |
| --- | --- |
| `corepack pnpm --filter @dontskb/web test` | `Test Files 182 passed (182)`；`Tests 1164 passed (1164)` |
| `corepack pnpm --filter @dontskb/web check` | `tsc --noEmit`，退出0 |
| `corepack pnpm exec biome check --write apps/web/scripts/java-acceptance.mjs apps/web/scripts/java-extension-acceptance.mjs` | `Checked 2 files ... Fixed 2 files` |
| `corepack pnpm exec biome check apps/web/scripts/java-acceptance.mjs apps/web/scripts/java-extension-acceptance.mjs` | `Checked 2 files ... No fixes applied` |
| server `python3 -m unittest discover -s scripts/tests` | `Ran 28 tests ... OK` |
| server `python3 scripts/check_docs.py`、客户端受影响文档本地链接核对 | `Checked 86 Markdown files; 0 broken local links`；客户端4份零断链 |
| 两仓库 `git diff --check` | 最终退出0 |

仅本次Java文件运行Spotless apply：`./mvnw -q spotless:apply -pl agent,backend-app -DspotlessFiles=...`（正则限于本次14个类名），未批量格式化其他领域。随后完整验收的常规质量门禁通过。

## 复核与未验证边界

独立只读复核未发现本轮新增Critical/Important，检查了未派发拒绝的fence/mode/取消边界、HTTP派发观察、摘要诚实性及capture指纹守卫。复核没有运行第二份Maven或更改代码。

知识模块已有5项正文往返失败不属于本轮，未覆盖其修改，也未在本轮重跑所有知识测试；本轮没有宣称后端全量绿色。capture并行Spotless工作未覆盖、未修改；最终本轮完整入口未被格式检查阻断。其他线程的Agent职责/分包整理是后续独立工作，本报告证明释放前冻结摘要对应的修复版本，不能冒充整理后的再次验证。

官方Harness、MCP客户端、Java/PG/S3/认证SSE与浏览器均实际运行；模型与本地JSON-RPC MCP端明确是合成验收服务，不等于真实模型质量或实际外部服务的幂等/CAS/权限能力。真实模型、真实外部MCP、真机、物理中文输入法、真实软键盘、原生壳及屏幕阅读器未验证。未启用阶段5或主动自动化。

历史 `ea0d7b2076d2` 仅用于阶段4受控写入后前端的历史证据引用；本轮使用079b9582f933，不把旧截图/旧结果算作当前重跑。生产开关仍关闭，不提交、不推送，等待复核。
