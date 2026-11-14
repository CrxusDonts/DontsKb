# 2026-11-14 E2B 通用代码执行验证

本文记录初版实现与当时的验证结果；后续用户评审发现的缺陷、V46/V47 修复和新 JAR 验证另见[评审修复报告](2026-11-14-agent-sandbox-review.md)，不能用本文历史通过结果替代当前重跑。

本轮继续已确认的沙箱计划 Task1–8，纠正此前只完成 Task0 固定渲染迁移就结束交付的范围收窄。没有提交、推送、合并、部署，也没有迁移日常库、覆盖私有环境或开启生产入口。实现和配置见[代码沙箱专题](../features/agent-sandbox.md)，固定图形渲染另见[前一切片](2026-11-14-e2b-rendering.md)。

## 当前证据与真实边界

- `53324bacf311`：早一轮真实 E2B / Java JAR / PostgreSQL / Redis / S3 / authenticated MVC SSE / Chromium 全链路通过。模型传输为确定性 Responses fixture，不能算真实模型质量证明；该轮 JAR SHA256 为 `8e18b1f20c9843ce38eb6e8eca03568aca3122f3560c6ef6eb41a727d26a1b97`，最终评审后运行另列在末尾。
- 流程：冻结输入 → Python/Matplotlib → 源码/环境/PNG/JSON 正式归档 → 发布回执 → 原沙箱 GET404 → JVM 重启 → 另一会话固定 v1 → 源码 SHA 相同、结果 SHA 不同 → v1 原样可读。另验证真实上传后的 baseVersion 冲突无覆盖、无成功回执。
- 显式技能发布精确重放，撤销绑定的执行中原沙箱；执行中取消；自有 JVM 硬杀后回收原 remote ID、任务受阻、执行为 unknown、没有创建替代实例。SSE 类型和 sequence 有序，快照/事件无连接令牌。
- 浏览器没有拦截业务响应、trace 或 HAR：真实鉴权读源和 PNG、源码长滚动、焦点返回、再次使用和历史 v1 固定、刷新/断网草稿、桌面/390px 浅深色、固定 composer、统一设置的技能发布/撤销及冲突页面。
- `646bf0542739` 补测正式 Harness Skill 加载并实际执行只读 Python 资源、撤销后的新加载拒绝、原 opaque 会话 logout 后终止原沙箱；`266b4a80fa2e` 独立通过真实模型＋真实 E2B 的发布/销毁/JVM重启/复用/SSE。两轮使用评审前 JAR `3eb0182e5e44d30e9e8c6f3b1a9da86db01764531094cf326bdf534383078c91`，远端清理分别 9 / 2 个本次操作，均 verified=true、forced=0。最终评审后重跑见末尾。

证据均在服务端 `.local/` 私有目录，本文不复制 Key、token、原始环境或加密主密钥。

## 关键红 → 绿

主日志目录：`.local/e2b-full-20261114/`。

