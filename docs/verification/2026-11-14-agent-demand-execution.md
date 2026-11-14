# 2026-11-14 Agent 按需执行环境

本轮按[已确认计划](../superpowers/plans/2026-11-14-agent-demand-execution.md)实施前后端修改。用户提交目标和材料，Agent根据需要使用执行工具；普通回答不创建实例，首次实际工作区I/O才创建，同一任务后续步骤复用。没有逐任务“代码沙箱”模式，也没有旧请求/旧草稿转换。正式文章与MCP写入仍走原审批，源码、依赖、结果仍须正式产品回执。

## 代码与契约

- `DemandSandbox` / `ManagedSandbox`：正式2.0.4 Sandbox及文件协议的逻辑会话，构造、start、getState、未使用时close零实例；初始化单次，失败锁存，不自动重派。状态读取不等待远端初始化锁，关闭后不能再创建。
- `SandboxExecution` / `E2bSessionBridge` / `WorkspaceFiles`：实际使用时才接入共享E2B运行层、冻结输入投影、S3检查点恢复与回收；固定材料元数据先交给模型，不为读取这些元数据创建实例。
- `AgentScopeEngine` / `HarnessFactory` / `TaskExecutionMiddleware` / `AgentToolCatalog`：通用任务可按需选择工具；SDK默认消息总线会读Filesystem，改用每Harness独立的内存Filesystem承载内部消息/async登记。未启用框架后台异步工具或子Agent；权威任务、命令、恢复仍在PG/S3。致命执行故障在框架状态和事件前检查。
- `CodeSkills` / `SandboxSkills`：模型读取的技能目录先冻结；首次实际投影仍重验同一修订，期间更新/撤销不能偷偷切到新版本。
- `SandboxAdmissions` / `SandboxRuns` / `MybatisTaskStore`：任务受理只验证材料归属/大小/固定已发布版本，不以执行配置阻挡普通任务；每任务记录材料，真实使用时在任务围栏内激活预算。
- Web composer / API / hook / task消息：去掉开关、常驻执行配置查询和警告，代码选择并入添加材料菜单。作品的查看源码、继续修改、再次使用、固定版本、未知操作重试与停止保留；运行状态在任务动作与可展开执行记录内呈现。

公开HTTP破坏性变更：`POST /api/v1/agent/conversations/{id}/tasks` 的可选 `executionInputs: {inputAssetIds?, reuse?}` 替换旧sandbox字段；输入不含enabled。任务安全sandbox快照也不再含enabled。旧字段由严格JSON返回400，不做别名、迁移或两套执行路径。Web使用v2草稿键，v1原记录保留但不读取/转换；未知新操作固定operationId和材料版本。

迁移仅新增 `V48__agent_execution_on_demand.sql`：移除旧开关约束、增加activated列，预算函数按首次实际使用激活且保留严格指标校验。普通预算12/32/300秒，实际工作区执行后总上限30/80/600秒；原用量累计，不因选择材料提前扩额。旧迁移没有改写。

按仓库命令实际运行 `corepack pnpm --filter @dontskb/api-client backend:generate --source /Users/donts/Desktop/DontsKb-server/backend-app/src/main/resources/static/openapi.yaml`，纳入镜像和生成类型，没有手改生成物。CLI等其他客户端未发现旧沙箱开关调用，无手写重复schema需要迁移。部署能力配置与Web生产两个false开关保持。

## 红绿与失败记录

完整本轮证据目录 `.local/agent-demand-execution-20261114/`，含两仓库初始状态、完整文件摘要、相关文本备份和本轮精确范围；不能将Git中既有未提交差异全部视为本轮实现。

