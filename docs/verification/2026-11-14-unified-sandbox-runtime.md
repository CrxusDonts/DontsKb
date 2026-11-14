# 2026-11-14 通用沙箱执行模板合并

按用户确认：渲染是通用沙箱执行预置程序，不再维护独立渲染运行栈。代码、构建配置和验证在当前工作区完成，不提交推送部署、不改HTTP或V1–V47、不触碰客户端及已有业务数据。对应[设计](../superpowers/specs/2026-11-14-unified-sandbox-runtime-design.md)与[计划](../superpowers/plans/2026-11-14-unified-sandbox-runtime.md)。

## 当前结构

E2bRuntime是唯一SDK工厂，E2bExecutionSession统一启动、预置程序/文件执行与资源收尾，E2bFiles统一实例令牌和有界原生字节传输。E2bSessionBridge仍负责任务授权、fencing、加密连接与产品回执；E2bArtifactRenderer仅编码输入、选择固定程序和验证PNG/页数/诊断。公共运行层没有mermaid/drawio分支或render/code profile。

删除 E2bRenderSandboxProvider/Session/Control/Policy/Properties、RenderSandbox/Provider，以及独立build_e2b_renderer.py。既有业务断言保留，仅迁移注入对象/类型；原生图表审批、正式资产与代码版本不合并为框架事务。单一build_e2b_sandbox.py提供Python科学计算与只读图表程序、Node/Playwright/Chromium和字体。旧vendor字节原样保留。

本次私有模板构建证据 `.local/e2b-sandbox-builds/2ccd7b4fd14c/report.json`，环境 `vdfu2aluz35wi5i1bom4`。真实7项同环境测试通过后才备份旧本地选择并原子切换 `.local/e2b-sandbox.json`，原元数据保存在本轮证据 `previous-sandbox-selection.json`，没有覆盖.env/Key或删除旧模板；日常服务没有重启。历史代码版本的冻结环境绑定继续有效，新受理使用统一环境。

## 红绿证据

日志目录 `.local/e2b-runtime-unification-20261114/`，原始工作区摘要、相关源备份与运行结果分开保存。

- `architecture-red.log`：三项守卫先失败，图表/代码桥接/工作区分别独立依赖SDK或HTTP；公共运行层接入后同套结构测试通过。
- `shared-template-red-confirmed.log`：共享模板尚未支持执行的断言失败；字节传输实现后，中文/危险字符作为文件数据传入，超过512KiB的结果从文件完整取回。初始UOE error日志单列，没有冒领为通过。
- `config-contract-red.log` / `build-plan-red.log`：旧渲染选择仍被加载、统一变量不被渲染接受、构建缺固定程序；合并配置/上下文后Python48项通过。
- `shared-runtime-third.log`：连接解密失败漏关闭原运行的生命周期断言失败；将请求构建放回受控try，保留原运行收尾。
- `cleanup-red.log`：中断时未知创建目录查询未清除flag、DELETE500后不再核实GET404，两项失败；统一收尾恢复原行为后通过。
- `secret-builder-red.log`：record已脱敏但Builder打印连接状态；显式Builder脱敏后 `secret-architecture-green.log`通过。
- `observer-red.log`：实际图形验收发现观察器仍筛选旧 `fixed-render-v1` 标签；确定性断言先复现只能看到 legacy、看不到共享实例。改为共享标签并限定本次模板ID后，Python49项通过，取消断言仍要求真实实例先存在、产品取消后原实例消失，不由测试直接kill。
- 最初两次集成编译/Checkstyle接缝已修复，不作为功能红证据；只清理本轮删除/改名类型的可再生class，未执行mvn clean或清理其他产物。

## 实际验证

同一新环境的 `ArtifactRuntimeTest`4项、`E2bRemoteLifecycleTest`2项、`SandboxE2bRuntimeTest`1项已真实执行，0失败/错误/跳过。覆盖Mermaid、中文PNG、draw.io全部页、语法/未知图形诊断、Python绘图、原生大文件、只读目录与实际网络限制、正在执行命令的取消和原实例GET404。测试账本中的fake任务接口不冒充真实JDBC；HTTP/数据库验收另列。

实际执行的命令与结果：