| 覆盖 | 红证据 | 绿证据或当前状态 |
| --- | --- | --- |
| 受控路径/幂等/临时账本 | Task1 单测；PG V39 的 160 字符 key 长度失败 | V40 真实 PG/S3/备份与过期：`7afaf2adf99c`；MaintenanceIT 全流程通过 |
| 产品运行与版本表、owner 槽、预算 | V40 缺 Agent 表：`9d559cbec2ee` | V41：`b8dff7628f98`，真实 PG 重开会话、CAS、普通/代码预算边界 |
| 真实 REST 禁网字段 | `egress-contract-red.log`，camelCase 不生效 | `egress-contract-green.log`，`allow_internet_access=false`、denyOut、公网关闭；实际 TLS 数据被阻断 |
| 正式 2.0.4 / 文件 / 生命周期 | `Sandbox204ContractTest`、相关权限/传输测试 | 真实 SDK `05e212792f18`：700000 字节原生传输、Python PNG、只读目录、离线数据访问拒绝、真正 kill + GET404 |
| 实际 Harness 前置检查点、规范化摘要、秘密路径 | `task7-found-bounds-red.log` 三项目标断言失败 | `task7-found-bounds-green.log` 与后续回归；不改变普通工具 ACL |
| 嵌套只读目录实际可读 | `6a00524fed7e`：`Permission denied` | `05e212792f18`：父目录 0555、文件 0444，用户可读不能改写 |
| 前端授权/回放/源码/SSE/技能 | `task6-ui-target-red.log`、`task6-picker-red.log`、`task7-ui-red.log` | 对应 card/stream、picker/composer、skills 绿日志；Web 全量当前 201 文件 / 1405 测试通过 |
| 旧技能发布重放不能杀新绑定 | `skill-old-replay-red.log` | `skill-old-replay-green.log`，按当前权威技能而非旧回执执行撤销核实 |
| orphan checkpoint、运行临时归档及七天清理 | `checkpoint-orphan-red.log`、`run-archive-red.log`、`retention-red.log` | `run-archive-green.log`、`retention-completion-green.log`，真实清理和源码归档另有 PG/S3 验证 |
| 一项成功不能掩盖另一作品冲突 | `completion-conflict-red.log` 的缺少异常断言 | `retention-completion-green.log` 与当前全链路冲突，无覆盖新版本 |
| 收尾保留真实原因、未获退出码保持 unknown、缺配置正确归因 | `run-diagnostics-red.log`、`lifecycle-diagnostics-red.log` | `lifecycle-diagnostics-green.log`；前端 `sandbox-rejection-ui-red.log` → green，允许修改明确拒绝的草稿 |
| PNG 预览尺寸边界 | `image-dimensions-red.log`：出现超大图片元素 | `image-dimensions-green.log`，只预览有限 IHDR 尺寸、HTML/SVG 保持文本 |
| Builder 项目规范 | `style-guard-red.log`：九处本轮违规及一处原基线 | `style-guard-own-green-baseline-fails.log`：本轮九处已清零，仅保留既有 ReasoningTextTranslator:28 |
| 发布前与上传后重新检查原设备和沙箱 | `artifact-device-boundary-red.log` 三项目标失败 | `artifact-device-boundary-green.log`，真实 PG/Redis/S3 `6a38244d90f7` |
| PUT 成功、临时元数据失败后的 RUNS 清理 | `review-orphan-red-isolated.log` / `2f38b41ba2fe`：到期 S3 字节仍存在 | `review-orphan-green-final.log` / `a0e8af801711`：重启后到期补偿、原键删除、审计保留、正式源码不受影响；V45 只加扫描索引 |
| 沙箱配置消失后草稿关闭开关 | `review-composer-red.log`：两个已恢复草稿无法关闭 | `review-composer-green.log`：配置 false / 查询未就绪均可切回普通问题；未知操作继续冻结 |
| 已撤销 Skill 重激活不能突破 20 项 | `review-skill-limit-red.log`：未抛错 | `review-target-green.log`：满额拒绝，释放名额后可发布 |
| 浏览器证据不能套用其他模式 | `browser-evidence-red.log`：尚无按实际结果读取的接口 | `post-review-python-tests-final.log`：只采用实际 browser report，pageErrors 非空拒绝，不给无 Key 流程加上源码/PNG 查看声明 |

代码/测试夹具的编译错误、测试 DTO 缺必填 files、独立 MyBatis 测试漏映射配置、过期测试使用旧 revision 关闭失败，均修正为合法夹具后重跑，不算产品行为的红证据。原始故障日志保留。

## 实际命令

以下在本轮实际执行，最终复查输出补在末尾。

```sh
# Java 定向（每次新增切片均先红后绿；完整类名以相应日志为准）
./mvnw -q -pl agent,asset,backend-app -am -Dspotless.check.skip=true -Dtest='SandboxRunsTest,SandboxAdmissionTest,TemporaryAssetCleanupTest,SandboxRunArchiveTest,CodeArtifactCompletionTest,CodeSkillPolicyTest,CodeSkillHarnessTest,SandboxSnapshotTest,SandboxHttpContractTest,OpenApiContractTest' -Dsurefire.failIfNoSpecifiedTests=false test
python3 scripts/test_agent_sandbox.py --client-root /Users/donts/Desktop/DontsKb --database-only --test-class CodeArtifactPersistenceTest
python3 scripts/test_agent_sandbox.py --client-root /Users/donts/Desktop/DontsKb --runtime-only --real-e2b --env-file /Users/donts/Desktop/DontsKb-server/agent-model.env
python3 scripts/test_agent_sandbox.py --client-root /Users/donts/Desktop/DontsKb --real-e2b --env-file /Users/donts/Desktop/DontsKb-server/agent-model.env
# 只对实际触碰 Java 文件跑 Spotless；spotlessFiles 是正则而非 glob
# Scope 清单与真实输出：formatted-java-files.txt / final-format-java.log
```

