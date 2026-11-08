# Agent 结构清理安全切片实施计划

> 使用 executing-plans 按用户指令逐步执行，不提交。规格为本轮用户提供的结构清理指令；本计划记录当前源码核实后的约束冲突和可执行范围。

用户2026-11-08提供的指令为本任务规格。参考其顺序，零行为变更；不提交/推送/合并/部署，不更改既有测试的assertion/stubbing/mock结构。

## 核实与裁定

- 四项Important实现及对应测试已在当前工作树，等待构建窗口释放后先跑本轮基线。
- 当前616项服务器脏状态、20项客户端脏状态，OpenAPI已有254647字节diff。不可使全仓git diff为空而覆盖它们；按本轮起始字节/哈希作增量零变更证明。migration哈希单独记录。
- Step1 stopped: ApprovalStore/ExternalActionStore等现有端口包含confirm/approve/claim/finish决策语义；现有CaptureConfirmReplayTest与ExternalActionBudgetTest直接构造Mybatis实现验证这些入口，ApprovalService/Worker/Memory模型等以原端口mock装配。把实现改为纯CRUD并切换用例注入，需改变端口/测试装配，不能仅做机械import。按用户停止条件不进行此步，不引入兼容壳或应用层依赖Mapper/Row的伪分层。保留事务在原公开门面。
- Step3 already done in starting source: 三个网络类型已在infrastructure/mcp/transport，端口已按能力分包。未出现需要新增McpTransport接口的应用依赖；不建空抽象。
- 当前另一个线程只读验收冻结源码，待其明确释放再写生产、规范或启动Maven。

## 执行与检查

- [x] 获取构建窗口释放，确认起始源快照不变；执行用户a加四项Important回归（仅增加运行选择，不修改测试）。
- [x] 新增持久化适配器命名架构守卫；先红（5种旧名称），再机械改名5类及服务端引用。原构造参数/事务/端口保持；跑a。
- [x] 核对Step3已完成路径与应用端口仅接口；记录无新增迁移；由上述a覆盖。
- [x] TaskLifecycle/BudgetReservations作为同包非Spring内部协作者，逐方法搬移；公开MybatisTaskStore构造参数和@Transactional注解保持，SQL/锁/调用顺序不变。
- [x] CatalogProbes/ActionExecutor/CredentialCodec作为同包非Spring协作者，McpGateway公开签名保持；headers中的解密依旧延迟到请求构造回调，真实派发回调和异常映射不变；跑a。
- [x] 规范词汇表与architecture/agent-runtime同步，明确当前决策仍在持久化门面、能力用例上移后置，不能宣称Step1完成。现有McpTools等只记录Toolset角色，不额外改名。
- [x] 本轮触碰Java scoped Spotless；完整a、完整verify、新架构守卫、Python/docs/diff，真实Agent隔离验收。
- [x] 对照before证明既有测试仅名称/import token改变、SQL/迁移未变、OpenAPI与客户端无本轮修改；输出新增/改名/移动清单与完整证据。

若出现非机械性失败，恢复该步对应before快照（只恢复自己触碰部分），记录具体失败，不调整旧断言或mock来使测试通过。

## 最终结果

本轮安全切片已完成：521项完整verify、用户a的40项、131项扩展定向、33项真实适配/18HTTP/17浏览器、Python28项及格式/文档/增量核对通过。Step1按停止条件未做；其余实际边界见[交付报告](../../verification/2026-11-08-agent-structure-cleanup.md)。不提交/推送/部署。
