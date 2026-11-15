# Agent 第四批实施与集成记录

对应[实施计划](../plans/2026-11-15-agent-tools-execution-interaction.md)的结果读取、流式恢复、调度、多模型组合与真实模型验收。本文记录已经执行的检查点；剩余项继续实施，不将切片证据视为全部方案完成。生产 Agent 开关保持关闭，未提交、推送或部署。

后续版本决定：用户随后明确允许升级官方正式2.0.5继续修复和验收，最新结果见[2.0.5升级记录](2026-11-15-agent-tools-official-205.md)。下文保留2.0.4时期的成功、失败和当时阻塞，不作为最终当前结论。

**当前源码边界：**最终验收期间，另一个会话按用户明确要求删除 `agentscope-responses-patched`，改回纯官方依赖，同时调整相关代码、测试和文档。本报告中的 SDK 兼容构建、三次真实 MySQL 成功和 c9766339… 的质量结果均是删除前的冻结构建证据，不代表删除后源码已通过相同链路。本任务没有恢复补丁或覆盖并行变更。删除后的官方 SDK 缺字段行为及当前构建由该变更另验；当前源码的真实模型图文任务不能据旧证据标为通过。

**纯官方依赖实测：**已用官方原包字节核验通过的 JAR `6c6a2022…` 再跑一次原始 MySQL 任务，证据 `mysql-official-verification-root/.local/sandbox-tests/cfe13417dc5a/`。23.095秒后为 `model_execution_failed`，1次模型请求、0次工具执行，没有进入审批或创建文章；未知用量保留16384输出预留。原始 Responses 流已经 completed 且给出完整工具参数，但实际 `input_tokens_details` 只有 `cached_tokens`、没有 `cache_write_tokens`；固定官方 SDK 的本地 HTTP 测试也明确记录了缺字段报错行为。此次为真实模型失败，不改写响应、不补字段、不回退补丁。清理核实通过。当前配置与官方 SDK 的这一兼容问题仍阻挡真实图文链路交付。

## 变更范围与契约

- 服务端仍为一个 Java 应用：`agent` 内新增能力快照、精确引用、工作集、执行策略、模型目录/请求绑定、结果读取和流式存储；`asset` 增加临时对象按范围读取与检查点别名保护，`backend-app` 承接 HTTP 和迁移。曾添加的 SDK 兼容构建已经按上述后续要求删除，不再作为当前架构。
- 增量迁移 V51能力、V52引用/调用指纹、V53策略、V54模型目录、V55旧轮次上界、V56外部写时间预留、V57候选收口、V60工作集、V61原始结果、V62流式消息、V64分块摘要；未重写已应用迁移，也没有补齐保留但未使用的编号。
- 新增公开执行设置 `/api/v1/agent/execution-settings`、模型目录 `/api/v1/agent/model-profiles`（保存/默认/归档）、会话选择 `/api/v1/agent/conversations/{conversation}/model`、固定快照分页 `/api/v1/agent/tasks/{id}/messages`；任务/SSE增加用量、达成状态、请求绑定和消息身份。内部 `read_execution_result` 是受控工具，不另开文件访问 HTTP 接口。
- 客户端变更覆盖共用 Agent composer、会话/步骤/材料、审阅容器、设置与一级博客入口，复用现有 kit 与 kb tokens；OpenAPI镜像和类型由 `backend:generate` 生成。当前镜像与服务端逐字节一致，摘要在 `final-contract-mirror.json`；未修改内容编辑 CLI schema。

## 有界结果与请求上下文

V61 保存原始工具结果，较大结果使用私有 S3；V64 保存分块摘要。较早且允许折叠的只读输出替换为可读取引用，框架原状态不变。读取每页最多16KiB并验证 UTF-8 边界、归属、任务、目标、过期与字节摘要。

独立评审发现并修复三项 Important：文章基准不得折叠；不能每页重新下载完整20MiB对象；旧上传预留未完成时不能冒充已经保存。当前按范围读取并核验相邻分块，旧记录一次核验后在围栏内 CAS 回填摘要。SDK 请求投影→真实 PG/S3→结果读取原字节组合已经运行；提供方为本地合成 Responses 服务。旧任务受理快照没有读取工具时，框架装配与中间件均不授予该能力。

已知纯文本模型窗口使用 SDK 近似估算并计入工具 schema；未知窗口和多模态不宣称精确容量。结构化 context_length_exceeded/413 映射为减少材料或更换模型的恢复提示。

## 流式微批与消息恢复

