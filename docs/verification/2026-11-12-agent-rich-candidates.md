# Agent原生候选、纠错与审批基础片验收

范围为[实施计划](../superpowers/plans/2026-11-11-agent-rich-blocks.md)Task1–4；[设计](../superpowers/specs/2026-11-11-agent-rich-blocks-design.md)中的全部特殊块能力没有完成。没有提交、推送、部署，生产开关仍关闭。

## 真正可用的流程

统一agent可读取真实文章修订/目录/原生子树；以Markdown或原生JSON生成候选，获得具体path/expected诊断后修改同一候选。prepare与inspect可以执行；只有request_document_approval触发原生ASK。错误候选、过期版本及不属于当前目标的候选不产生正式写入。

确认冻结原生DocumentContent与既有ContentEditPlan，不把标题/marks/分栏/表格/代码降为纯文本，不在确认时重算候选。正式确认、冲突、回执和未知确认结果重放沿既有业务链。Web使用现有只读DocumentEditor，HTML审批预览默认暂停。不能解析原生正文时禁用批准。

## 关键实现

- knowledge的KnowledgeDraftApi/ContentDrafts复用CommonMark和类型化节点，检查真实资源归属；不执行代码或联网渲染。
- agent的DocumentCandidates与候选DTO/Store实现owner、task、goalRevision隔离、精确call重放、版本CAS、初次加两次纠正、目标六次修复及重复错误停止。
- V37新增候选头、不可变版本、调用结果、修复用量、系统拒绝五张表；复合归属FK和活动目标唯一约束。未修改已应用基线。
- CandidateTools/DocumentTool、HarnessFactory和ApprovalResumption装配六工具，可信系统拒绝通过正式2.0.4 ConfirmResult回到模型，不伪造用户拒绝。
- ApprovalService的freezeCreate/freezeEdit只冻结PG业务输入，大提案S3上传在fenced事务之外。
- 公开HTTP及OpenAPI没有改变，不生成或手改客户端类型；前端复用既有提案detail中的原生正文。

## 红到绿证据

主证据目录：`.local/20261111-hskk6rvy/`。日志保留首次失败和修复后输出；无真实凭据。

| 缺陷/能力 | 红证据 | 绿证据 |
| --- | --- | --- |
| 真正Markdown/native转换与精确分栏诊断 | red-content-draft、red-draft-operations | green-content-draft、green-candidate-and-content |
| 原生输入不能绕过资产依赖/归属 | red-native-resource（未抛异常） | ContentDraftTest资源守门通过 |
| 候选、有限修复、精确重放 | red-document-candidate及candidate早期失败 | DocumentCandidateTest通过 |
| V37实际表/SQL、版本CAS和归属 | red-candidate-persistence-schema（V36缺表2错误）；新增并发用例的red-concurrent-persistence-schema为3错误 | green-concurrent-persistence，V1–V37，3测试通过（含两连接并发CAS仅一方成功） |
| 错误真实回到Harness，系统拒绝继续执行 | red-candidate-harness、red-candidate-engine | CandidateHarnessTest/CandidateEngineTest通过 |
| S3不跨JDBC事务、批准不重新预览 | red-approval-boundaries（上传发生在事务内/正文被重算） | green-approval-boundaries通过 |
| 非法JSON游标、旧游标、Unicode、long修订 | red-candidate-reading-valid | green-candidate-reading通过 |
| 预算末次无效候选停止；非法准备不能直接完成 | red-repair-completion-valid | green-repair-completion通过 |
| 未校验Mermaid不得借native/Markdown成为READY | red-artifact-gate | green-artifact-gate通过 |
| 不存在候选请求也不能被误判为完成 | red-missing-request-settlement | green-missing-request-settlement通过 |
| 审批HTML不得自动运行 | red-html-preview-behavior（1失败8通过） | green-html-preview-policy（31通过） |
| 浏览器复杂原生预览生命周期 | agent-tests/588a241bac7d的browser错误栈/截图 | agent-tests/95ff1aef8b0a浏览器通过；移除额外lazy/Suspense包装，直接复用编辑器 |
| 最终评审：不存在候选ID导致ASK终止、纯读取错误污染完成判定 | red-review-recovery（2失败，含真实Engine/Harness） | green-review-recovery-final通过 |

## 实际命令和结果

命令在相应仓库根执行；完整输出位于主证据目录，成功不等同真实模型质量验收。