| 证据 | 失败与修正 |
| --- | --- |
| backend-red.log / http-red.log | 配置在受理时阻挡、agent工具仍要开关；旧sandbox请求202而应400。新材料协议与按需ACL后通过。 |
| lazy-red-confirmed.log | 构造即调用工厂1次而应0次，两项断言红；懒会话后通过，另覆盖失败锁存、取消和单次回收。 |
| client-red.log | 开关仍存在、v1草稿被复用，两项断言红；新composer与v2键后通过。 |
| skill-freeze-red.log | 延迟启动前更新技能会悄悄使用新版；冻结修订并在绑定时重验后通过。 |
| 初次真实Harness测试 | 默认WorkspaceMessageBus在模型前读远端exists；核对正式2.0.4源码后隔离内部协调Filesystem，普通回答零远程会话断言通过。 |
| template-red.log | 未配置时冻结空模板字符串；新任务归一为null，实际使用时绑定有效环境，不读取/兼容历史JSON。 |
| input-context-red-confirmed.log | 对本轮上下文块做受控回退，真实Harness模型缺少所选固定版本UUID；恢复实现后通过。初稿mock ApprovalResumption丢弃用户消息，已改真实用例，未将夹具错误冒领为产品缺陷。 |
| heartbeat-red.log | 慢初始化期间状态检查200ms超时；使用volatile状态和不加初始化锁的只读检查后通过，初始化仍单次同步派发。 |

完整真实流程首次 `1aa004f11a37` / 诊断复现 `dac558c4dbbb` 在首次write_file后被Reactor Overflow阻断：初始化锁挡住心跳，定时器背压溢出。临时仅记录异常类型与栈帧定位，没有打印异常message或凭据；诊断代码已移除，最终JAR不含它。两次原实例均由产品回收，forced=0。

无Key首次 `814e0e035d4b` 是旧测试夹具在TaskStore已创建记录后再次admit，改为activate模拟真实使用；没有给生产插入增加忽略冲突兼容。真实重跑 `92ad792fd9ce` 已完成保存/复用/技能撤销，但脚本直接索引可选sandbox字段产生KeyError，改用可选字段读取后完整重跑。以上失败证据全部保留。

完整verify首轮发现一处ctx.put嵌Builder的项目规范违规，改为具名SandboxContext；其他编译/夹具接缝失败单列日志，未宣称所有初稿一次通过。

## 实际验证

| 实际命令 | 本轮结果 |
| --- | --- |
| `./mvnw verify`（运行修复后完整重跑） | BUILD SUCCESS，828项、0失败/错误，33项环境门控跳过。verify-after-runtime-fixes.log；跳过不算真实外部验收。 |
| Maven spotless:apply，`-DspotlessFiles`严格限定本轮Java文件 | 48个文件，exit0；java-touched.json / spotless-command.json / spotless-final.log。不格式化其他模块既有修改。 |
| `corepack pnpm --filter @dontskb/web test` / `check` / `build` | 1420项通过、类型检查通过、构建成功；client-suite-final.log / client-check-second.log / client-build.log。 |
| `corepack pnpm --filter @dontskb/api-client test` / `check` | 17项通过、类型检查通过。 |
| 变更客户端文件 `corepack pnpm exec biome check --write` | 14个文件通过，只格式化其中2个；biome.log。 |
| 最终变更文件 `biome check`、`./mvnw -q validate`、两仓库 `git diff --check` | 均exit0；Biome14个文件无需修改。 |
| 服务端 `python3 scripts/check_docs.py` / 客户端 `corepack pnpm check:docs` | 135/284篇Markdown，均0本地断链。 |
| `python3 -m unittest discover -s scripts/tests` | 最终重跑49项通过；python-final.log。 |
| `python3 scripts/test_agent_sandbox.py --client-root /Users/donts/Desktop/DontsKb --database-only --test-class SandboxPersistenceTest` | 真实专用PG/S3通过：3bb2d4faaf4b。验证原预算耗尽后仅增加至总上限，跨owner不能激活。 |
| 同入口 `--database-only --test-class SandboxSafetyPersistenceTest` | 真实专用PG/S3四项通过：a62a3291a71c。 |
| `python3 scripts/test_agent_sandbox.py --client-root /Users/donts/Desktop/DontsKb` | 无Key完整HTTP/浏览器通过：da22441a77fe，含CodeArtifactPersistenceTest真实PG/S3两项。只验未执行/拒绝边界，不算沙箱运行验收。 |
| 同入口 `--real-e2b --env-file /Users/donts/Desktop/DontsKb-server/agent-model.env` | 7ee2dface8f6完整HTTP/SSE/浏览器16项通过，真实E2B/PG/S3，模型传输为确定性提供方；10个ownedOperations回收verified=true、forced=0。 |
| `python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb --scenario artifacts`（包装器只注入E2B配置） | 95b6eb940b59通过：本次完整 `-Pagent-integration verify` 另执行37项真实JDBC/Redis/S3集成，0失败/跳过；HTTP7项、浏览器5项检查通过。artifact-http-browser.log。 |
| `python3 scripts/test_agent_sandbox.py --client-root /Users/donts/Desktop/DontsKb --real-e2b --real-model --skip-browser --env-file /Users/donts/Desktop/DontsKb-server/agent-model.env` | 34d177c3b5ea通过：真实模型/Responses、E2B、PG、S3，modelVerified=true、syntheticModel=false；3项检查，2个ownedOperations均回收，forced=0。浏览器沿前一完整流程验证，本轮明确跳过。 |