V62 增加幂等批次和消息分段。生产缓冲按100ms或4KiB提交；每条消息最多64KiB，历史按固定快照高水位分页，保留当前消息身份。控制事件前先提交此前片段；旧运行、旧目标或取消后的迟到片段受持久围栏拒绝。

冻结 JAR `405413ca34b8429b16c366e360c9740acb3aea867bbceaed821bedb6760f6115` 的专属隔离验证在客户端证据目录 `task8-live/runtime/.local/agent-tests/8740aced59af/` 通过：11条消息合计70021字节，分页与快照之后的 SSE 关闭事件集合互斥且无遗漏；跨 owner 拒绝；真实 SSE 主动断流后续读无缺号；引导后旧目标迟到内容拒绝。模型请求在途时杀停本次 Java，再启动并等租约恢复，已提交消息仍可分页读取。浏览器检查分页无重复及桌面/390px浅深色。模型为合成提供方，不代表真实模型验收。

另发现并修复前端半开 SSE：Java 已退出，但代理仍未结束 reader.read。authenticated fetch 的响应头和读取增加30秒空闲期限，心跳会刷新期限，切换账号或会话时显式取消。真实本次 JVM 停启与暂停真实快照请求的浏览器证据在 `wave5-runtime/.local/agent-tests/6fe7b0d482b4/`；只注入传输故障，没有替换业务响应。该轮断线截图实际为桌面浅色，原文件名误含 mobile-dark，已保留原件并另存准确名称与 provenance，不能据此声称该故障场景完成手机深色验收。

## 调度、取消与性能

提交后的入队、审批和继续会唤醒持久队列；回滚不唤醒。独立租约控制通道不共享模型或工具线程。有界模型/工具准入支持等待期间取消。仅经验证的 search_knowledge/tavily_search 开启并发；read_document 的连续前缀阅读证据有真实 SDK+PG 逆序反例，因此保持串行。

完整 HTTP 首轮暴露取消收尾缺陷：中断后的虚拟线程继续写 PostgreSQL，连接被中断关闭。补行为红测试后，先停止控制回调并清除执行中断，再沿原租约收尾。隔离真实 HTTP/PG 验证取消约1.01秒进入 cancelled，排队任务随后完成；独立评审继续发现并补停机后迟到 claim 与控制通道拒绝启动的竞态。后两项已有确定性红绿，仍需纳入新的完整回归。

同一独立源码快照、同一 JAR 的单次同构性能测试如下。固定为两任务、每任务2000片段、每片16字节、5ms节奏；保留原始日志与指标，不预设倍数。

| 指标 | 逐片持久化 | 生产微批 |
| --- | --- | --- |
| SQL 条数 | 20028 | 1891 |
| 流事件 | 4001 | 187 |
| 实际微批 | 0 | 186 |
| 整库窗口 WAL 字节 | 7552368 | 749216 |
| 两任务首提交毫秒 | 11.5 / 11.8 | 128 / 128 |
| 完成固定负载 | 约10秒 | 约10秒 |
| 负载结束后一次取消毫秒 | 15.1 | 28.2 |

证据为 `task8-perf-comparison.json` 和相邻原始运行目录。机器非独占，WAL 包括窗口内后台写入，只有一次测量；不能外推 p95 或稳定倍数。该取消计时发生在负载结束后，在途取消另以上述 Task9 证据核验。

另以冻结 abdc084f… 构建、独立 PG/Redis/S3 和确定性慢流提供方做8轮双任务观测，共16样本。HTTP提交至快照首字 p50 为0.6945秒、最近秩 p95为5.1951秒；在途取消请求至公开 cancelled 状态 p50为0.8609秒、p95为1.2861秒。58次观测中最多2个running、1个queued；PostgreSQL连接最多10个，其中active峰值3。该值是 `pg_stat_activity`，不是 Hikari 借用/等待队列指标。原始样本在服务端 `.local/agent-tests/task9-load-067e8167e6ed/task9-load-report.json`；样本很少且包含冷启动和并行构建竞争，不是稳定性能保证或真实模型延迟。cancelled不证明后台所有线程已排空，日志中取消/进程关闭后的 `onErrorDropped` 保留，未将其冒充零残留证明。

## 多模型与审批组合

模型配置列表、独立默认和每次请求绑定已经实现。明确选 B 后，尚未派发的排队、审批恢复或继续请求用 B；已经派发的 A 使用其不可变绑定。切换本身不重放工具、不改目标 revision、不重置额度。

