# Agent 分包、职责与注释整理

[文档导航](../README.md) · [计划](../superpowers/plans/2026-11-08-agent-code-organization.md) · [编码规范](../coding-conventions.md)

## 检查与实际改动

基于另一聊天完成审批、外部派发失败分类及大正文证据修复后释放的源码整理，保留其修复与回归测试。整理前有107个生产Java文件，DTO、端口、持久化和框架适配大量平铺；存在通配符、全限定引用、322处var、缺失字段/record参数说明及无大括号分支。

-
层内按task、conversation、material、approval、capture、mcp、memory、model归属，迁移101个类型的包与调用方引用，其中一个未使用的CompletionCheck随后删除；不保留旧包兼容壳。
- TaskSubmission通过私有构造和规范化工厂封装完整准入输入，TaskKind包含稳定code/desc；仍先身份/输入校验与幂等回放，再检查模型和读取材料。
- MaterialContentReader集中私有内容加载、字节/SHA-256验证及UTF-16分页；材料稳定ID、上传、租约写回和阅读记录继续由原用例协调。
- CompletionReviewer整体负责证据组织、无工具模型复核、超时/停止与结果解析，使用同一个计费模型；Engine保留审批恢复、事件推进、复核落库和一次补交决策。
- ConversationEvents统一三处事件追加，以MANDATORY加入原业务事务；任务/审批状态、序号与载荷共同回滚，不新增事件总线或单独事务。
- 补齐生产字段的多行Javadoc、record组件说明和关键流程阶段注释；控制块加大括号，源代码使用显式类型与导入。凭据DTO的toString脱敏，公开JSON形状保持。
- 添加Agent附加Checkstyle门禁与ArchUnit功能分包约束；公共质量检查保留。Agent额外明确计入switch分支内部控制点，复杂度上限20；不用会跳过整个switch内部条件的选项。CI收集新增的模块规范报告。

## 复核边界

独立交叉复核确认27处事件调用参数及七个Mapper的122个字符串与整理前一致；SQL、状态编码、owner/会话、预算、租约fencing、幂等顺序和正式回执绑定未改变。MCP传输仍保留真实派发回调、逐次授权、同源限制、DNS绑定、字节预算和真实取消。私有遍历/HTTP订阅辅助类型保持嵌套。

复核纠正了几处过度承诺的注释：SSE的24秒是观察轮询窗口；有效游标直接续读，只有无效游标要求快照；MCP请求限制同协议/主机/端口，而不是精确endpoint路径。材料证据仍按已记录阅读终点选择整页，末页可能包含终点后尾段，这是既有行为，本轮未修改阅读协议或完成证据算法，不把它描述成严格裁剪的已读前缀。

## 当前验证

本轮实际结果如下，全部基于整理后的源码。先前另一聊天的079b9582f933仅作修复基线，不计为本轮重跑。

| 检查                                 | 实际结果                                                                         |
|--------------------------------------|----------------------------------------------------------------------------------|
| 定向快速测试及架构/契约              | 23组50项，失败/错误/跳过均0；BUILD SUCCESS                                       |
| Agent持久化、MCP、材料与外部操作适配 | 四组33项（19+3+1+10），失败/错误/跳过均0                                         |
| 隔离HTTP                             | 18组检查通过，包含大正文确认完成、过期确认精确重放与派发前预算拒绝               |
| 真实Web浏览器                        | 17组检查通过，浏览器errors为空；使用合成模型和MCP协议服务                        |
| 模块规范门禁                         | 七类反例均被拒绝，正确示例通过；最终111个生产文件无缓存重新扫描，0项告警         |
| 最终Maven validate                   | 全部八模块的公共质量、Agent附加规范和格式门禁通过；2026-11-08T01:51:33+08:00结束 |
| Python脚本测试                       | 28项通过                                                                         |
| 文档与差异                           | 87份Markdown本地链接0断链；两仓git diff --check通过                              |

实际命令：

```sh
./mvnw -B -ntp -pl agent,backend-app -am test -Dtest=ResearchPolicyTest,Harness204Test,ModelBoundaryTest,McpTransportTest,PersonalMemoryTest,TaskPolicyTest,McpActionHarnessTest,McpSecurityTest,ResearchHarnessTest,LargeEditCompletionTest,HistoryWindowTest,McpActionPolicyTest,MaterialBudgetTest,CaptureConfirmReplayTest,ExternalActionWorkerTest,ExternalActionBudgetTest,EditHarnessTest,FrameworkResumeTest,OpenApiContractTest,ModuleTopologyTest,ArchitectureTest,CaptureAgentApiTest,IdempotentAssetUploadTest -Dsurefire.failIfNoSpecifiedTests=false
python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb
./mvnw -B -ntp -pl agent,backend-app -am validate
python3 -m unittest discover -s scripts/tests
python3 scripts/check_docs.py
```

快速测试前执行过reactor clean，避免移动后Agent旧包的class残留。首次测试编译发现保留的框架装配类漏导入，已修正后重新通过；临时门禁配置的版本属性不匹配也已按本机13.5.0
API修正，没有跳过规范检查。最后仅展开既有类型/方法Javadoc并统一格式，未再改可执行逻辑，另外执行最终validate及无缓存扫描。

隔离证据：`.local/agent-tests/9271ce391ac2/`中的`report.json`、`http-report.json`、`browser-report.json`及截图。日志：
`/tmp/donts-agent-organization-fast.log`、`/tmp/donts-agent-organization-acceptance.log`、
`/tmp/donts-agent-organization-validate-final.log`、`/tmp/donts-agent-gate-{negative,fresh,final}.log`
。测试统计只采用本次选定类和此次四份Agent Failsafe报告，不汇总target中其他聊天或旧轮次的报告。

本轮不修改公开HTTP契约、数据库迁移、生产能力开关或客户端行为；不提交、推送或部署。真实模型、真实外部MCP、物理输入法、真机和原生壳不由合成协议服务验收代替。
