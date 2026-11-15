# Agent 当前逻辑收敛与 MySQL 主流程验收

当前范围已按用户要求收敛为：生成 MySQL 图文 → 用户在产品里确认 → 正式保存 → 模型正确告知已保存。**本轮指定主流程已通过**：官方 AgentScope Java 2.0.5、真实模型、真实 E2B、浏览器产品确认、正式文章与回执、重新加载及最终已保存答复全部有证据。最终一次用时133.071秒；不据此宣称全部设计或所有模型稳定性完成。

## 当前实现

- 模型唯一执行工具为 `apply_document_candidate(candidateRef)`。候选准备仍不写文章；执行前由官方 Harness 原生 ASK 暂停，产品建立不可变提案，用户确认后复用正式业务事务保存。恢复原调用，只返回同一 callId 的 `status` 与完整 `receipt`；不由框架重复写入。
- 旧名 `request_document_approval` 不再注册。它表达请求审批却承接已执行结果，是本次真实模型误判的主要契约问题。新增审批 SYSTEM 事实机制已撤销，动态回执保留在 TOOL 中；原有一次候选收口反馈保留。
- 原生正文传成字符串、数组或非 doc 对象，以及 Markdown 正文非字符串时，创建与适用的修订返回精确 `/body`、expected、actual 和最小合法例子。不自动解析 JSON 字符串、不放宽正文校验；合法输入与无正文的编辑修订保留原行为。
- 当前任务及目标已有正式 BOUND 作品且没有其他待处理作品时，历史上显式放弃的中间稿不再单独阻塞。仅放弃、结果未知、准备中、需修正和未绑定的 READY 仍阻塞；不自动弃用或批准。技术收口不能代替自然语言目标中每个独立诉求的质量判断。

此前已完成当前协议/多模型目录、消息 ID 流式持久化、宽松执行策略及旧路径清理，分阶段证据见[实施计划](../plans/2026-11-15-agent-tools-execution-interaction.md)和[官方升级记录](2026-11-15-agent-tools-official-205.md)。历史数据与已应用迁移保留。

## 修改位置与契约

服务端关键位置：

- `agent/infrastructure/engine/contentedit/CandidateToolsV2.java`、`DocumentTool.java`：执行型工具与正文诊断。
- `agent/infrastructure/engine/checkpoint/ApprovalResumption.java`：官方确认/外部执行恢复、原调用正式结果。
- `agent/infrastructure/persistence/execution/ExecutionItemRow.java`、`persistence/task/AgentMapper.java`、`MybatisTaskStore.java`：新工具名与实际审批回执投影。
- `agent/application/content/artifact/DocumentArtifacts.java`、`infrastructure/engine/SettlementFeedback.java`：中间稿与未完成状态收口。
- `agent/src/main/resources/agent-prompts/personal-agent-v2.md`、`sandbox.md`：与执行工具职责一致的说明。

以上 Java 路径均位于服务端 `agent/src/main/java/com/donts/backend/` 下。客户端 [task-progress.tsx](../../../apps/web/src/features/personal-agent/messages/task-progress.tsx) 使用新标识与“保存文章”动作标签；对应三个消息测试文件同步。两仓库 `docs/agent-runtime.md` 已同步。

本轮工具契约调整不新增 HTTP 路由、公开 schema 或数据库迁移；产品提案 ID、digest、baseRevision、owner/设备检查、确认事务和回执不变。旧工具无兼容别名；旧在途任务跨工具契约恢复不属于本次主流程验收。

## 红到绿与当前验证

证据根：客户端 `.local/agent-tools-execution-20261115/`。不将编译、测试夹具或历史构建当真实模型验收。

| 项目 | 实际证据 |
| --- | --- |
| 执行工具与原生 ASK/恢复 | 新目录反例先红；`apply-tool-quality.log` 8类73项全规范通过，含官方 HTTP 同 callId 回执与原生暂停恢复 |
| 正文诊断 | `native-body-red.log` → `native-body-green5.log`，7类53项通过；当前73项也包含候选工具测试 |
| 中间稿收口 | 单元反例及 `abandoned-pg-isolated/.local/agent-tests/1a772f12aaaa/{red,green}.log`；真实 Spring/PG 正式确认后 BOUND，旧逻辑 incomplete，修复后通过。作品行由测试构造，不冒充渲染/上传 |
| 前端动作标签 | `apply-label-red.log` 1项目标失败 → `apply-label-green.log` 3类65项通过；4文件 Biome 无修改通过 |
| 当前服务端 fixture | `apply-tool-fixture.log` 10项通过；后端 `test-compile` 通过，这不等于运行后端测试 |
| 验收器 | 合法“已经生成并保存”“不需要再单独确认一次”曾被误拒，补反例修复后7项通过；旧三条真正待确认答复仍拒绝。原失败报告不改写 |