| 命令/入口 | 本轮结果与证据 |
| --- | --- |
| `./mvnw verify` | BUILD SUCCESS，819项、0失败/错误；33项环境门控跳过，不能据此声称真实服务已验。`verify.log`。 |
| Maven `spotless:apply`，通过 `-DspotlessFiles` 仅指定本轮25个Java文件 | exit0；范围在 `touched-java.json`，输出 `spotless.log`。未格式化capture等其他模块。 |
| `python3 -m unittest discover -s scripts/tests` | 49项，OK；`python-final.log`。 |
| `.local/e2b-implementation-20261114/build-tools/bin/python scripts/build_e2b_sandbox.py --env-file agent-model.env` | 实际远端构建成功，`template-build.log`、上述构建目录；没有 `--activate-local` 覆盖已有选择。 |
| `ArtifactRuntimeTest,E2bRemoteLifecycleTest,SandboxE2bRuntimeTest`（同一模板、显式真实服务门控） | 7项、0失败/错误/跳过；`one-template-real.log` 和立即保留的3份 `TEST-*.xml`。凭据只在私有包装器内读入进程环境，不输出。 |
| `python3 scripts/test_agent_sandbox.py --client-root /Users/donts/Desktop/DontsKb --real-e2b --env-file /Users/donts/Desktop/DontsKb-server/agent-model.env` | 完整HTTP/SSE/浏览器通过，16项检查；`.local/sandbox-tests/7389d47b87c6/`，`code-real-http.log`。真实E2B/PG/S3；模型传输为确定性实现。 |
| `python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb --scenario artifacts`（包装器只注入统一E2B配置） | exit0；本次隔离构建内 `-Pagent-integration verify` BUILD SUCCESS，额外真实JDBC/Redis/S3集成37项、0跳过；HTTP7项及浏览器5项检查通过。`artifacts-real-http-final.log`。 |
| `python3 scripts/check_docs.py` / 客户端 `corepack pnpm check:docs` | 分别133/284篇、0断链。 |
| 两仓库 `git diff --check` | 均exit0。 |
| 文档收尾后的 `./mvnw -q validate` | exit0，包含当前格式与工程约束检查；`validate-final.log`。 |

通用代码流程在真实远程实例中验证：冻结输入、Python/Matplotlib、S3源码/依赖/结果、正式作品版本回执、跨JVM/会话复用固定版本、冲突不覆盖、只读技能发布/撤销/再启用、JVM硬终止后快照恢复保留删除/重命名、取消与原会话撤销、派发未知结果不重建实例、authenticated SSE续传。`remote-cleanup.json` 为 verified=true、ownedOperations=11、forced=0。

图形验收首次 `.local/agent-tests/ee9bd853e843/` 因观察器旧标签超时，记录保留，未把失败报为成功。修复观察器后完整重跑 `.local/agent-tests/ab873b0d786f/`：真实实例取消、错误源码纠正、中文Mermaid PNG与两页draw.io、完整源码哈希、三类作品单提案审批、BOUND绑定、幂等回执、owner隔离、整图替换保留块身份与标题已通过。浏览器5项检查通过：断网源码阻止审批及恢复重试、显式HTML预览与暂停、授权图片和全部页/长源码、桌面/窄屏浅深色及固定composer、刷新恢复/确认/并发文章冲突持久化且不覆盖。

本轮构建JAR SHA256：`68ed64e6bfc7a49cd3e0a37b7367c811126be5a3cbcf929012a9a70550145c85`，与通用HTTP报告一致。JAR内不存在被删除的旧渲染运行类。独立只读评审一次完成，无Critical/Important/Minor；未再派发重复评审，原评审结论保存在 `review-result.md`。

## 工作区与取舍

复用用户已指定的当前脏checkout并保存初始状态/摘要，未另开遗漏未提交实现的worktree；代价是以本轮初始快照审查差异。合并为单环境后包含浏览器依赖，镜像体积相应增大。只清理删除/改名Java类型所对应的可再生class，避免Maven把孤儿class装入新JAR，没有 `mvn clean`、旧模板/本地产物/业务数据清理。

`boundary-audit.json` 核对客户端初始status与字节、OpenAPI、已记录迁移及vendor全部保持；本轮51个新增/修改文件（含6张截图）、11个删除/移动源文件。这些文件在本轮开始前已有差异，不能把其Git差异误报为本轮新增。`credential-audit.json` 检查两仓库全部Git改动和本轮日志，没有发现已知真实秘密明文。未修改公开契约，未重新生成或手改生成文件；未提交、推送、部署，也未重启日常服务。

浏览器证据：[代码桌面](2026-11-14-unified-sandbox-runtime/code-desktop-light.png)、[代码窄屏深色](2026-11-14-unified-sandbox-runtime/code-narrow-dark.png)、[长源码](2026-11-14-unified-sandbox-runtime/code-long-source.png)、[图形桌面](2026-11-14-unified-sandbox-runtime/artifact-desktop-light.png)、[图形窄屏深色](2026-11-14-unified-sandbox-runtime/artifact-mobile-dark.png)。额外保存了审批冲突时图形预览截图；冲突提示与刷新断言以原始 `artifact-browser-report.json` 为准。页面上的 `contract-only` 明确表示模型传输为确定性验收提供方。

## 边界

业务机仍不运行浏览器/Node/用户代码；验收机的Playwright只用于产品UI测试。真实模型推理本轮没有重跑；真实外部MCP、真机、物理输入法、原生壳、屏幕阅读器及提供方极端故障/完整内核攻击未验证。HTML服务端只核实结构/源码，用户显式预览中的脚本效果不等于服务端完成检查。客户端生产Agent开关仍为false。

本轮HTTP日志出现流关闭时 `AsyncRequestNotUsableException`，全局异常映射随后尝试向 `text/event-stream` 写JSON产生告警；验收命令和SSE/恢复断言均通过。本轮未扩展修改该HTTP异常处理，保留为已观察到的日志噪声。Maven还提示Mockito动态挂载与Spotless使用JDK弃用接口，未计作失败或声称已修复。
