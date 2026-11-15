# Sonar整改续轮：包含Agent

[文档导航](../README.md) · [上一轮记录](2026-11-07-sonar-remediation.md)

日期：2026-11-08。基线提交为 `a74b05e`。用户已明确将 Agent 纳入本轮，并授权按仓库规则统一排版；同时明确普通导入和静态导入均允许星号。本轮未提交、推送或部署。

## 本轮修复

实际读取 IDEA SonarQube for IDE 的 01:48 全项目报告：20个文件47条。修改后通过界面触发全项目复扫，02:01报告为16个文件18条；正文契约修复后02:06再次全量复扫仍为18条；剩余项均能定位到当前代码，不以已失效的旧标记作为结果。

- 22处异常断言先准备参数、构造对象或取得ID，再由lambda单独执行预期拒绝的调用。包含四个Agent真实验收类和收集API测试；保留原有断言与拒绝场景。MCP的 `callAsync` 返回延迟执行的 `Mono`，准备阶段不会执行业务，断言仍覆盖 `block` 触发的调用。
- Agent两处轮询改用Awaitility等待实际PostgreSQL锁或受控MCP初始化状态。SQL轮询使用 `pollInSameThread`，保留持锁事务上下文、10秒上限和失败定位。
- 外部操作验收清理不再使用空catch：只接受竞态场景已明确断言的业务拒绝，意外异常、超时或中断会使测试失败；中断恢复标记，finally继续清理本账号任务。此处对应两条告警。
- 收集测试的固定操作ID改为有说明的常量；附件上传的未使用异常绑定改为 `_`；OpenAPI测试直接对Map提取security并核验显式空数组，保留匿名入口覆盖全局Bearer配置的契约。
- 移除Agent附加Checkstyle的 `AvoidStarImport`，同步[导入规范](../coding-conventions.md#2-导入与类型引用)和门禁说明。保留未使用导入清理、格式、复杂度、字段文档、禁止var等其余规则；没有关闭Sonar规则或添加抑制。

## 保留的18条

| 规则 | 数量 | 核实依据 |
| --- | --- | --- |
| S3577 | 4 | 四个 `Agent*Acceptance` 类由 `agent-integration` profile显式选择，依赖专用隔离环境；保留名称以维持默认快速测试与普通integration的发现范围。 |
| S6878 | 4 | 字节数组record的访问器提供防御复制；equals内部直接比较私有字段，避免record解构经访问器额外复制整段字节。外部不可变边界不变。 |
| S5961 | 5 | 设备授权、媒体、维护、发布及富文本测试覆盖完整业务场景；保留必要断言，不为数量门槛拆散场景或删掉验证。 |
| S2925 | 2 | WebMetadataFlowTest本地故障服务器故意延迟响应头及分片正文，用于验证完整请求共享绝对截止时间；属于被测输入，并非等待服务就绪。 |
| S1075 | 1 | BLOG_PATH_PREFIX（`/blog/`）是产品公开路由前缀，按用户要求保留，不增加标注。 |
| S5693 | 2 | 20MiB单文件和22MiB multipart请求预算来自附件契约，另有实际字节、表单和归属检查；保持既定上限，不将此审阅当作并发容量基准。 |

## 全量回归发现的正文契约问题

扩大到全量快速回归时，5个既有测试失败：`NativeContentContractTest`、`NativeEditorFlowTest`、`ContentNodeObjectsTest` 发现缺失attrs变为显式空对象，JSON往返不相等。基线中的 `attributes(EmptyAttributes)` 和 `attributes(TextBlockAttributes)` 在空属性时错误返回空Map；修正为协议约定的null，并说明缺失与空对象的区别。已有测试提供实际失败证据，修后全量快速测试通过；没有修改预期、放宽校验或新增重复测试。

## 排版与迁移文件

保留用户在IDEA中的导入和成员组织调整，按授权执行全仓Spotless。首次真实验收发现IDEA批量排版改写30份既有SQL迁移，其中PostgreSQL `->` 被拆为 `- >`，V19迁移失败。逐份核对去空白内容与基线一致后，将这30份文件恢复为基线的精确字节，避免SQL语法破坏与已应用迁移的checksum漂移；没有重写迁移内容、删除已有数据库或修改迁移规则。随后使用新建的本次专用中间件重跑。

## 本次验证

- `./mvnw -B -ntp spotless:apply verify`：修复正文契约后全量通过，81个测试类、405个快速测试，失败/错误/跳过均为0；八模块及父工程BUILD SUCCESS，包含公共和Agent附加Checkstyle、Spotless、ArchUnit与拓扑检查。
- `./mvnw -B -ntp verify -Pintegration -Dtest=ContentNodeObjectsTest,NativeEditorFlowTest,NativeContentContractTest -Dsurefire.failIfNoSpecifiedTests=false -Dit.test=NativeEditorIT,RichContentIT,ContentOperationsIT`：正文契约、原生节点与编辑回归15个快速测试，以及3组13个真实HTTP/数据库场景全部通过，失败/错误/跳过均为0。
- `python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb --skip-browser`：迁移恢复后33个真实适配场景及18项HTTP检查通过，临时证据位于忽略目录 `.local/agent-tests/1c5430078931/`。正文契约修复后最终再次完整执行通过，同样为33个真实适配场景和18项HTTP检查，最终证据为 `.local/agent-tests/99852527e489/`。
- 规则调整前首次validate因26条Agent星号导入违规失败；按用户明确允许星号导入的约定移除该项检查后，完整门禁通过，没有跳过质量阶段。迁移语法失败及正文5个回归失败均按上文修复并实际重跑。
- 只读独立复核未发现可确认阻塞问题，确认并发等待、延迟执行的MCP断言、协议空值语义，以及30份迁移与基线精确一致；静态复核不代替执行结果。
- 文档检查覆盖88篇Markdown，0坏链；`git diff --check` 通过。

模型和MCP使用本次本地确定性传输夹具；未访问真实模型、真实MCP服务，未重新执行浏览器验收。数据库、Redis和对象存储为本次专用真实Docker依赖；测试仅回收自身资源，没有重启Docker或操作日常数据库、容器与卷。


## 继续处理剩余告警

用户随后要求继续整改，明确将新上传收紧为文件6MiB、multipart请求8MiB；`BLOG_PATH_PREFIX`（`/blog/`）保持原样，不加抑制注解或IDE误报标记。

- 四个Agent验收类改名为 `Agent*AcceptanceIT`。普通 `integration` 显式排除这些类，`agent-integration` 显式选择新名称，默认快速测试范围不变；当前[测试入口](../testing.md)已同步。
- 四种含字节数组的record使用identity、严格运行时类型判断后比较内部字段，保留值相等、hashCode、诊断脱敏与防御复制；比较不再触发record模式建议，也不会额外复制整段附件。
- 五个大IT按可独立运行的业务场景重组：设备授权与撤销重启、媒体当前内容与历史生命周期、活动连接拒绝备份与联合恢复、发布快照/文章/站点撤回、富文本创建/历史/样式往返。原断言多重集核对无缺失；清理限流状态和恢复源应用使测试不依赖顺序，没有移动断言到无语义helper或删掉覆盖。
- 慢响应测试用定时调度制造350ms响应头延迟与每10ms分块，用Awaitility等待真实完成条件。先完成真实传输warmup，再确认响应头和分块已到达，且500ms绝对预算在750ms内终止；只接受网络取消对应的IOException或NETWORK_ERROR，不再使用Thread.sleep。
- 新上传的领域限额和multipart配置为6MiB/8MiB，前端超限检查、导入累计6MiB、公开说明和生成API契约同步；导出累计/ZIP继续独立使用20MiB。新增真实HTTP测试验证恰好6MiB成功、下一字节413且不新增元数据。
- 已存对象读取保留独立20MiB有界预算，新上传限额不会把合法已存附件变成500。新增7MiB存储读取回归，实际失败后修复；客户端也先确认已提交的恢复资源，再对实际新上传执行6MiB检查。
- 并行Builder工作新增的异常断言只将反射Method查找、列表和对象准备移出lambda，保留原构造校验。

02:32由IDEA触发并读取全项目复扫，截图确认只剩1条S1075（BlogSyndication的`BLOG_PATH_PREFIX`（`/blog/`）），Security Hotspots为空。该条按用户要求原样保留，没有新增SuppressWarnings、关闭规则、调整Sonar阈值或更改IDE问题状态。

### 本轮继续验证

共享target曾与另一聊天的clean/构建冲突，出现ApiErrors/BackupArchive缺失class的伪失败；未据此修改业务代码。随后将807份当前源文件复制到本轮临时目录 `/tmp/donts-sonar-validation-75ec31d748`，逐份SHA-256比对后独立构建，不读取日常.env，不共享target。验证后比对发现的资产读取三文件已单独同步并回归；另一个聊天的计划文档变化不作为已验证源码差异。

- 快照执行 `./mvnw -B -ntp verify -Pintegration`：9分52秒BUILD SUCCESS，83类486个快速测试、18组78个真实集成测试，失败/错误/跳过均为0。普通integration没有误选Agent专用验收；包括Docker正式镜像、备份恢复、HTTP、SQL回滚和本轮重组场景。
- 资产读取修复执行 `./mvnw -B -ntp -pl asset -am spotless:apply test -Dtest=S3StorageTest,AssetFlowTest,IdempotentAssetUploadTest -Dsurefire.failIfNoSpecifiedTests=false`：17项通过，新读取回归先红后绿。
- 客户端新增6MiB上传边界回归先实际失败，修复后资产API与导入对话框20项定向测试通过；api-client与Web类型检查通过，Java OpenAPI通过 `backend:generate --source` 同步，不手改生成类型。
- 同步资产读取修复后，在同一隔离快照执行 `python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb --skip-browser`：新命名的四个AcceptanceIT共33个真实适配场景、18项HTTP检查通过。证据为快照的 `.local/agent-tests/5fdd9c4e7f1e/`，安全摘要和源文件manifest复制到本仓库忽略目录 `.local/sonar-tests/20261108-remaining/`。
- 最终本地文档检查90篇、0坏链，`git diff --check`通过。未提交、推送或部署。后续预签名直传为用户追加的独立实现，不将本段旧协议验收当作新协议已经验收。

## 预签名功能完成后的最终复扫

用户解锁后11:03全工程扫描为9条，新增8条已修复；11:04为2条，11:06复扫最终1条，Security Hotspots与Taint Vulnerabilities为空。唯一保留项是`BLOG_PATH_PREFIX = "/blog/"`的S1075，用户明确要求不改、不作标记。此前文档把它解释为sitemap命名空间不准确，已纠正。代码、真实直传回归与本轮完整验证见[直传验收记录](2026-11-08-presigned-asset-upload.md)。