客户端已运行：

```sh
corepack pnpm --filter @dontskb/api-client backend:generate --source /Users/donts/Desktop/DontsKb-server/backend-app/src/main/resources/static/openapi.yaml
node apps/cli/scripts/generate-java-content-schema.mjs
corepack pnpm --filter @dontskb/web test
corepack pnpm --filter @dontskb/web check
corepack pnpm exec biome check --write <本轮修改文件>
```

最后一次 Web 全量输出：`Test Files 201 passed (201)`、`Tests 1408 passed (1408)`、`Duration 91.69s`，见 `post-review-web-tests.log`。类型检查及构建 exit 0；构建保留既有大于 500KB 分块警告。Biome 只针对改动文件。早先 1403 / 1405 项结果不能替代评审后的最终结果。

## 故障与证据判读

- `6048272d282b` 揭露只读嵌套父目录不可遍历，已用真实 SDK 红绿修复。
- `29e9e0abe5ae` 的 official string 工具返回值被 fixture 当成未编码文本，已在测试边界解码字符串，不修改生产协议。
- `901fd14f97b3` 的跨 JVM/跨会话/真实源码和图片、SSE/浏览器证据有效；其中冲突负例的模型 fixture 错误不能计为通过，另留 `validation-notes.json`。已增加 fixture 失败门禁；`53324bacf311` 重新真实验证冲突与具体 blocker 后通过。
- 默认 `verify` 的既有 `ReasoningTextTranslator.java:28` Builder 样式失败受保护，未覆盖。过滤验证必须明确注明，不把过滤结果称作标准整仓全绿。
- 无 Key 浏览器初轮 `69e534c9b70f` 的 resize 后即时坐标断言失败；加截图诊断的 `a80831ac98f7` 未复现布局越界。改为等待实际视口布局达到同一条件，不放宽高度/宽度标准；`b4b9751f317a` 完整重跑通过，保留首次失败。窄屏截图并不代表物理软键盘验收。
- 缺 Key 模式验证确定性业务和受理拒绝，不伪装 E2B。实际提供方故障/SLA、真实外部 MCP、真机/原生壳/物理输入法/屏幕阅读器另行验收。

## 截图

以下来自真实 Java / E2B / S3 链路的浏览器，包含用户测试数据：

- [代码与结果](2026-11-14-agent-sandbox/code-desktop-light.png)
- [实际 PNG](2026-11-14-agent-sandbox/code-image-output.png)
- [完整源码滚动](2026-11-14-agent-sandbox/code-long-source.png)
- [窄屏浅色](2026-11-14-agent-sandbox/code-narrow-light.png)、[窄屏深色](2026-11-14-agent-sandbox/code-narrow-dark.png)
- [统一技能设置](2026-11-14-agent-sandbox/code-skill-settings.png)、[版本冲突](2026-11-14-agent-sandbox/code-version-conflict.png)

## 最终复查

最终 JAR SHA256：`52558bda4d6bf9c86a304dcdf601f4934652d0f10fdd5fc58ce023d361188aca`。包核查 `post-review-package-audit.json`：无 Playwright / Chromium / 旧本机渲染类，AgentScope core/harness/E2B/JDBC 均为 2.0.4，原七个 vendor 文件字节不变；Jackson2 与 Jackson3 保留各自边界。固定私有通用模板为 `ts9u2ty5suo42zys2vbk`，与图表渲染模板分开。

