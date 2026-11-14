# 删除模型协议包装，直接使用官方模型（2026-11-15）

按用户明确要求删除StatelessResponsesModel，不另建同类封装。保留全部既有未提交工作和索引状态，不提交、推送、部署或重启日常服务。

## 实现

- AgentModelFactory直接返回精确类型OpenAIResponsesChatModel，使用公开Builder与已有生成选项。store=false、摘要偏好、模型/Key版本仍由原配置提供。
- 删除StatelessResponsesModel、IncompleteModelOutputException及Worker中的专属分支；删除只验证已取消包装规则的三个测试类。不再有自定义Model实现，也没有把参数白名单、JSON重解析、推理过滤、finishReason翻译、通用异常重抛迁入其他层。
- 预算、活动租约、临时记忆继续使用已接入的原生onModelCall；正式业务授权、不可变提案、回执与fencing不变。
- 原生AgentResultEvent仍不等于产品任务完成：只在现有AgentScopeEngine最终结果接收处读取官方openai.response.status，明确非completed则拒绝完成。没有改写模型或事件，没有新增生产异常/包装类。
- 当前运行、依赖、架构和编码规范已同步；旧审查的删除源码链接保留为历史归档。公开HTTP、迁移、前端和生产开关不变。

## 先红后改与原生行为

证据根目录`.local/direct-official-model-20261115/`。

1. red.log：将工厂契约改为直接返回官方精确类型，实际1项失败，返回的仍是StatelessResponsesModel；删除后通过。
2. direct.log：28项中1项错误，旧测试仅有普通ThinkingBlock的工具历史被官方mapper拒绝。没有添加过滤器修复。
3. 新原生回放测试分别覆盖summary-only与encrypted_content。使用真实本地HTTP、官方模型和原生ReasoningContext累加历史；前者期望官方encrypted_content异常且第二次请求未派发，后者实际发出第二轮并保留原生reasoning/function_call/function_call_output。此前直接平铺原始块的fixture不能代表框架累加，已改用真实原生累加器。
4. native-summary-only.log：隔离JAR真实流程确实失败，任务blocked/model_execution_failed，目录`.local/agent-tests/958a8cfdf01a/`。该失败保留，不以另一fixture冒充它已经修好。
5. native-encrypted-agent.log：显式encrypted fixture的完整检索→提案→用户确认→正式文章/回执通过，目录`.local/agent-tests/82a3fbba30d7/`。
6. native-encrypted-all.log：原生将incomplete输出也发为AgentResult，原有产品blocked断言超时，目录`.local/agent-tests/acbef5ad5ad7/`。再补NativeTaskResultTest：task-result-red.log为2项中1失败，明确不完整结果原先被接收；随后仅在最终任务完成边界判断官方元数据。

完整原生测试不再要求completed被翻译为stop/tool_calls，也不要求SDK异常变成无cause的通用异常；保留原生超时/取消与实际请求次数断言。原生加密推理可以带摘要重放，不再强制过滤其文本。没有静默降级、依赖升级或供应商重试。

## 合成服务的两种明确模式

`scripts/test_agent.py`新增`--reasoning-fixture summary-only|encrypted`，默认仍为summary-only，保留原失败输入；encrypted在终止事件明确提供合成reasoning.encrypted_content。它是可识别的测试占位，不是真实模型加密数据。专门Python测试确保两种fixture不被静默混用。

这两个模式验证的是固定版本支持边界，不能据encrypted模式通过宣称summary-only也可用。实际供应商若没有可重放的encrypted_content，2.0.4依然可能在带工具的下一轮失败；本轮按要求没有为它加包装或过滤，也未变更固定依赖版本。

## 命令与最终验证

```sh
./mvnw -q -pl agent -am -Dspotless.check.skip=true -Dtest=AgentModelFactoryTest#usesOfficialPublicBuilder -Dsurefire.failIfNoSpecifiedTests=false test
./mvnw -q -pl agent -am -Dspotless.check.skip=true -Dtest=NativeTaskResultTest -Dsurefire.failIfNoSpecifiedTests=false test
python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb --scenario agent --skip-jdbc --skip-browser
python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb --scenario agent --skip-jdbc --skip-browser --reasoning-fixture encrypted
python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb --reasoning-fixture encrypted
python3 -m unittest discover -s scripts/tests
python3 scripts/check_docs.py
git diff --check
```

最后完整入口实际退出0，使用当前正式JAR、专用PostgreSQL/Redis/S3、合成模型/MCP和真实浏览器；未跳过Spotless、Checkstyle、unit或JDBC，没有测试排除。完整profile日志`.local/agent-tests/55920aecb5d9/jdbc-acceptance.log`为BUILD SUCCESS，897项unit（33条件跳过，实际执行864项）、39项实际JDBC全部通过，0失败/错误。TaskResult红测试在该完整回归中转绿。早期verify.log/verify-2.log保留的fixture失败不作为最终绿灯；原生历史现在由原生累加器构造，而非平铺每个流片段。

浏览器完成桌面/移动浅深色、长回答滚动/固定composer、排队/引导/停止、审批/冲突/未知核实、记忆更正撤销、MCP授权撤销与错误恢复；page-error列表为空。[完整流程报告](2026-11-15-direct-official-model/report.json)、[浏览器报告](2026-11-15-direct-official-model/browser-report.json)、[验证汇总](2026-11-15-direct-official-model/verification-results.json)记录具体范围。

截图已保留并目视复核移动原生流式状态：[桌面准备进度](2026-11-15-direct-official-model/native-stream-light.png)、[移动深色](2026-11-15-direct-official-model/native-stream-dark.png)、[审批未知核实](2026-11-15-direct-official-model/approval-unknown-mobile-dark.png)、[错误恢复](2026-11-15-direct-official-model/mobile-error.png)。

服务端文档检查168文件、0断链，两仓库git diff --check通过，OpenAPI无差异。最终JAR已核对不含StatelessResponsesModel、IncompleteModelOutputException及前两轮删除的六个模型/传输实现。当前生产目录没有应用类实现Model或继承模型实现。没有修改客户端同期设计文档或索引状态。验收日志保留SDK取消导致的本地TCP reset及既有测试警告，不宣称无告警。

Python工具测试50项通过。真实模型、实际外部MCP/E2B、物理输入法、真机软键盘、原生壳和屏幕阅读器没有验收；合成provider经过真实HTTP不等于真实模型验收。
