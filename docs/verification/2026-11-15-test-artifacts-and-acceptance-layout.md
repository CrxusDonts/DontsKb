# 测试产物与 Python 验收目录整理

## 完成范围

直接构建Harness的`StructuredToolHarnessTest`使用JUnit `@TempDir Path workspace`并传入官方`HarnessAgent.Builder.workspace(Path)`。保留原工具循环、mock结构及断言，新增断言确认真实会话日志位于临时目录；没有通过关闭框架日志或会话行为规避落盘。Harness关闭后JUnit自动清理，实际检查临时目录已删除。

清理了用户点名的`agent/.agentscope`：删除前检查其未被Git跟踪、没有lsof活动句柄、不含符号链接，文件全部属于`owner/contract/run`的测试会话/事件日志。共删除69个文件，内容不复制到报告；仅保存路径、大小与SHA-256清单。新增`**/.agentscope/`忽略规则防止误提交。全量Agent测试与两次真实隔离HTTP验收后，`agent/.agentscope`、根`.agentscope`和`backend-app/.agentscope`均未生成。

11个内部场景模块从根脚本目录移动到`scripts/acceptance/agent/`：

| 原模块（scripts/） | 新模块（scripts/acceptance/agent/） |
|---|---|
| agent_artifact_acceptance.py | artifacts.py |
| agent_execution_acceptance.py | execution.py |
| agent_experience_acceptance.py | experience.py |
| agent_history_acceptance.py | history.py |
| agent_model_settings_acceptance.py | model_settings.py |
| agent_mysql_acceptance.py | mysql.py |
| agent_rich_acceptance.py | rich_content.py |
| agent_sandbox_acceptance.py | sandbox.py |
| agent_semantic_acceptance.py | semantics.py |
| agent_service_settings_acceptance.py | service_settings.py |
| agent_streaming_acceptance.py | streaming.py |

11个文件与本轮前快照逐字节一致。`test_agent.py`与`test_agent_sandbox.py`只改内部导入，并把实际仓库路径加入Python模块搜索路径；归一化这两项后，入口AST与快照相同。原业务参数、证据格式、资源生命周期、私有配置和鉴权逻辑不变。相关Python单测只机械调整模块路径、importlib路径及patch目标。

公共入口`test_agent.py`、`test_agent_sandbox.py`、`test_client.py`、`test_blog.py`、`test_tavily.py`、`test_rich_content.py`和`agent_performance_acceptance.py`保留原位及原参数，没有增加兼容转发文件。开发启动、运维、模板构建入口保持原样。目录说明见[脚本导航](../../scripts/README.md)，README与测试文档同步。未修改Java生产代码、HTTP契约、迁移、客户端、部署链路或凭据。

## 红绿与实际验证

- Java：新增真实日志位置断言先红（临时目录中没有run.jsonl），指定workspace后`StructuredToolHarnessTest`7项全绿。
- Python：新包导入断言先红11个子场景，移动/更新引用后绿；7个原公共CLI均可从临时cwd在精简环境执行`--help`。
- `python3 -m unittest scripts/tests/test_acceptance_layout.py scripts/tests/test_agent_artifact_protocol.py scripts/tests/test_agent_candidate_fixture.py scripts/tests/test_agent_experience.py scripts/tests/test_agent_history_entrypoint.py scripts/tests/test_agent_history_protocol.py scripts/tests/test_agent_performance_entrypoint.py scripts/tests/test_agent_sandbox_protocol.py`：32项通过。
- `python3 -m unittest discover -s scripts/tests`：本轮前99项有1个失败；整理后101项有同1个失败（100通过），无新增失败。
- `./mvnw -q -pl agent -am -Dspotless.check.skip=true test`：597项，585通过、4失败、8外部验收门禁跳过；4项失败详情见下文，未称为全绿。
- `./mvnw -q -pl agent -am -DspotlessFiles='.*StructuredToolHarnessTest\.java' spotless:apply`及同范围`validate`：通过，agent Checkstyle通过。
- `./mvnw -q -pl backend-app -am -DskipTests -Dspotless.check.skip=true -Dblog.assets.directory=/Users/donts/Desktop/DontsKb-server/.local/tool-service-blog-assets package`：当前JAR构建通过，未跳过Checkstyle，未以构建成功冒充测试通过。
- 从`/tmp`执行`python3 /Users/donts/Desktop/DontsKb-server/scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb --scenario agent --skip-jdbc --skip-browser --skip-format-check`：6组真实Java/PG/Redis/S3/HTTP/SSE流程通过，包括候选修正、审批、正式回执和执行详情，证明移动模块后入口可在外部cwd执行。模型/MCP传输明确为合成提供方。
- `python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb --scenario service-settings --skip-jdbc --skip-format-check`：真实Java/PG与Chromium保存、刷新、明确清除、浅色/深色/390px流程通过，零pageerror。上述两次复跑明确跳过独立Java JDBC测试矩阵，但真实应用仍通过JDBC访问本次新建专用数据库。
- 文档链接检查、两仓库`git diff --check`通过。所有Python源均可被AST解析；11场景模块逐字节一致、两入口归一化AST一致。

独立只读审查未发现本轮引入的P1/P2；复核了模块内容、入口路径、临时目录生命周期及剩余引用。审查未代替以上实际验收。

## 失败与未验证边界

Python既有失败：`test_agent_mysql_acceptance.MysqlAcceptanceTest.test_final_answer_must_follow_approval_and_confirm_saved_document`。原正则未拒绝“文章已经生成并保存，不需要再单独确认一次，但仍需确认保存。”；本轮前同一失败已经存在。移动文件没有修改验证规则或断言。

Agent全量当前4项失败均来自本轮未修改的`CandidateEngineTest`：`v2ToolLoopUsesReferencesAndRequestsExactApproval`、`missingCandidateReferenceIsDeniedBeforeValidApproval`、`systemValidationDenialResumesCheckpointBeforeValidApproval`、`confirmedWriteResumesWithFormalReceiptWithoutRepeatingApproval`。当前提示词的沟通规则提到`expectedVersion`，与该测试`doesNotContain("candidateId", "expectedVersion")`的文本断言冲突；未修改并行提示词或降低断言来宣称通过。该问题与本次临时目录和Python移动分别记录。

没有验证真实模型、外部MCP、Tavily/E2B；没有物理输入法、真机、原生壳或屏幕阅读器验收。没有提交、推送、合并或部署；本次仅回收自己创建的隔离服务，不触碰日常库、已有容器/卷、用户附件或其他`.agentscope`目录。

## 证据

- 本轮前快照、移动清单、删除清单、红绿/全量日志和产物清理核对：服务端`.local/script-tidy-20261115/`。
- Agent真实HTTP：`.local/agent-tests/795297630760/report.json`。
- 真实设置页浏览器：`.local/agent-tests/e0a0d7834395/tool-service-browser-report.json`及`screenshots/tool-service-real-{light,dark,narrow}.png`。
- 生成目录已删除，删除前内容只保留不可逆摘要；没有把这些测试日志重新移到另一处长期保存。

## 后续修复

上述4项提示词断言冲突与1项MySQL校验失败已另行修复；原失败记录保留为当时证据。新的红绿与全仓回归结果见[修复记录](2026-11-15-agent-validation-fixes.md)。
