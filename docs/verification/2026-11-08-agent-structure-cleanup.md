# Agent结构清理：零行为安全切片

[文档导航](../README.md) · [实施计划](../superpowers/plans/2026-11-08-agent-structure-cleanup.md) · [命名规范](../coding-conventions.md#agent-模块命名词汇表)

本轮只整理服务端结构，未提交、推送、合并或部署。不是全部六步均已实现：**步骤1按用户停止条件保留，未完成应用用例上移或纯CRUD仓库化**；其余机械命名、现状核对和内部协作者拆分已完成并验证。

## 前提与起始边界

S4-1/S4-2/E1/E2的实现与四组回归已在当前工作树；本轮基线实际执行用户a并加上ExternalActionBudgetTest、ExternalActionWorkerTest、LargeEditCompletionTest、CaptureConfirmReplayTest：21组47项通过，失败/错误/跳过均0。没有把上轮验收当作本轮重跑。

起始服务器有616项未提交状态，客户端有20项，OpenAPI有254647字节的既有git diff；这些并行改动全部保留。本轮不能同时保留它们又令整个仓库的git diff为空，因此采用起始字节/哈希作零增量证据，未清除旧差异。OpenAPI文件与客户端diff/status保持起始内容，31份迁移文件与清单哈希不变；没有本轮迁移、HTTP契约或客户端改动。

先等待可读表达式任务明确释放源码/规范/Maven，再开始写入；保留其ProductionExpressionStyleTest、Builder、具名局部变量和求值/回调次序。

## 步骤结果

| 步骤 | 本轮实际结果 |
| --- | --- |
| 1 用例上移 | 停止，未实施。原ApprovalStore/ExternalActionStore等端口包含决策命令，既有测试直接构造Mybatis并验证这些入口。改为纯CRUD并改注入新用例，需要调整内部端口与测试装配，超出仅机械import/名称更新的约束；没有应用层依赖Mapper/Row的伪分层，也没有兼容壳。 |
| 2 后缀统一 | 五类按Store端口名改名，端口/构造/事务/SQL不变。新增独立命名守卫，先观察五类命名不符而红，再改名变绿。 |
| 3 端口卫生 | 起始源码已完成：三网络类型位于infrastructure/mcp/transport，端口按能力分包且仅接口；本轮无包移动，不添加未使用McpTransport。 |
| 4 两个大类 | 保持公开门面，拆出五个包级非Spring协作者，保留公开构造参数和事务注解。 |
| 5 文档 | coding-conventions词汇表、architecture、agent-runtime同步实际结构，并明确未完成的用例上移。 |
| 6 验证 | 用户a、完整verify、作用域格式、Python、链接/差异及结构证据通过；另加真实Agent隔离验收，见下。 |

步骤1的具体约束点：CaptureConfirmReplayTest直接new MybatisApprovals并调用confirmCapture；ExternalActionBudgetTest直接new MybatisExternalActions并验证claim后的状态/预算；ApprovalService和ExternalActionWorker等以原Store端口装配，既有测试mock的也是该端口。完整上移不是必须改变业务行为，但不能在固定端口和固定mock/装配的同时把这些入口从仓库移除。独立复核未发现满足全部现约束的机械路径。此项是尚未完成的必需工作，不标作可选项；后续需要允许内部端口和测试装配调整，业务断言仍应保持。

## 改名、新增与职责

| 旧名 | 新名 |
| --- | --- |
| MybatisApprovals | MybatisApprovalStore |
| MybatisExternalActions | MybatisExternalActionStore |
| MybatisCaptureGrants | MybatisCaptureGrantStore |
| MybatisMcpConnections | MybatisMcpConnectionStore |
| MybatisPersonalMemory | MybatisPersonalMemoryStore |

五类所在能力包不变，MybatisTaskStore保持原名；McpTools中静态hash引用及两处既有测试类型引用只做对应机械替换。

- MybatisTaskStore：732→422行；保留原6参数构造及所有公开方法、事务。TaskLifecycle负责状态转移、恢复/重排、rubric、完成判定、锁与fencing；BudgetReservations负责模型/工具预算预留SQL协调，两者留在持久化同包，原事务覆盖完整委派。
- McpGateway：440→161行；保留原1参数构造与公开方法。CatalogProbes负责目录、schema和部署契约，ActionExecutor负责写入/核实/只读调用，CredentialCodec保留请求头回调内的延迟解密。五参数perform仍在门面动态调用六参数重载；真正dispatch回调、超时、异常映射和业务回执绑定不变。
- 新增 [AgentStoreNamingTest](../../backend-app/src/test/java/com/donts/backend/bootstrap/AgentStoreNamingTest.java)，按实现的Store接口自动校验Mybatis命名，不修改已有测试的断言或mock。

`find agent/src/main/java -name '*.java' | sort`的对照为111→116文件：5个改名、5个新增协作者、0个包移动；前后完整清单与映射保存在私有证据。三个网络类型已在正确目录，不计为本轮迁移成果。

## 行为不变证据

- 26个搬移方法的方法体token逐项相同，仅增加协作者接收者限定；公开签名与事务注解相同。
- 请求头解密回调token原样，五参数perform的重载动态调用原样；没有提前运行授权/dispatch或解密。
- 18个既有Agent测试经归一化核对，除机械类名/import外无变化，断言、stubbing、mock结构不变。
- 所有Mapper/Row、应用代码/端口、MCP transport与31份迁移保持起始字节；OpenAPI与客户端无本轮增量。
- 独立只读评审再次核对全部Java增量、事务/装配/锁/回调，未发现Critical/Important；不以评审替代实际测试。

## 实际验证命令与输出

```sh
./mvnw -q -pl agent,backend-app -am -Dspotless.check.skip=true -Dtest='EditHarnessTest,FrameworkResumeTest,ResearchHarnessTest,MaterialBudgetTest,TaskPolicyTest,ResearchPolicyTest,HistoryWindowTest,ModelBoundaryTest,Harness204Test,OpenApiContractTest,ModuleTopologyTest,ArchitectureTest,McpActionPolicyTest,McpActionHarnessTest,McpSecurityTest,McpTransportTest,PersonalMemoryTest' -Dsurefire.failIfNoSpecifiedTests=false test
./mvnw -B -ntp verify
python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb
python3 -m unittest discover -s scripts/tests
python3 scripts/check_docs.py
git diff --check
find agent/src/main/java -name '*.java' | sort
```

| 检查 | 本轮实际输出摘要 |
| --- | --- |
| 基线a+四修复 | 21 suites，47 tests，0 failures/errors/skipped |
| 新命名守卫红 | 1 test失败，准确列出五个旧Mybatis名称 |
| 改名后a+四修复+守卫 | 22 suites，48 tests，0 failures/errors/skipped |
| 拆协作者后a+四修复+Builder/表达式守卫 | 25 suites，131 tests，0 failures/errors/skipped |
| 最终用户a原命令 | 17 suites，40 tests，0 failures/errors/skipped |
| 完整verify | 521 tests，0 failures/errors/skipped；9个reactor项目SUCCESS，BUILD SUCCESS；最终补验30.254s（首次23.184s） |
| Scoped Spotless apply | exit 0；只格式化13个本轮Agent生产文件及本轮新增命名测试，不碰capture或旧测试格式 |
| Python | Ran 28 tests，OK |
| 文档 | Checked 97 Markdown files; 0 broken local links |
| diff及结构核对 | git diff --check通过；OpenAPI/客户端起始差异与migration哈希一致；结构清单111→116 |

真实Agent隔离验收通过：33项真实PostgreSQL/Flyway/JDBC适配、18组HTTP及17组浏览器检查，浏览器errors为0，保留29张截图。不是使用fixture替代真实数据库或SSE；模型/MCP服务是明确的合成协议端点。

## 证据、后置与限制

私有证据目录：`.local/agent-structure/20261108-cleanup/`，包含基线、命名红测、步骤2/4/最终a、完整verify、格式/Python/文档日志、`invariance.json`、`structure-diff.json`、前后Java清单、原始源码与既有API/客户端差异。真实Agent最终目录：`.local/agent-tests/87574c33bb16/`；首次验收目录`.local/agent-tests/09c3d31cd6ee/`同样保留。

能力优先子打包明确为**后置，逐切片演进**；既有Tools名称不额外批量调整。ProposalDecisions、ExternalOperations、CaptureGrants、MemoryCuration及纯CRUD端口化按上述停止条件保留，未创建占位实现。没有验证真实模型、真实外部MCP、真机/原生壳、物理中文输入法、移动软键盘或屏幕阅读器，不据此宣称全部Agent设计或全部结构任务完成。

## 并行编辑后的最终补验

首次验收完成后，11:53:15检测到不属本轮的CompletionReviewer改动：仅把未使用的 `catch (RuntimeException error)` 绑定改为Java25的 `_`，业务表达式未变。本轮未覆盖或认领，差异单列于parallel-difference.diff并排除于本轮文件清单。重新执行当前源码完整verify（521项全过）与完整Agent隔离验收（87574c33bb16），验收前后116个Agent生产文件SHA-256完全相同。最终报告以此固定快照为准，不用旧hash冒充当前验证。