| 本轮实际命令或入口 | 实际结果与证据 |
| --- | --- |
| `./mvnw -q verify` | exit 1，仅既有 `ProductionExpressionStyleTest.productionCallsReceiveNamedBuildersOrBuiltObjects` 指向未改动的 `ReasoningTextTranslator.java:28`；`post-review-verify-standard.log` |
| `./mvnw -q -Pintegration '-Dtest=*Test,!ProductionExpressionStyleTest' -Dit.test=MaintenanceIT -Dfailsafe.failIfNoSpecifiedTests=false verify` | exit 0，全部快速测试、格式/Checkstyle、打包和完整备份/恢复；MaintenanceIT 2 项、0 失败/跳过，43.003s；`post-review-verify-maintenance.log` |
| `python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb` | 原命令因同一既有样式失败而 exit 1，证据 `1a78a91f6e6c`；随后私有 `run_agent_filtered.py` 只给 JDBC Maven 阶段追加上述显式排除，完整 JDBC/HTTP/浏览器通过 `11792a80058a`，没有关闭业务断言或 mock 服务 |
| 上述过滤的 `-Pagent-integration verify` | 本轮日志模块汇总 `Tests run: 814, Failures: 0, Errors: 0, Skipped: 22`，实际执行 792 项，含真实 JDBC 37 项；跳过的是另行开启的外部/专用环境测试，不当作通过。统计取本轮 `jdbc-acceptance.log`，不把 target 中历史 XML 缓存算成本轮执行 |
| `python3 scripts/test_agent_sandbox.py --database-only --test-class ManagedAssetPersistenceTest` | 2 项真实 PG/S3 通过 `a0e8af801711`，覆盖长键、备份及孤立运行字节到期补偿 |
| 同入口 `--test-class SandboxPersistenceTest` | 真实 PG 通过 `a01bf8e153be`，owner 槽、CAS、预算及重开；先前独立 MyBatis 映射夹具错误已修复 |
| 同入口 `--test-class CodeArtifactPersistenceTest` | 真实 Spring/PG/Redis/S3 2 项通过 `6a38244d90f7`；最终无 Key 全流程再次执行当前迁移与用例 |
| `python3 scripts/test_agent_sandbox.py --client-root /Users/donts/Desktop/DontsKb` | 最终通过 `39a450f7ae5f`，真实 PG/S3 业务测试、真实 HTTP、无配置代码受理拒绝、真实窄屏浅深色/输入区；不声明执行了远端代码或查看了不存在的源码/PNG |
| 同入口 `--real-e2b --env-file /Users/donts/Desktop/DontsKb-server/agent-model.env` | 最终通过 `8dba788d0aa8`；真实代码、S3 回执、跨 JVM/会话固定版本复用、Skill 原生加载/撤销、取消、原设备 logout、强杀 JVM、真实 SSE、真实浏览器；9 个原操作，清理 `verified=true, forced=0` |
| `./mvnw -q -pl agent -am -Dtest=ArtifactRuntimeTest,E2bRemoteLifecycleTest -Dsurefire.failIfNoSpecifiedTests=false test` | 本次隔离进程只显式传入真实 E2B Key / 固定渲染模板 / `E2B_RENDERER_TEST=true`；6 项真实图形/远端生命周期通过，无跳过，`post-review-real-renderer.log` |
| `corepack pnpm --filter @dontskb/web test` / `check` / `build` | 201 文件 / 1408 项通过，类型检查和构建 exit 0；保留既有分块体积警告 |
| API-client `test` / `check`；CLI `test` / `check` | 17 / 43 项通过，两个包类型检查 exit 0；`final-api-*`、`final-cli-*` |
| 正式 `backend:generate --source .../openapi.yaml` 与 CLI schema 生成 | exit 0，`generated-drift.json` 三份生成物摘要不变、权威镜像字节相等，没有手改生成类型 |
| `corepack pnpm exec biome check --write <本轮 Web 文件及 java-acceptance.mjs/java-extension-acceptance.mjs>` | `Checked 25 files. No fixes applied.`；`post-review-biome-all.log` |
| `python3 -m unittest discover -s scripts/tests` | 45 项通过，含原测试资源归属和按实际浏览器报告生成证据；`post-review-python-tests-final.log` |

两仓库文档链接和 `git diff --check` 均复查；服务端 128、客户端 284 个 Markdown 文件无断链。修改文件及私有日志的明文凭据核查无命中，扫描数量见 `private-credential-audit.json`，密钥和新状态主密钥不进入公开文件。生产两项 flag 保持 false。截图已更新为 `8dba788d0aa8` 的本次真实浏览器输出。

真实模型另行记录：评审前 `266b4a80fa2e` 完整通过。最终 JAR 的 `fbad4ef9c72b` 在首个模型请求约 31 秒后 `model_execution_failed`，工具调用为 0，沙箱已关闭，清理 `verified=true, forced=0`；没有生成业务回执。现有诊断不足以进一步区分提供方故障和传输原因，不能据此宣称根因已消除；同 JAR 的独立重测单列结果，不覆盖此失败。

