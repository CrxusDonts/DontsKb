# E2B 接入评审修复计划

按用户贴出的评审逐项核实并直接修复，当前会话串行执行红→绿，不重新设计或派生实现 Agent。保留两仓库全部既有修改，不提交、推送、合并、部署，不删除本地产物，不改秘密文件。以[沙箱设计](../specs/2026-11-14-agent-sandbox-design.md)、当前公开契约和真实 2.0.4 发布包为准。

证据目录：`.local/e2b-review-fixes-20261114/`。每项先记录真实失败，再最小修改；数据库只使用脚本创建并显式传入的 TEST_DATABASE_URL。新增迁移从 V46 开始，不重写 V1–V45。

1. [x] **渲染异常与取消**：扩展 E2bArtifactRendererTest/E2bRenderControlTest，主异常保留、关闭失败附带安全诊断、DELETE 丢响应后 GET404 核实；基线 ProductionExpressionStyleTest 先红，按本轮明确授权修复 ReasoningTextTranslator 命名 Builder。
2. [x] **致命工具错误**：用真实 Harness/ToolExecutor 复现异步异常被吞；SandboxRuns 授权保留原故障，执行范围锁存致命错误，框架不得把致命失败记录为已执行成功或再请求模型。
3. [x] **检查点恢复与写入顺序**：区分无检查点和合法空检查点，恢复不重新装载 reuse；execute 前保存，文件写入成功后先持久工作区再向框架返回成功，失败不能留下“成功工具+旧文件”组合；真实重启验收。
4. [x] **资产键与临时恢复**：先红覆盖不同 operation 同 placement（并发/同内容/异内容/过期）、未知 PUT 字节不符、缺失对象恢复。持久预留唯一目的地并返回 OPERATION_CONFLICT，已验证字节才 stored；过期缺失终结且不伪造存储成功。
5. [x] **到期扫描与保留期**：用真实 PG 证明正常历史不重复扫描；持久完结/待处理状态和部分索引，合法任意相对路径可回收；RUNS 与需要上层引用保护的 SNAPSHOTS 分流，每项失败隔离，活动检查点不可删。补必要索引、明确预算 metric、call_id 宽度及 MyBatis 锁查询缓存配置，并运行真实事务回归。
6. [x] **Skill 修订闭环**：本人可查询同名 active/revoked 的当前修订；发布 UI 显示更新/重新启用并冻结 baseRevision，冲突和未知结果不自动更新；HTTP/OpenAPI/生成客户端及真实浏览器覆盖。
7. [x] **其余已核实细节**：composer 超长 starter 一次消费，详情按完整状态显示；补契约 413/no-store/required；修复临时对象 N+1、字段 code 序列化、缺失检查点错误分类、SecureRandom 复用和当前任务材料查询。分层建议若与已确认纯 JDK 公开值类型设计冲突，记录技术裁决，不做无关包迁移。
8. [x] **完整验证与文档**：定向后跑标准 ./mvnw verify、完整隔离 Agent/沙箱/备份恢复/真实 E2B/真实模型；Web test/check/build、API/CLI、Python、触碰文件格式、生成无漂移、两仓库文档及 diff 检查。增加嵌套 .DS_Store 与 Bun 临时文件忽略，不物理删除。报告每条红绿、当前失败和未验边界。

公开 HTTP 以服务端 OpenAPI 为准；需要新增本人 Skill 查询或列表参数时同轮生成镜像/类型与 CLI schema。生产 Agent 两项客户端开关保持 false。真实服务与模型失败不能被 fixture、重试标签或缓存报告冒领为通过。

## 已核对的修复接缝

- 致命故障在每个 FencedSandbox 执行范围锁存，CodeArtifactTools/原生文件工具错误钩子接入；框架保存前和下一模型请求先检查，不将普通可修正输入错误锁成致命。SandboxRuns 非 running 时保留原 outcome。
- restore 返回 Optional 区分无检查点与合法空检查点；inputs 始终只读投影，reuse 只在没有检查点时装载。原生文件写完成后先持久检查点，再允许工具成功进入框架；execute 前仍检查点，收尾归档失败不覆盖主错误。
- V46 对 upload requests 增加受控 managed_key 唯一声明、临时 pending/stored/expired/conflict 状态、区域和重试时间；先固定唯一目的地再 PUT。历史重复声明按已有正式/临时资产优先选原记录，其余保留为 conflict，不删除数据。部分索引只覆盖未决临时请求，正常历史退出扫描。
- 通用 asset sweep 只清理 RUNS；SNAPSHOTS 由 WorkspaceCheckpoints 在 task 行锁和引用条件下领取 expiring 状态，S3 在事务外删除，重启可重领；各行失败延后重试，不能毒死后续项。合法相对路径由已有 PlacementPaths 验证，不硬编码两个文件名。
- Repository 不另开 REQUIRES_NEW。预留/发布等需要多个写入的步骤由单条原子 SQL 或应用边界事务完成，外部字节 I/O 保持事务外。临时批量行映射一次查询，不再 owner/find N+1。
- Skill 使用有界同名查询（包含 revoked）取得当前修订；默认 active 列表语义不变。UI 必须先显示查询到的更新/重启用说明，确认时固定 revision，409 只允许显式重新读取，未知结果沿原 operation 精确重试。
- 纯 JDK 的 asset.api.placement 是已确认共享值契约，不迁移包或复制领域类；临时字节按设计不进入不可变 assets 备份门禁，缺失检查点明确不可恢复。两项建议的技术边界在报告中说明。


## 本次完成证据

完整结果与保留失败见[评审修复报告](../../verification/2026-11-14-agent-sandbox-review.md)。最终 JAR `8e3d2b93…`：标准 verify、37 项真实 JDBC、完整 Agent HTTP/浏览器 `28c1c1cc70c4`、11 个原操作的真实 E2B/浏览器 `5c5a260e4c78` 与真实模型/E2B独立重测 `a232da448bfe`（2 操作）均通过；产品清理 forced=0。真实模型首次90秒终态等待超时仍保留，不宣称其提供方根因已修复。Web 1421、API17、CLI43、Python45，以及完整备份/恢复2项、真实渲染6项已执行。未验证真实外部MCP、真机/物理输入法/原生壳/屏幕阅读器。

文件写入采用成功后立即持久快照以保证框架一致；未合并所有文件写快照，保留有界成本。纯JDK placement和临时对象备份边界保持确认设计，技术裁决已写专题/报告。没有提交、推送、部署、覆盖环境或删除已有数据/本地产物。