冻结405413…构建的独立真实 Java/PG/SDK/HITL/浏览器证据：`task1415-isolated-root/.local/agent-tests/89d7bf5ac447/`。A 生成新文章提案后 UI 切 B，原提案 digest 确认、正式写一次，SQL 核对同一任务的 A/B 请求绑定与唯一提案。另由 A incomplete 后切 B并继续同一任务，切换前后目标 revision和额度相同，后续完成。提供方为合成，未据此声明外部 A/B 模型连接均可用。

该运行的 `task1415-context-360.png` 仍为骨架，已经勘误，不能当作情境侧栏完成加载后的交互证据。后续 `task1415-ready/runtime/.local/agent-tests/d51c60870810/` 已验证文章和收集箱侧栏的真实输入框/模型菜单就绪、附加和移除、长正文/composer滚动及360px无横溢；`task1415-document-ready-360.png` 与 `task1415-capture-ready-360.png` 为补拍证据。

公开 `test_agent.py --scenario model-settings` 的旧脚本也已迁到多配置目录并实际重跑，`task14-public/runtime/.local/agent-tests/5c961cc6fb86/` 通过：独立 A/B、旧 ASK 重启恢复、真实成功响应丢失后原 operationId 恢复、空 Key 更新、多设备 CAS、离线重载保完整表单/Key、在线成功重载才替换并清 Key。旧夹具错误使用同一 profile 更新来模拟切模型，现改为独立 B；summary 断言保留并允许同对象中的合法 low effort，没有删掉业务断言。提供方合成，明确跳过 JDBC，复用冻结405413…构建。

## 已发布技能的真实管理流程

补充 `task16-skill-live/runtime/.local/sandbox-tests/30742386e33a/`：冻结 abdc084f… JAR、当前前端、真实 Java/PG/S3/E2B 和受控模型提供方。实际生成并提交固定源码作品，通过公开 API 发布技能，真实浏览器查看固定来源、丢弃服务端已经成功的撤销响应，刷新后沿同一 operationId 核实；最终技能 revoked、原 v1 作品保留，另一账号不可读取。本次一个受控代码沙箱已核实清理，没有强制清理剩余。

初次实测发现查看来源时清掉了所选技能，关闭来源后无法返回原详情。不是 Escape 冒泡；组件行为反例先红后绿，现在临时隐藏详情且保留身份，关闭作品后回到同一详情，两个 Dialog 不同时挂载。新增测试通过，上述真实链重新完整跑过并明确断言 Escape 返回。首轮失败 `5e66e9beca88`、旧界面下重新打开详情继续核实的 `bf211cb5d1e7` 保留，均不代替最终修复证明。模型为合成，源码执行和业务持久化是真实服务。

## 当前整体回归与真实边界

服务端 `e6668c80da48/jdbc-acceptance.log`：agent 515项（8跳过）、backend-app 171项（32跳过）、专用 PG 集成77项全部通过；未跳过 Spotless/Checkstyle。随后同次 HTTP 取消失败，故该次不算整条验收通过。`eb0daed18196` 的下一轮被新增测试文件格式阻断，原失败保留，限定格式后等待重跑。

Web 最后 `final-web-tests2.log`：224文件、1630测试全部通过（177.89秒）；`final-web-check.log` 及技能补修后的 TypeScript 检查通过，`final-web-build2.log` 构建通过，保留大 chunk 警告。当前 Python `final-python.log` 81测试通过。前端构建包含安全重载、MCP和技能返回详情补修；不把前端通过代替服务端与浏览器联合验证。

Task18 新增真实 MySQL 入口，使用原始中文请求，不给模型补 ID 或结构教学、不手动继续；所有独立失败保留。先写真实模式禁止回退、禁止日常数据库继承、精确回执/正文和失败报告的红测试，再实现入口。预跑暴露提供方 completed 用量缺少可选 cache_write_tokens，以及无加密推理的第二请求序列化失败；原始真实流重放均先红后绿。当时使用固定正式版兼容构建与安全出站历史投影，没有恢复旧客户端或另起工具循环。该冻结 JAR 核对20个 SDK 类各只有一个定义，仅 helper 与官方不同，包含 Apache 许可；兼容构建及当时 ADR0015 后被上述用户要求撤除，历史证据不抹除。

