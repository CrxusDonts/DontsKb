# 上下文什么时候会压缩

[文档](../README.md) / [个人 Agent](../internal-agent.md) / 上下文

输入框旁的表盘显示当前模型窗口的占用。长任务可能在执行途中自动生成摘要，你也可以在一段对话结束后输入 `/compact 保留源码链接、事件顺序和待验证的假设`。这两种操作各有自己的保存位置。

| | 任务内自动压缩 | 手动压缩会话 |
| --- | --- | --- |
| 触发 | 模型请求前估算超出阈值，或上游在可见输出前拒绝超长请求 | 会话空闲、有新历史，用户提交 `/compact` |
| 改动范围 | 当前任务的 AgentScope 上下文与断点 | 此后取历史时使用的会话摘要和锚点 |
| 在哪里看 | 执行时间线中的 `context_compaction` | 对话中的 `system/compaction_summary` 分隔条 |
| 原始会话 | 保留 | 保留，可向上翻阅 |

## 读懂窗口表盘

[ModelContextWindowPolicy](../../backend/agent/src/main/java/com/donts/backend/agent/application/model/ModelContextWindowPolicy.java) 先取模型档案显式设置的 `contextWindowTokens`。发送前预检还会参考 SDK 提供的正数窗口。其余情况依次查[内嵌目录](../../backend/agent/src/main/resources/agent-models/context-windows.json)、模型族，再回退到 500,000 tokens。部署端有更低限制时，在档案中显式填写。

`meterMaxTokens` 是生效的硬窗口。主动压缩用的是扣除预留输出和工具定义后的有效窗口。

```text
有效输入窗口 = 硬窗口 − 预留输出 − 工具定义估算
主动压缩阈值 = floor(有效输入窗口 × 80%)
尾部保留预算 = min(24,000, floor(有效输入窗口 × 20%))
```

例如硬窗口 128,000，预留输出 16,000，工具定义约 2,000，主动阈值就是 88,000。会话表盘计算触发线时没有本次调用的工具定义，按 0 估算。执行时再计入实际工具，触发点可能比表盘提示得早。

[ConversationContextUsageCalculator](../../backend/agent/src/main/java/com/donts/backend/agent/application/conversation/ConversationContextUsageCalculator.java) 组织快照和事件中的 `contextUsage`。最近一次主模型调用有完整输入用量时，可按实际输入校准。估算的当前占用、历次调用累计消耗和提示词缓存命中率是三个指标。压缩摘要本身也会调用模型。

## 自动压缩如何保留最近的操作

1. **先限制工具返回量。** [BoundedToolOutput](../../backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/context/BoundedToolOutput.java) 按 UTF-8 字节数切片。常规读取默认 16 KiB，`read_ref` 与 `web_fetch` 的材料片段上限为 32 KiB。`execute` 的长输出保留开头 4 KiB 和结尾 12 KiB。需要更多内容时按具体工具提供的偏移或材料引用续读。
2. **决定在哪一轮切开。** [ContextCompactionMiddleware](../../backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/context/ContextCompactionMiddleware.java) 在 `onReasoning` 检查输入。[切分器](../../backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/context/ContextCompactionPlanner.java) 单独保留系统消息，把助手发起的工具调用和紧随的全部结果放在一起。主动压缩至少保留最近两组，旧内容至少两组才尝试摘要。
3. **生成交接摘要。** 用当前模型、共享并发门禁和父任务预算总结早期内容，保留目标、已核实结论、材料标识、文件路径、操作回执和待办。自动摘要单次限时 90 秒，输出上限 8,192 tokens。成功后将摘要和最近的完整轮次写回任务上下文。
4. **处理图片。** 常规路径尽量沿用已有前缀。内联图片超过 16 张时会成批缩回最近 4 张，摘要切分时也限制尾部图片。旧图在模型输入中变成占位文本，原附件仍保留。
5. **处理上游拒绝。** 如果本次请求尚未返回可见内容就报告超窗，允许一次应急压缩重试。此时至少保留最后一组。已经开始展示的回答不会因这个策略被整段重播。

## 手动压缩为何需要空闲会话

客户端提交 `POST /api/v1/agent/conversations/{id}/compactions`，附带 `operationId` 和可选的 `instruction`（最多 500 个 Unicode 码点）。[ConversationCompactionService](../../backend/agent/src/main/java/com/donts/backend/agent/application/conversation/ConversationCompactionService.java) 分三步工作。

1. 在短事务内锁定会话，检查账号、设备会话和重复请求。仍有活动任务会返回 `409`，没有可压缩的新历史会返回 `400`。
2. 释放锁，用会话绑定模型总结上次锚点之后的已结束任务和分支历史。摘要最多 8,000 字符。相同操作 ID 的在途请求合并处理。
3. 提交前复查会话状态与取消标记。若期间有人发起新任务，旧摘要不能直接覆盖新进度。成功后同时保存 `agent_conversation_compactions` 与系统消息，并通过会话事件更新表盘。

下次执行时，[ConversationHistory](../../backend/agent/src/main/java/com/donts/backend/agent/application/conversation/ConversationHistory.java) 从最近的锚点读取摘要，再拼接此后的轮次。工作集里的引用仍可用。如需逐字引用旧文，可让 Agent 再读一次原材料。
