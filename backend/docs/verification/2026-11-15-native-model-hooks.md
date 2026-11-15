# 原生模型钩子与接入层检查（2026-11-15）

后续按用户要求，本文当时保留的StatelessResponsesModel也已删除；最新运行状态见[直接官方模型](2026-11-15-direct-official-model.md)。下文为该切片当时的结果。

按用户确认删除MeteredModel，并检查AgentScope接入中同类自定义封装。保留当前工作树此前的官方Builder改动；不提交、推送、部署或重启日常服务。

## 已实施

- 删除MeteredModel。TaskExecutionMiddleware使用正式2.0.4的MiddlewareBase.onModelCall，在调用next前检查活动状态、预留产品PG预算；每次订阅单独执行，预算/授权失败不进入provider。
- 一并删除PersonalMemoryModel。原生模型钩子读取当前用户已确认记忆，再通过ModelCallInput传入临时messages；PersonalMemoryContext只组织请求数据，不实现Model或转发框架能力。输入原对象和框架历史不变，下一请求重读撤销/更正。
- AgentScopeEngine直接使用工厂模型，不再叠加计量和记忆模型。历史CompletionReviewer的直接请求在自身调用处预留业务预算与准备记忆，避免漏计或重复计数；未增加旧协议/新引擎兼容路径。
- 删除的MeteredModel原来还检查异常终止；这项固定版协议校验合并到已有StatelessResponsesModel，不再维护第二层Model。模型预算、记忆和调度没有留在该适配器。
- 更新运行说明与编码规范：优先原生模型钩子，仅对有固定版复现证据的协议差异保留模型适配。公开HTTP、迁移、客户端和生产开关均未改动。

## 同类检查结果

| 接入点 | 结论及依据 |
| --- | --- |
| MeteredModel | 已删除；原生onModelCall足够承接业务预算 |
| PersonalMemoryModel | 同类多余的Model装饰器，已改为原生输入钩子 |
| StatelessResponsesModel | 保留唯一协议适配；固定2.0.4的工具累加器会对坏JSON保留默认参数，普通ThinkingBlock不可重放，原始终止状态还需映射；缺终止/截断不能误报完成。有对应确定性回归，不另造执行循环 |
| FencedAgentStateStore | 保留：给原生JDBC Store接产品owner、run/fencing和失效拒绝，框架不知道产品租约 |
| BoundedMcpClientWrapper / ExplicitCatalogMcpTransport | 保留：固定版初始化会隐式全量发现，需显式有界目录与资源关闭；已有本地SDK网络测试，不是普通模型装饰 |
| PersonalMemoryWorkspace | 保留：原生MemoryGetTool读取产品PG投影的SPI，避免把个人记忆放进宿主文件 |
| PlanFilesystem / ResearchPlanMode | 保留：持久计划投影与只读研究模式，对齐原生Plan管理器，不授予写权限 |
| E2B适配与FencedSandbox | 保留：产品按需生命周期、归档、业务回执与租约；本轮未修改或声称重新完成真实E2B验收 |

以上为接入层代码及固定发布源码核对，不是对整个仓库所有自定义类的完整审计。

## 红→绿与验证

日志在`.local/native-model-hooks-20261115/`。red.log实际4项断言失败：原生钩子未计数、未拒绝撤销、未拒绝耗尽预算，以及没有外层Model时异常终止被接受。修复后green.log同4项通过。

memory-red.log为遗漏一个全限定构造调用导致的编译失败，不计行为红；修复fixture后memory-red-2.log实际1项失败：临时输入没有记忆。随后迁入原生输入钩子。integration-green-2.log暴露协议探针没有工具目录与一个缺owner的测试fixture，已保持ACL在acting边界、补齐fixture身份；不以编译/环境错误冒充复现。

integration-green-3.log定向61项通过，0失败/错误/跳过。测试保留长多行记忆、更正/撤销、输入不可变、模型能力、原生参数早到、完成复核和断点恢复断言；计数/停止断言迁至原生钩子，未为已删除的包装器保留空壳。随后仅清理旧测试中不再使用的计数变量，再执行最后完整回归。

```sh
./mvnw -q -pl agent -am -Dspotless.check.skip=true -Dtest='TaskModelCallTest,ModelBoundaryTest,PersonalMemoryTest,PersonalMemoryAuditTest,NativeResponsesModelTest,AgentModelFactoryTest,PersonalModelFactoryTest,ResponsesNativeStreamingTest,CompletionReviewerTest,UnifiedHarnessTest,ApprovalResumptionAuditTest' -Dsurefire.failIfNoSpecifiedTests=false test
./mvnw verify
python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb --scenario agent --skip-jdbc --skip-browser
python3 scripts/check_docs.py
git diff --check
```

最后完整verify-final.log为BUILD SUCCESS：908项测试、0失败/错误、33条件跳过，即875项实际执行通过；Checkstyle/Spotless/打包均执行，没有测试排除或格式跳过。前一轮verify.log也通过，统计不累加。格式化限定为本次触碰Java文件。

隔离验收退出0，目录`.local/agent-tests/2164c85f4f5a/`，使用本轮新JAR、专用PG/Redis/S3和合成provider。实际验证检索→新建提案（确认前无正式文章）→确认→精确正文及正式回执；阻止上游终止时已从真实认证SSE收到摘要/准备动作，工具最终只执行一次；另验证原生/语义候选纠正、回执幂等、owner隔离、执行详情。见[HTTP结果](2026-11-15-native-model-hooks/report.json)和[构建汇总](2026-11-15-native-model-hooks/verification-results.json)。

本轮显式跳过浏览器和JDBC专项测试，HTTP仍实际连接本轮专用数据库，不继承之前38项JDBC结果。真实模型、外部MCP、E2B、物理输入法、原生壳及屏幕阅读器未验收。无UI变更，不宣称本轮浏览器验证。

文档检查167文件、0断链；原审查的已删MemoryModel链接改为历史源码归档，避免误指当前实现。两仓库diff检查通过，公开OpenAPI无差异；产物核对不含MeteredModel/PersonalMemoryModel以及前一轮删除的四个传输实现。客户端同期其他设计文档保留，未覆盖或归为本次修改。