服务端 `71c351710ef8/jdbc-acceptance.log`：agent 538项（8跳过）、backend-app 173项（34跳过）、专用 PG77项全部通过，完整质量门禁未跳过。冻结 JAR 为 `wave8-verified-build.jar`，SHA `abdc084f3478280d0e98451b4876a11b255dde804a6bcb87f78fb854b5a3424b`。同次主浏览器发现 MCP 结果未知时，残留确认意图使 UI 再走确认而没有派发只读核实；补真实行为红后修复，仅权威仍 pending 才沿原确认重试。以同一冻结 JAR、当前前端重跑完整 HTTP/SSE/浏览器在 `mcp-wave8-root/.local/agent-tests/ab61c3e4df41/` 通过，明确 skip-jdbc复用上述77项，外部 MCP 为本地合成协议服务。

## 三次真实 MySQL 图文任务

使用上述冻结 JAR、真实模型、真实 E2B 渲染、本次专用 PostgreSQL/Redis/S3 与 Chromium。所选 Hy4 的[公开能力说明](https://openrouter.ai/tencent/hy4)确认支持图片；通过公开模型配置 API 为独立验收账号声明图片能力并原子初始化会话选择，不绕过未声明图片能力的部署默认模型。凭据沿既有私有配置读取，不写入测试夹具或报告。

证据：`mysql-final-three-root/.local/sandbox-tests/d717151601d0/`。原始三次均通过，没有人工补参数、替换任务目标或手动继续。

| 独立任务 | 总耗时秒 | 模型请求 | 工具扣减 / 实际尝试 | 输出 token | 输入 / 缓存 token |
| --- | --- | --- | --- | --- | --- |
| 1 | 212.065 | 6 | 6 / 7 | 15484 | 66400 / 54912 |
| 2 | 337.059 | 9 | 12 / 13 | 29895 | 136901 / 116864 |
| 3 | 119.539 | 6 | 6 / 7 | 7627 | 67755 / 56640 |

共有21个真实提供方请求，其中18个实际包含图片。模型从渲染图片继续修正图稿，再准备提案；真实浏览器审阅并点击创建，正式回执对应唯一新文章，保存正文与不可变提案精确一致，刷新后仍 completed。浅深色、桌面/390px、实际原生文章的图表均有截图；报告最终成功只在业务完成与代码沙箱清理核实之后设置。此次没有创建代码沙箱操作，渲染器成功返回本身受其释放检查约束，不把零条代码沙箱记录冒充逐个渲染实例的独立 GET 审计。

截图已检查；第一轮工具截图仍处于详情加载态，不能用它证明参数/返回已读。新增 Chromium 回归确认“已展开”不等于“已加载”，后续工具证据必须等待真实“输入/返回”及非空结果；追加真实任务在 `mysql-details-verification-root/.local/sandbox-tests/fa67eaefb054/` 通过，工具截图实际显示输入、返回与所附图像元数据。另有导航 SVG 误充文章图表的反例先红后绿，现只接受实际正文内可见且加载成功的 Mermaid 图片。

另一次原始任务在 `mysql-viewer-verification-root/.local/sandbox-tests/2f26c6b8b16f/` 通过；真实保存文章后打开图表查看器，浅/深色画布均等于当前工作区 surface，截图为 `mysql-1-viewer-light.png` 和 `mysql-1-viewer-dark.png`，没有固定黑底。查看工具一度呈现为缺少节点，后经原始 PNG 的浏览器像素核对及相同源码即时/两帧/延迟截图比对，节点完整且同主题摘要一致；没有据此加入任意延时或修改渲染行为。

沙箱长期联合验证已在独立冻结诊断 JAR `de0a18d0…` 完成：服务端 `.local/sandbox-tests/ttl-3b4ef52bdaf3/ttl-report.json` 记录649.7秒、125个合成提供方进度事件、真实同一 E2B 实例延期、原文件读取、任务 completed 与清理后404；Java/PG/Redis/S3/E2B真实，模型为合成。其22个 Task10 生产文件在启动时与当时主树 SHA 一致，不包含之后续期失败恢复的补修。

归档复用已经过真实 PG/S3验证：独立 before/after事实保留，相同稳定指纹的 before不再生成 tar 或 PUT，物理对象被活跃别名引用时不会清理；write/after仍各有真实上传。验证旧对象完整性仍有 GET，不宣称传输字节简单减半。

## 续期失败恢复与最后回归补修

仅原实例实际续期控制核验返回 `sandbox_verification_unavailable` 时，才尝试受控恢复。所有沙箱 I/O 与续期共用可中断门控；设备、租约、目标和命令状态在归档前后核验。前扫描、实际解包归档、后扫描的文件内容指纹必须全等；原实例关闭核实后才创建并恢复新实例，已执行或未知的命令不重派。同一任务连续恢复使用各自原实例身份，不混用回执。文件检查点不承诺冻结或恢复进程状态。

行为红绿包括原门面绕过恢复、两次恢复操作身份冲突、混合 tar 被误接受、关闭与续期 CAS 竞争；独立复审后各有针对验证。真实 E2B 与专用 PG/S3 的最终受控恢复在服务端 `.local/sandbox-tests/recovery-afc6c0b6975f/` 通过，只有续期核验故障为注入，其余创建、文件、归档、旧实例关闭、新实例恢复和最终关闭为真实服务；两个实例关闭均核验404。不把注入故障称为 E2B 实际宕机。

首次最终聚合 `634012b27955` 的549项 agent 测试有两项旧断言失败，验收在此停止，未继续冒充通过：业务 `sandbox_deadline` 被错误当作续期故障恢复，以及门控等待预中断未锁存取消。修复将首异常和来源原子发布，只有上述明确控制错误允许恢复；其他异常保留原对象。随后复审补直接 session 中断和无效实例 ID 两个行为红测。`task10-fatal-regression-final.log` 的45项 agent及2项规范测试通过，旧断言没有放宽；后续完整验收及官方依赖清理后的失败见下表。

## 最后实际结果与剩余阻塞

下面是本次最后执行结果；不以早期绿测覆盖当前失败。

| 实际命令 / 入口 | 结果与证据 |
| --- | --- |
| C `corepack pnpm --filter @dontskb/web test` | 224文件、1630项全绿；`final-web-tests2.log` |
| C `corepack pnpm --filter @dontskb/web check` / `build` | 均 exit0；`final-web-check2.log` / `final-web-build2.log`，保留构建 chunk 警告 |
| C `corepack pnpm exec biome check`，限定所有117个触碰脚本/源码/测试 | 通过；新增技能补修及历史断流脚本3文件另检查通过。初12条格式/导入错误仅在10个本人触碰文件整理，再跑6文件52测试通过 |
| S `python3 -m unittest discover -s scripts/tests` | 81项通过，`final-python2.log` |
| C `corepack pnpm check:docs`；S `python3 scripts/check_docs.py` | 当前300 / 170份文档，均0断链 |
| 两仓 `git diff --check` | 均 exit0；生产两个Agent开关无diff，生成镜像与服务端OpenAPI逐字节一致 |
| S `python3 maven-lock.py python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb --scenario experience --reasoning-fixture encrypted`（wrapper为客户端证据根内脚本） | 删除补丁前 `6353b94f6ae3/ba2e906f66c9` 完整质量与77项PG、all HTTP/SSE/browser通过；history因25秒断言短于30秒watchdog失败，整个聚合不能称通过 |
| 相同c9766339… JAR的隔离 `frozen-continuation.py` | history `19dbfb6f4861`、model-settings `02093b6e93d1` 均通过，明确不重新执行JDBC、不代表当前源码。原断言保留，只为半开观察设45秒上界；实测30226ms出现提示并完成真实JVM恢复 |
| 相同公开experience命令，纯官方依赖 | `47af3dfce814/4e30b15b235a/jdbc-acceptance.log`：agent551项中1失败、8跳过；失败为 `ExecutionPolicyTransportTest.overflowDoesNotSettleReservedModelBudget`，未继续backend/PG/browser，未跳质量门禁 |
| 纯官方JAR的原始MySQL请求，真实模型1次 | `cfe13417dc5a` 失败，具体见报告顶部；不是合成模型通过 |

官方 SDK 把上游 long 用量直接转为 int，确定性用例的4294967296输出token变成0，导致“应拒绝且不能结算预留”的断言失败。这是当前保留的 Important，不删除或改弱测试、不恢复补丁，也不在传输层改写响应。要完成当前源码的最终联合验收，需要先解决官方 SDK 的缺字段及整数边界问题；是否采用更新的官方版本须另行核对既定版本约束。本轮不擅自升级。

任务10的续期/复用/受控恢复、任务16的来源返回及其他界面实现已经接入；最终当前官方依赖构建的全链路验收仍未通过。未提交、推送、合并或部署，生产入口保持关闭。

真实外部 MCP、物理中文输入法、真机软键盘、原生壳、屏幕阅读器不在浏览器自动化证据范围。两种不同外部模型提供方的实际切换尚未验证；A/B请求边界由真实应用与受控提供方验证。
