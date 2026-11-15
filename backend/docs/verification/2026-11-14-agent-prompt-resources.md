# Agent 提示词 Markdown 迁移（2026-11-14）

## 实现

固定角色、执行环境附加规则、完成检查、纠正反馈、记忆及上下文说明已移到 `agent/src/main/resources/agent-prompts/` 的20份 UTF-8 Markdown。维护入口和分组见[提示词维护](../features/agent-prompts.md)。

`AgentPrompt` 枚举登记路径与参数；`AgentPrompts` 原子读取并校验为不可变单例；`AgentPromptConfiguration` 无 Agent 开关条件，显式非懒加载，在正常 Spring 扫描启动时触发。缺失、空白、非法 UTF-8、读取失败或模板参数不匹配均失败，不回退代码内字符串。当前是随 JAR 发布、启动时读取，修改后重新构建并重启，不热更新、不提供外置覆盖或前端编辑。

原调用点 `HarnessFactory`、`CompletionReviewer`、`AgentScopeEngine` 和 `PersonalMemoryModel` 只保留角色/消息/数据的组合。动态目标、JSON、回执和owner逻辑不移入共享缓存。具名变量按字面值替换一次，数据中的 `$`、反斜线及 `{{...}}` 不被递归执行。全部20份固定原文字节已与本次开始前的字符串比对一致（去掉资源文件末尾换行），主规则与沙箱附加规则仍按原样拼接；工具 ACL、权限、模型选择及执行策略不变。

工具说明/schema 和带动态版本、路径、参数的 SDK 代码技能描述仍在各自适配器中；它们不是本次固定产品提示词目录。不改公开 HTTP 契约、迁移、前端、生产开关、环境文件或真实密钥，不提交/推送/部署。

## 测试与实际验证

本轮证据 `.local/agent-prompt-resources-20261114/`：

1. 初次正常 reactor 测试被 identity 并行枚举迁移的类型编译错误阻塞，单模块也缺少本地 sibling 依赖。这些不计为目标缺陷的红证据，也未改动其工作。随后其工作树更新后，正常重新编译已通过。
2. 资源红测试：`./mvnw -q -pl agent -am -Dmaven.main.skip=true -Dspotless.check.skip=true -Dtest=PromptResourceContractTest -Dsurefire.failIfNoSpecifiedTests=false test` 在依赖既有 main 编译产物的前提下实际运行测试，明确因 `answer.md` 缺失失败（1项/1失败），见 `resources-cached-red.log`。这只用于隔离证明新资源尚不存在，不冒充本轮正常编译。
3. 正常重新编译的定向命令：`./mvnw -q -pl agent,backend-app -am -Dspotless.check.skip=true -Dtest='PromptResourceContractTest,AgentPromptsTest,Harness204Test,CompletionReviewerTest,UnifiedHarnessTest,EditHarnessTest,ResearchHarnessTest,McpActionHarnessTest,PersonalMemoryTest,ArchitectureTest,OpenApiContractTest' -Dsurefire.failIfNoSpecifiedTests=false test`，42项、0失败、0错误。覆盖全部条目加载一次、不重复IO、任意条目缺失、空白/UTF8/模板错误、关闭失败流、字面量参数、Spring非懒单例和真实Harness装配；无模型密钥依赖。
4. `./mvnw -q -Dspotless.check.skip=true verify` 返回0。本次新写出的测试报告共837项，0失败/0错误，33项按既有配置跳过；不把目录里其他历史/集成报告计为本次重跑。
5. 仅新增5个 Java 源码/测试文件的 Spotless apply/check 通过：`./mvnw -q -pl agent -DspotlessFiles='.*(AgentPrompt|AgentPrompts|AgentPromptConfiguration|AgentPromptsTest|PromptResourceContractTest)\.java' spotless:check`。四个原文件保留任务开始时的并行排版，只改提示词表达式；不批量覆盖已有格式工作。全仓验证显式跳过 Spotless，并未宣称全仓格式全绿。
6. `python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb --scenario agent --skip-jdbc --skip-browser` 返回0，证据 `.local/agent-tests/779cf1d014f6/`。使用本轮专用 PG/Redis/S3、真实打包 JAR/Java HTTP/原生 Harness/HITL/业务回执/认证 SSE，模型与 MCP 为显式确定性传输。当前 JAR 包含20份模板及启动配置类；JAR SHA-256 为 `0a160387ebd316bdeb77274c3e8d7bade4ed105877bffbbad0de3157318952cd`。此次没有重跑 JDBC 集成套件或浏览器，不把之前报告当成本次结果。

7. 故意从本轮新 JAR 的内层 agent 依赖移除 `answer.md`，只启动本轮专用测试环境：`python3 .local/agent-prompt-resources-20261114/verify_missing_bundle.py` 返回0，确认应用在 ready 前因 `Missing Agent prompt: agent-prompts/answer.md` 失败；没有调用模型，也没有旧字符串回退。证据 `.local/agent-tests/04725a375716/` 与 `missing-bundle-report.json`。损坏包仅为忽略目录内私有测试副本，正常构建和日常进程未替换。

## 审查与边界

一次独立只读代码评审未发现 Critical/Important/Minor 缺陷；评审没有运行构建或测试，实际结果以上述父任务命令为准。它复核了单例初始化、Spring扫描、失败关闭流、一次性替换、原文/组合与职责边界。

未做真实模型输出质量、真实外部 MCP/E2B、浏览器、物理输入法、真机/原生壳或屏幕阅读器验收，本轮不涉及UI改动。日常服务没有因这次源码迁移自动重启，验证使用新 JAR 的独立实例；正在运行的旧实例仍保留其启动时版本，更新提示词需重建并重启匹配构建。