同一最终 JAR 独立重测命令：`python3 scripts/test_agent_sandbox.py --client-root /Users/donts/Desktop/DontsKb --real-e2b --real-model --skip-browser --env-file /Users/donts/Desktop/DontsKb-server/agent-model.env`。实际 exit 0，证据 `bcaafe663502`，`modelVerified=true`、`syntheticModel=false`；源码/环境/PNG/JSON 正式归档，原沙箱销毁、JVM 重启、新会话 v1 复用、相同源码 SHA / 不同输出 SHA / 旧版本不变、真实鉴权 SSE 全部通过。两个原操作的清理 `verified=true, forced=0`。`--skip-browser` 明确表示该提供方重测不重复跑浏览器；完整真实浏览器证据仍取 `8dba788d0aa8`。

最后只读控制面核对 `final-remote-inventory.json`：HTTP 200，最终真实全流程、成功模型重测及失败模型运行共 12 个原操作，剩余本次实例 0；核对过程没有执行删除。

实现文件分布为 `agent/application/{sandbox,codeartifact,codeskill}`、`infrastructure/{sandbox,engine/sandbox,persistence,execution/sandbox}` 与对应 HTTP 包；asset 提供受控位置、不可变上传和独立临时账本。V40–V45 仅为新增迁移；Web 在既有 personal-agent 的 code/composer/messages/settings 接入。公开 API/任务快照/SSE 详见[专题](../features/agent-sandbox.md#正式-api)。

独立总评审只执行一次，两个 Important 与按实际用户影响重评的 Skill 上限问题均先红后绿；当时的结论不覆盖后续用户评审新增的问题，处理结果以新修复报告为准。裁决记录保留在 `.superpowers/sdd/2026-11-14-agent-sandbox/progress.md`。外部隔离/故障 SLA、真实外部 MCP、原生壳、真机、物理输入法和屏幕阅读器不由本次通过结果推断。

## 实施裁决与代价

按记录的先后顺序列出，不把取舍留在私有过程里：

| 裁决 | 原因与代价/判断错误时的成本 |
| --- | --- |
| 复用当前工作树，保留既有预算/独立临时账本与全部未提交内容 | 遵守当前授权；变更集较大，需要按模块审查，不能用清理或重置缩小差异 |
| 先迁移固定渲染作为 Task0 | 满足业务机不运行浏览器的边界；此前只交付 Task0 的范围收窄已纠正，先行切片不能替代完整接入 |
| 用户纠正后继续全部 Task1–8 | 不另起方案、不再按渲染交付；成本是同时完成持久化、API、Web、恢复和实际远端验证 |
| placement 保持纯 JDK，非法值抛 IAE，由应用边界映射 INVALID_INPUT | 满足模块隔离；若漏映射会返回错误的 HTTP 分类，已有边界测试覆盖 |
| 正式 2.0.4 没有 enableExecuteTool，按实际公共 API 用远端文件系统自动注册 Shell | 不照抄 main；升级框架须重新核对自动注册与外部 RuntimeContext，普通任务继续禁用 |
| 将已撤销 Skill 重激活上限重评 Important 并修复 | 否则已发布技能可能不可见、无法从列表撤销；成本为一条边界测试及状态转换检查 |
| 只以实际 TLS/只读目录/路径归档测试说明 E2B 隔离 | 未执行完整 OS/内核及并发路径攻击测试；仍依赖提供方隔离，不承诺任意攻击下零风险 |
| 丢响应用确定性协议证明不重派，真实 JVM/取消验证清理 | 未在真实计费接口人为丢包；极端提供方故障/SLA未验，unknown宁可占槽也不重复执行 |
| 浏览器、合成模型与真实模型分别取证 | 一项通过不能替代另一项；本次工作负载通过不代表普遍质量或真机能力 |
| vendor 保留原字节，私有凭据不给 reviewer 阅读 | 依赖固定上游版本信任，未重新审计压缩 JS；凭据仅私有运行与脱敏审计 |
| resize 后等待相同的实际视口条件 | 不降低布局标准；持续缺陷最迟多等30秒才失败，首次失败保留 |
| 浏览器结论从本次实际 report 读取 | 不给无Key模式套上源码/PNG声明；严格元数据缺失会使验收失败，需要保留对应报告 |
