# 固定图表渲染迁移E2B验证记录

本文保留初版独立渲染切片的历史；当前已合入通用执行模板，旧类型/配置/构建命令不再是运行入口，见[统一执行报告](2026-11-14-unified-sandbox-runtime.md)。

本文保留 Task0 当时的切片与限制；Task1–8 的通用代码执行、持久作品和跨会话复用随后已实施，当前范围及验证见[通用接入报告](2026-11-14-agent-sandbox.md)。下文“后续”与“客户端源码无改动”均是 Task0 时点记录。

> 2026-11-14 后续通用沙箱复核：原 REST 创建策略误用了 JS SDK 的 allowInternetAccess 字段，不能把原配置意图算作实际禁网验收。现固定渲染和通用代码策略均改用真实 REST allow_internet_access=false，并设置 denyOut / allowPublicTraffic=false；新增实际 TLS 数据访问被阻断的证据，见[通用接入报告](2026-11-14-agent-sandbox.md)。原历史证据保留，后续固定渲染真实回归单列，不由旧结果推断当前配置已通过。

2026-11-14，本地工作树 `codex/agent-e2b-rendering`。对应[实施计划Task0](../superpowers/plans/2026-11-14-agent-sandbox.md#task-0-将现有图表渲染完整迁移e2b先行纵向切片)及[运行说明](../features/agent-rich-content.md#固定离线运行环境)。未提交、推送、部署，生产开关保持关闭；客户端源码无改动。开始时已有的沙箱设计/计划修订、秘密文件、工作树产物均保留。

## 当前可用范围

既有 `prepare_document_artifact` 的Mermaid/draw.io准备通过真实E2B固定私有模板完成。Java继续做源码校验、任务/owner/fencing/预算、全部PNG核实、私有S3上传、不可变提案、文章CAS及回执。HTML在Java仅做结构检查，用户在Web显式打开的隔离预览继续在客户端执行。

业务服务器不运行浏览器、Node或Docker渲染容器。移除 `ContainerArtifactRenderer`、业务包 `RenderWorker`、Playwright Java依赖、本机renderer Dockerfile/构建脚本/seccomp；供应包及许可证原字节移到 `scripts/e2b-renderer/vendor/`，6项摘要核对不变。最终JAR及嵌套agent JAR检查无旧渲染类、vendor或Playwright驱动；架构守卫禁止业务Agent依赖Playwright、ProcessBuilder/Runtime及System.out。

新增 `E2bArtifactRenderer`、`E2bRenderSandboxProvider/Session/Control/Policy/Properties` 与窄接口 `RenderSandbox/RenderSandboxProvider`。正式依赖为AgentScope E2B **2.0.4**，已读正式sources和公共API；未照搬main。OkHttp **5.3.2**、Okio **3.16.4**与原框架/模型依赖收敛。产品JSON走Jackson3 `JsonUtils`，SDK的Jackson2只留框架边界。

创建单次POST，随机operation同时作为metadata和 `Idempotency-Key`；禁网、secure访问、关闭代理/跳转/自动重试。未知创建只查原metadata，不在本次调用重建。已知实例按原IDkill并核实404；创建结果仍未知时保留不可用结论，由90秒硬TTL兜底，不宣称已经释放。固定程序保留非root和Chromium sandbox，30秒命令期限，每JVM最多2个在途渲染调用。

源码/图片结果使用固定 `/files` 路径，避免SDK命令stdout的512KiB截断；模型不能指定命令或远端文件路径。输出有界并重新验证全部PNG/尺寸，伪造/少页/超量均不可交付。超时、启动/传输故障、清理未确认分别按环境不可用处理，保留原源，不消耗内容纠正机会。错误仅回传白名单阶段/原因，原浏览器消息及实例令牌不进入产品回执/框架持久状态。

本轮没有修改公开HTTP契约或迁移；OpenAPI文件无diff，因此未生成客户端类型。沿既有资产路径保存正式文档作品，不把本切片冒充通用脚本版本能力。S3分层/临时账本、任意代码授权、跨会话代码复用/检查点、个人Code Skill仍是Task1–8，未勾选。

## 配置与模板

本地 `agent-model.env` 原样只读。`BACKEND_AGENT_SANDBOX_E2B_API_KEY` 优先，支持 `E2B_SANDBOX_API_KEY` 别名；显式环境优先于文件。模板由 `BACKEND_AGENT_ARTIFACT_E2B_TEMPLATE_ID` 或本次创建的 `.local/e2b-renderer.json` 选择。`dev.py run` / `workspace.py` 仅把Agent配置给Java，不传Web/博客，不允许秘密文件覆盖数据库配置，不执行shell插值；该文件加入gitignore。

模板只含固定程序、字体和图表供应包，无用户材料、API Key或业务配置。Python **e2b2.63.0**仅作远端构建工具，运行端仍是Java正式2.0.4。构建实际在E2B完成，命令：

```sh
.local/e2b-implementation-20261114/build-tools/bin/python scripts/build_e2b_renderer.py --env-file agent-model.env
```

最终模板 `6enlljvpke0leptb7lw7`、build `ee6a94ff-d248-4344-a3fa-ba59f9f73a50`，构建与摘要证据 `.local/e2b-renderer-builds/09bfe53948fc/report.json`。Node Playwright **1.62.0**、Chromium **1234**、Mermaid **11.17.2**、draw.io **26.2.2**。固定 `/ms-playwright` 路径及已有 `/home/user` 工作目录已经真实核实。

## 红到绿

证据总目录 `.local/e2b-implementation-20261114/`，包含开始时的两仓库status与原有计划/设计副本。

| 回归点 | 红证据 | 绿证据 |
| --- | --- | --- |
| 缺远端结果解析/关闭实现 | renderer-red；初始缺实现 | E2bArtifactRendererTest：实际PNG校验、全页、语法位置、伪造与清理/中断 |
| SDK stdout截断大结果 | files-red：600000字节结果无法返回 | 固定数据文件传输，输入里的shell字符仍为数据 |
| 清理未确认不能当源码错误 | cleanup-state-red：实际INVALID，预期UNAVAILABLE | ArtifactRecoveryTest：保留原源，重试不耗纠错 |
| 原ID回收不依赖目录可见性 | control-red：缺bind接口 | 控制面DELETE原ID＋GET404，保留中断标记 |
| 创建幂等身份 | create-idempotency-red：头实际null | 原operation作为Idempotency-Key，仍仅1次派发 |
| 环境错误与超时分类 | diagnostic-protocol-red / timeout-classification-red：实际CONTENT_FAILED | 环境诊断白名单，超时RENDER_TIMEOUT，原源保留 |
| 私有配置与优先级 | config-red缺入口；config-priority-red文件覆盖显式别名 | 别名/显式优先，原文件不改，非Java子进程无Key；init-config-red发现账号初始化误加载运行Key后，改为仅dev.py run加载 |
| 验收必须真实E2B | acceptance-env-red缺入口；无配置的默认命令实际失败 | 有Key/模板的真实E2B及HTTP/浏览器证据如下 |

初期一组测试fixture曾有Map断言编译问题，以及格式命令误把regex写成glob；这些已修正，不把这类错误当目标行为红证据。真实初期启动失败通过远端cwd对比确认SDK先chdir后mkdir；改用模板已有目录。浏览器路径通过远端诊断确认并固定，未关闭Chromium sandbox。

## 实际命令与结果

- `./mvnw -q verify`：失败，唯一失败为既有 `ProductionExpressionStyleTest` 指向未触碰的 `ReasoningTextTranslator.java:28`。原始日志 `verify-after-format.log`；不称标准verify全绿。
- `./mvnw -q '-Dtest=*Test,!ProductionExpressionStyleTest' verify`：通过（显式排除上述测试类的2个用例，其他测试保留）。日志 `verify-filtered-final.log`，包含格式、严格Checkstyle、快速业务/权限/协议/架构测试及JAR打包。
- 定向 `E2bArtifactRendererTest,E2bRenderPolicyTest,E2bRenderSessionTest,E2bRenderControlTest,ArtifactRecoveryTest,ArtifactPreparationTest,ArtifactRendererTest,ArchitectureTest,ModuleTopologyTest,OpenApiContractTest`：通过；`final-targeted.log`。后续新增边界断言另跑相同相关集，不放宽旧业务断言。
- 在本次隔离测试进程显式设置 `E2B_RENDERER_TEST=true` 与Key/模板，执行 `./mvnw -q -pl agent -am -Dtest=ArtifactRuntimeTest,E2bRemoteLifecycleTest -Dsurefire.failIfNoSpecifiedTests=false test`：6项通过（4项真实图形、2项远端生命周期）：Mermaid中文PNG、坏语法、多页draw.io、未知形状、正在执行命令的中断和命令超时；原ID均核实404。`real-final-reports/`保留当前真实结果（4项59.06s、2项13.00s），跳过不计通过。原来仅取消future、没有远端断言的重复测试已撤掉，改由两个远端生命周期测试覆盖。
- 隔离入口 `python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb --scenario artifacts`：未显式提供E2B配置时如实失败。随后只读加载私有配置，运行真实模式；为上述既有规范失败，私有包装仅在JDBC Maven命令追加 `-Dtest=*Test,!ProductionExpressionStyleTest`，不mock业务或E2B。真实Flyway/JDBC 37项通过，日志 `.local/agent-tests/14638ae664a6/jdbc-acceptance.log`，含BUILD SUCCESS。
- 在上述JDBC已通过且没有迁移改动后，使用 `--scenario artifacts --skip-jdbc` 重跑真实HTTP/浏览器，新增通过产品HTTP停止正在使用E2B的任务并只读核实原实例消失的断言（测试不直接kill）。最终 `.local/agent-tests/eb0bb1a844fb/` 通过：S3原源hash/每页PNG、单次不可变提案、文章确认与BOUND同事务、回执精确重放、整图替换及owner隔离，实际浏览器源码断网/重试、刷新、审批冲突、桌面/390px浅深色和固定composer。`report.json`、`artifact-browser-report.json`、8张screenshots为证。私有包装 `run_acceptance.py` / `run_acceptance_with_jdbc.py` 保留过滤的完整执行方式；没有把过滤运行写成默认入口全绿。
- `python3 -m unittest discover -s scripts/tests`：39项通过；`scripts-final.log`。独立test_dev/test_launchers也通过，导入更新未改既有mock结构。
- 只对触碰Java跑 `spotless:apply`，随后由上述验证检查；`node --check scripts/e2b-renderer/render.cjs` 和Python编译通过。Python构建SDK从固定requirements安装，未成为Web或业务运行依赖。
- `python3 scripts/check_docs.py`、客户端 `corepack pnpm check:docs`、两仓库 `git diff --check`：通过。客户端仅保留原有两个未跟踪bun-build文件；生产两项开关仍false。当前客户端源码不变，未重复跑完整Web单测/构建，实际浏览器验收照常执行。
- 最终JAR及vendor摘要核验在 `package-audit.json`；运行依赖树在 `agent/target/e2b-dependencies.txt`，浏览器驱动/本地容器类均不存在。

## 外部故障与未验证边界

整链路初跑的30秒等待窗超时后，仅作品验收等待扩到180秒，产品任务预算未改。另两次运行观察到一次SDK工作区启动不可用、一次draw.io通用渲染失败（`4c6657da503d` / `93dca9735fac`），均阻止READY及正式文章写入；未用自动重派发或本地回退掩盖。两次故障未稳定重现，不能声称根因均已消除或外部服务稳定性/负载已经验收。后续固定错误阶段/原因帮助区分环境与内容；最终完整链路通过不抹掉前述记录。

真实E2B已验证；真实模型生成质量、真实外部MCP、原生壳、真机软键盘/物理中文输入法、屏幕阅读器未验。模型提供方明确是合成Responses协议，SSE/Java/PG/S3/资产及E2B均是真实链路。开发机Web验收浏览器不属于业务服务器的运行依赖。跨JVM持久沙箱名额、未知实例回收队列、通用工作区恢复和可复用代码版本仍归后续计划，不能由当前固定渲染切片推断完成。

最终只读控制面查询：HTTP200，本次fixed-render-v1标签运行实例0；固定模板public=false。证据 `remote-final-inventory.json`、`template-visibility.json`。

后续真实回归：修正 REST 禁网字段后，重新运行 `ArtifactRuntimeTest,E2bRemoteLifecycleTest`，6 项实际 E2B 测试全部通过、无跳过。新日志 `.local/e2b-full-20261114/post-review-real-renderer.log` 和对应 `post-review-real-renderer-reports/`；不以原字段下的旧结果证明禁网。