| 命令 | 实际结果 |
| --- | --- |
| `./mvnw -q -Dspotless.check.skip=true test` | 已完整执行；626测试，1失败、6跳过。唯一失败ProductionExpressionStyleTest指向未改动的ReasoningTextTranslator.java:28；agent123测试中122通过1个真实服务测试跳过；knowledge216全部通过。历史正文5失败本轮未复现。详见server-test-delivery.log/server-test-counts.json |
| `./mvnw -q -pl agent -am -Dspotless.check.skip=true -Dtest=CandidateEngineTest,CandidateReadTest,DocumentCandidateTest,CandidateHarnessTest,CandidateApprovalBoundaryTest -Dsurefire.failIfNoSpecifiedTests=false test` | 修复评审问题后通过，green-review-recovery-final.log |
| `python3 scripts/test_rich_content.py` | 仅本轮临时PG及显式TEST_DATABASE_URL，迁移和3项真实持久化测试通过；没有日常库回退 |
| `./mvnw -q -pl backend-app -am -Dspotless.check.skip=true -DskipTests package` | 通过，package-delivery.log；这是构建通过，不冒充全量测试通过 |
| `python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb` | 已执行，JDBC验收前的完整test被同一保护文件规范失败阻断；agent-tests/49bc15f7b407/jdbc-acceptance.log。未改断言/排除规范测试以伪造全绿 |
| `python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb --skip-jdbc` | 通过；使用最终JAR，25项HTTP/SSE/边界检查及完整浏览器流程，证据agent-tests/e974b9426c4b；日志isolated-full-verified.log |
| `python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb --scenario rich-content --skip-jdbc` | 核心真实HTTP/SSE及浏览器通过，agent-tests/95ff1aef8b0a。模型传输合成；截图包含1440/390浅深、全文对比、回执刷新 |
| `corepack pnpm --filter @dontskb/web test` | 194文件、1381测试通过；client-test-full.log；jsdom有既有navigation-not-implemented提示，不冒充浏览器验收 |
| `corepack pnpm --filter @dontskb/web check` | tsc通过，client-check-final.log |
| scoped `corepack pnpm exec biome check` | 触碰的10个脚本/组件/测试通过；client-biome-check.log；此前check --write只格式化本次文件 |
| scoped Maven `spotless:apply` | 本次knowledge/agent/backend-app Java文件通过；spotless-delivery.log；没有格式化并行模型或capture文件 |
| `python3 -m unittest discover -s scripts/tests` | 33测试通过，script-unit-final.log |
| `python3 scripts/check_docs.py`、两仓`git diff --check` | 已重跑通过：117份Markdown零断链；两仓diff检查无输出，exit 0 |

受保护的StatelessResponsesModel、ReasoningTextTranslator、其测试、agent-model.env及静态OpenAPI与起始SHA256一致。客户端capabilities无diff，agent=false、legacyAgentEnabled=false。保留起始两仓所有无关改动、.DS_Store、构建产物和Tavily工作。

## 未完成和未验证

便捷语义处理器（format_text、列表/包装/表格/分栏）、按族完整属性说明、read_block_source、prepare_document_artifact、Mermaid真实parse/render、draw.io受控XML→PNG、HTML新作品和媒体准备仍为后置切片。它们没有注册假工具；新特殊作品及源替换返回不可用，既有同块源不变的内容可保留。draw.io后续始终是新建或整图替换。

未验证真实模型纠错成功率、真实外部MCP、真实图形renderer、跨原生壳恢复、真机软键盘、物理中文输入法和屏幕阅读器。本次Playwright响应式证据只证明桌面浏览器视口行为。测试仅清理自身新建进程/容器，没有删除用户数据或重启Docker Desktop。

## 最终补记

完整隔离入口以`--skip-jdbc`通过，未跳过HTTP或浏览器。它检查了大正文确认完成、丢失确认响应后同操作核实、并发修改冲突、过期capture精确重放、派发前预算耗尽零远程写、MCP真实本地协议、设备撤销、取消、排队、引导、JAR重启、SSE续传与超期重同步。模型与MCP对端是明确合成服务，业务与框架不是mock。

旧浏览器脚本随统一Agent更新了任务kind/显式合成研究目标，移除旧计划文本假设；刷新后按持久来源记录断言，全文对比使用精确标签，目标修订按当前“第2版”展示检查。修正测试假设，没有删除审批、冲突、未知结果或恢复断言。最终浏览器截图也覆盖桌面/320与390窄屏浅深、长内容滚动、固定composer、错误恢复、情境侧栏、服务回执与模拟原生insets。核心原生预览的六张截图另见agent-tests/95ff1aef8b0a/screenshots。

完整默认Maven测试保留上述1项并行文件规范失败，不宣称全绿；默认JDBC集成入口同因该失败未执行到failsafe，四项既有Agent集成IT本轮没有绕过该门禁。候选专用PG3测试和完整真实HTTP链独立通过。最后新增的并发PG回归在默认全量626项运行之后执行，不将其混入该次默认计数。