当前服务端测试实际命令，工作目录为 `/Users/donts/Desktop/DontsKb-server`：

```sh
python3 /Users/donts/Desktop/DontsKb/.local/agent-tools-execution-20261115/maven-lock.py ./mvnw -pl agent -am -Dtest=CandidateV2ToolsTest,ApprovalResumptionAuditTest,SelectedModelTransportTest,CandidateEngineTest,AgentToolPolicyTest,PromptContextTest,PromptResourceContractTest,UnifiedHarnessTest -Dsurefire.failIfNoSpecifiedTests=false test
python3 -m unittest scripts.tests.test_agent_candidate_fixture
python3 /Users/donts/Desktop/DontsKb/.local/agent-tools-execution-20261115/maven-lock.py ./mvnw -pl backend-app -am -DskipTests test-compile
```

客户端实际命令，工作目录为 `/Users/donts/Desktop/DontsKb`：

```sh
corepack pnpm --filter @dontskb/web exec vitest run tests/unit/features/personal-agent/messages/task-message.test.tsx tests/unit/features/personal-agent/messages/task-progress.test.tsx tests/unit/features/personal-agent/messages/execution-item.test.tsx
corepack pnpm exec biome check apps/web/src/features/personal-agent/messages/task-progress.tsx apps/web/tests/unit/features/personal-agent/messages/task-message.test.tsx apps/web/tests/unit/features/personal-agent/messages/task-progress.test.tsx apps/web/tests/unit/features/personal-agent/messages/execution-item.test.tsx
```

## 冻结制品与主流程

当前制品 `apply-mainflow-verified-build.jar` SHA-256：`7d3aab538356cce0ec788555841052a03719dc14e09b43dc0bc4ff9868cdc3be`。`apply-final-sdk-packaging.json` 验证官方2.0.5模型扩展逐字节一致，20个官方类各仅一份，没有 SDK 补丁或覆盖。

定向结果已通过后，仅打包而不重复跑测试：

```sh
./mvnw -q -pl backend-app -am -DskipTests -Dblog.assets.directory=/Users/donts/Desktop/DontsKb/.local/agent-tools-execution-20261115/apply-browser-assets package
```

并行博客迁移新增浏览器资源打包前提，首次包因缺 manifest 失败；按该包现有入口在本次独立目录构建必要资源后打包成功，未修改博客实现。日志 `apply-browser-assets-build.log`、`apply-final-package2.log`；大 chunk 提示保留。

最后真实主流程命令：

```sh
python3 .local/agent-tools-execution-20261115/task18-real-frozen-run.py /Users/donts/Desktop/DontsKb/.local/agent-tools-execution-20261115/apply-mainflow-verified-build.jar 1 /Users/donts/Desktop/DontsKb/.local/agent-tools-execution-20261115/mysql-apply-frozen-mainflow-root
```

此辅助入口私密加载既有 Agent 配置，创建专用账号、PG/Redis/S3，使用真实模型与 E2B；原始用户目标不补人工 ID、不改提示目标、不手动继续。浏览器通过正常确认接口保存，再核对不可变提案、正式回执、原生文章、重新加载、工具输入/返回及浅深色图形预览。最终证据：`mysql-apply-frozen-mainflow-root/.local/sandbox-tests/b3adf2e3daa4/mysql-report.json`，`businessRunsVerified`、`allRunsVerified`、`remoteCleanupVerified` 均为true，进程退出0。审批前 waiting_confirmation，5次模型请求、6次工具扣减；确认后 completed，6次模型请求、6次工具扣减/7次尝试。用户目标原文未改，无人工引用修正或手动继续。正式文章 ID `18779515-0c56-42e0-8606-7179ef00247a`，只创建一篇，正文与获准不可变提案相同。

最终模型明确答复“文章已通过确认并保存完成”。实际模型 HTTP 共6次，其中5次含非空图像输入，汇总为该root下 `provider-image-summary.json`；这证明图片进入模型请求，不等于对图片理解或技术内容的全面保证。完整私密请求保留0600且不公开正文或凭据。6次输出用量均标未知，保留98304 token额度，不把数据库中的0 used解释成实际0消耗。

根目录 `screenshots/` 中保留桌面/390px窄屏浅深色审批、工具详情、最终对话、文章和图表预览。主线程实际查看 `mysql-1-completed-reload.png`、`mysql-1-tools.png` 与 `mysql-1-viewer-light.png`：最终回执卡已创建，工具详情有真实输入/返回，浅色预览为浅底。浏览器脚本还核对了实际主题与图像加载。