真实代码链路覆盖：普通回答零实例与旧字段拒绝；无开关的Python/Matplotlib；源码/环境/结果S3与正式回执；跨JVM/会话固定v1复用、同源码不同结果、旧版本不变；冲突不覆盖；真实2.0.4技能装载及撤销；JVM硬终止后恢复保留删除/重命名；停止/原设备退出；派发未知不新建实例；authenticated MVC SSE按sequence恢复。浏览器覆盖没有模式开关、材料菜单选择固定代码版本、超长草稿、源码滚动、图片、焦点恢复、离线/刷新、窄屏浅深色和固定composer。

当前受测JAR SHA256：`11110af3e00a5f26de074bdcc1b6cc555c3934351a73d69f150407d93acc6037`；复用私有统一E2B模板 `vdfu2aluz35wi5i1bom4`，本轮没有构建、切换或删除模板，也没有覆盖私有env或Key。

图形流程真实运行Mermaid与两页draw.io，核对源码/PNG摘要、三类作品同提案审批与BOUND、正式回执/幂等/owner隔离、整图替换保留块身份与标题。浏览器验证源码断网阻止审批及重试、HTML显式隔离运行/暂停、授权图片/全部页、刷新恢复、窄屏浅深与composer固定、并发文章保存后的冲突不覆盖。HTML服务端仍只核实源码结构，不用执行结果冒充完成检查。

真实模型只代表上述具体问答/绘图/固定版本复用与SSE流程实测通过，不是所有任务质量评估；复杂取消/恢复/冲突仍由前一确定性模型+真实服务流程提供证据。所有最终验收使用同一上述JAR，已知真实凭据扫描没有明文命中，OpenAPI镜像与源一致，V1–V47和vendor字节保持；精确范围与审计见final-scope.json、boundary-audit.json、credential-audit.json。最终本地链接、格式和两仓库diff检查另存收尾日志。

## 浏览器证据与边界

[已保存代码作品、输入框无开关](2026-11-14-agent-demand-execution/code-desktop-light.png)、[窄屏深色](2026-11-14-agent-demand-execution/code-narrow-dark.png)、[长源码](2026-11-14-agent-demand-execution/code-long-source.png)、[超长再次使用后保留原稿](2026-11-14-agent-demand-execution/code-composer-oversize-recovered.png)、[未配置仅阻塞需要执行的任务](2026-11-14-agent-demand-execution/code-unavailable.png)、[图形审批桌面](2026-11-14-agent-demand-execution/artifact-desktop-light.png)、[图形窄屏深色](2026-11-14-agent-demand-execution/artifact-mobile-dark.png)。页面contract-only表示确定性模型，不冒充真实推理。

一次独立只读评审review_demand_execution检查本轮初始快照差异，无Critical/Important/Minor；真实服务与焦点行为交给本轮实际验收。后续实测暴露的心跳问题已补红绿并完整回归，没有重复派评审。

真实外部MCP、物理中文输入法、真机软键盘、原生壳和屏幕阅读器未验证。构建仍有既有大chunk、Mockito动态挂载、JDK弃用接口及macOS原生DNS缺失告警，不宣称已修复。当前只完成工作区实现与隔离验证，日常服务未重启，未提交、推送、合并或部署。
