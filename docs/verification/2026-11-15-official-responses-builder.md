# 使用官方 Responses Builder（2026-11-15）

按用户确认，删除自定义模型HTTP注入，直接使用固定AgentScope2.0.4公开`OpenAIResponsesChatModel.builder()`。没有新增框架、依赖、迁移或HTTP契约；客户端无需改动，生产开关不变。

删除ControlledResponsesModel、ResponsesProvider、CancellableModelHttpClient、ResponsesUsageCompatibility和agentModelTransport Bean；AgentModelFactory不再持有传输、DNS固定、Call集合或自有关闭生命周期。保留StatelessResponsesModel的无状态/完整参数约束、模型版本、任务计量和业务权限。

传输、日志、重定向、代理及取消交给官方实现；不保留替代自定义注入或兼容路径。停止仍沿框架取消；不再保证额外的响应头前Call取消。原usage兼容器省略不完整供应商usage的行为也删除，不把历史真实模型报告当作新链路验收。

## 测试变化

先新增`usesOfficialPublicBuilder`，实跑失败：实际delegate为ResponsesProvider，期望为精确官方OpenAIResponsesChatModel。修改装配后通过，并验证原生结构化输出能力。

保留本地真实HTTP的增量摘要/工具片段、完整上下文、工具回放、超时取消、终止/错误处理、计量、个人配置owner和冻结版本测试。删除仅针对已取消要求的重定向拒绝、强制SDK日志、响应头前独立Call取消和DNS固定测试。

usage夹具不再测试应用省略缺失cache_write_tokens的兼容行为，改为提供官方适配器支持的完整usage；个人版本夹具补齐该字段，未改变owner/版本/凭据断言。这不证明缺字段的真实供应商可用。

## 实际证据

服务端`.local/official-responses-20261115/`保存命令输出：red.log为目标断言失败；green.log为构造迁移遗漏的编译失败；green-2.log为仍依赖旧usage兼容夹具的1项错误；green-3.log为21项定向测试通过。编译失败不计行为红。

```sh
./mvnw -q -pl agent -am -Dspotless.check.skip=true -Dtest=AgentModelFactoryTest#usesOfficialPublicBuilder -Dsurefire.failIfNoSpecifiedTests=false test
./mvnw -q -pl agent -am -Dspotless.check.skip=true -Dtest='AgentModelFactoryTest,PersonalModelFactoryTest,ResponsesNativeStreamingTest,NativeResponsesModelTest' -Dsurefire.failIfNoSpecifiedTests=false test
./mvnw verify
./mvnw verify -Dspotless.check.skip=true
python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb --scenario agent --skip-jdbc --skip-browser
python3 scripts/check_docs.py
git diff --check
```

完整`verify`被并行MeteredModel方法引用的1处Spotless格式阻挡；不覆盖该修改。本轮触碰7个Java文件已定向格式化。只跳过Spotless后重跑完整verify，Checkstyle和测试照常执行：BUILD SUCCESS，905项测试、0失败/错误、33项条件跳过；实际执行872项。没有排除测试。`verify-format-skip.log`保存本轮完整输出。

隔离验收退出0，证据`.local/agent-tests/d9088ac8ed76/`：[结果](2026-11-15-official-responses-builder/report.json)。使用新JAR、专用PG/Redis/S3与合成provider，实际完成知识搜索→新建提案→确认→正式文章/回执；latch阻止模型结束时，真实认证SSE已收到摘要与准备动作，工具仅在完整参数后执行一次；另覆盖原生内容、语义纠正、回执幂等、owner隔离及执行详情。明确跳过浏览器与JDBC专项测试，未将旧验收计入本轮结果。

文档链接检查166文件、0断链，`git diff --check`退出0；OpenAPI无差异。构建产物已核对不含四个删除的实现类，没有残留编译类被打包。客户端没有本次代码改动。

未连接真实模型、外部MCP或E2B；未读写环境文件、改账号数据、重启日常实例、提交、推送或部署。并行的MeteredModel方法引用变更保留，不归为本次实现。