首次同制品运行 `388e7746ff3b` 已生成待确认提案，但浏览器登录定位用户名超时，未发生确认，不能计通过；独立无凭据登录检查随后正常且无页面错误，未将HMR猜测当已证根因。后一次尝试因实时脚本已被并行改为TEST_MODEL测试输入，在模型调用前失败（`db2ee332efaf`）。最终入口改用与JAR匹配的冻结测试源码后完成上述真实流程，不修改生产配置或增加兼容层；失败记录均保留。

## 有效历史证据与失败边界

- `c227abd30dc1aa4844acefe7fb55f241f66d34296e29e5ad42405f1eb125b879`：完整 `experience` 为 `d5d1afa2b3b8`，all `840f37964f16`、history `434dfd0fa740`、model-settings `44717d389940` 同 JAR 通过。Agent579项（8跳过）、backend-app175项（35跳过）、专用PG77项（0跳过）。提供方合成；这不是当前执行工具版本的全量重跑。
- Web 在最终工具名文案调整前226文件1633项通过（118.36秒）、类型检查及构建通过；本次只补上述65项相关验证，不重复全量。Python此前101项通过，本次脚本机械调整以对应10项及验收器7项结果为准。
- c227真实批 `d7a45a98d32d`：第一轮125.911秒为检查器误报；第二轮618.6秒实际 blocked/document_candidate_pending，模型多次错误正文、新建及放弃；第三轮208.373秒通过。`e2a462bcb39a`：第一轮196.788秒通过，第二轮265.23秒真实已保存但最终仍说待确认；第三轮204.965秒状态措辞被误拒，且把恢复误述成提交即批准。两批远端清理均核实，不能当三轮全成功。
- 早期 `2445d07c2e42` 虽原 runner 只凭状态/回执给通过，三轮最终文本仍说未保存；原记录保留，不能作为整段对话通过证据。后来的 `f10025ddfb21` 首轮失败和主动中止记录也保留。
- 曾尝试审批 SYSTEM 事实分支，独立审查发现动态 MCP 回执可能提升到 SYSTEM。该分支及后续固定事实实现均已整体撤销；当前修复依靠执行工具与原生暂停恢复的统一契约。

## 已完成的性能与沙箱验证

不因本轮工具命名和诊断再次重复这些验收；构建边界分别记录。

- 正常长 TTL：服务端 `.local/sandbox-tests/ttl-2f30a0960f6d/ttl-report.json`，c227构建运行650.8秒，真实E2B始终1实例，超过610秒仍运行、期限延长、原文件读回，终态后远端404；清理 verified=true/forced=0。模型事件为合成，本轮未重跑续期失败恢复。
- 性能 `performance-settlement-legacy2/run.json` / `performance-settlement-batched/run.json`：各两个任务，每任务2000个16字节片段、间隔5ms，逐字核对当前消息表。逐片/批量 SQL 24035/1707、事件4001/187、WAL字节7505264/670544；首提交约7.6/131ms、总耗时约10秒、取消17.683/25.715ms，超过50ms锁等待均0，186批。单次测量不能推p95，WAL含窗口内后台写入。独立基准JAR `ebea54…dac2` 与当时c227生产源码一致，不等同当前最终JAR。

## 后置与交付边界

真实外部 MCP/Tavily、两个真实提供方切换、真机/物理中文输入法/软键盘、原生壳和屏幕阅读器未由本轮证明。审批后再截断的冷恢复等额外边界按用户要求后置；本次只交付并验收指定主流程，不宣称全部设计或任意模型稳定性已完成。实际模型过程说明仍出现英文，最终答复仍复述内部字段/修订信息，表达质量登记后置，不再为此扩大本轮实现。官方用量整数边界尚不能可靠结算，继续保留预留并标未知，不伪造实际 token 消耗。

未提交、推送、合并、部署或覆盖 `.env`；并行博客及其他未提交工作保留。


## 最后文档与工作树核对

客户端 `corepack pnpm check:docs` 检查308份、服务端 `python3 scripts/check_docs.py` 检查174份，均零断链；两仓库 `git diff --check` 与当前OpenAPI镜像 `cmp` 均通过。本轮没有公开HTTP修改，未手改生成类型。

冻结后的工作树仍有模型配置、工具服务连接、沙箱和博客等并行改动，清单见 `apply-source-stability.json`。当前执行工具和审批恢复核心与冻结构建一致；作品/任务存储另有并行配置接口修改，原收口与工具名投影保留。上述结果针对明确SHA的冻结制品，不代表并行修改已全部验收，未覆盖或回退这些工作。
