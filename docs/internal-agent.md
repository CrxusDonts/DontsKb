# 个人 Agent

[项目首页](../README.md) / [文档](README.md) / 个人 Agent

打开一篇关于 Pi Agent 的源码笔记，在右侧问「收到 `turn_end` 就能把任务标成完成吗？」。核对源码后，再说「把笔记里那句判断改准确，保留下面的时序图」。前一个问题读完材料就能回答，第二条消息还会触发编辑、审阅和保存。两者使用同一个任务入口。

## 第一次使用

1. **部署者准备密钥。** 后端需要稳定的 `BACKEND_AGENT_CREDENTIAL_MASTER_KEY` 才能保存服务商凭据。它是 32 个随机字节的 Base64 编码，须单独保管、备份，重启时沿用。详见[本地配置](../backend/docs/development.md#个人-agent-本地联调)。
2. **选择模型。** 在「设置 → 模型服务」添加 OpenAI Responses 或 Google Gemini 服务商，建立对话模型档案，选作默认模型。向量模型、联网搜索和代码沙箱均可稍后配置。
3. **先试一次只读任务。** 在 Agent 输入框用 `@` 选择一篇已保存的文章，发送「用三句话总结这篇文章，列出你用到的原文」。也可以在桌面编辑器里选中文字，点「问 Agent」。
4. **再试一次局部编辑。** 保持默认审批，指定段落和改写要求。看到改动预览后，可确认或拒绝。若只想听建议，在指令里写明「只给建议，先不要改文章」。

## 一次改稿经过哪些代码

假设你正编辑[《Pi Agent 的工具调用循环》](examples/pi-agent-loop.md)，文章已经保存到第 7 版。你在 [Pi 的 runLoop](https://github.com/earendil-works/pi/blob/main/packages/agent/src/agent-loop.ts) 中发现，工具结果写回上下文、一轮结束后，仍有可能继续请求模型。现在请 DontsKb 修正笔记中的判断。下图展示这次改稿的一种可能顺序。

![一次编辑的请求、提案、确认和保存回执](assets/agent-sequence.svg)

### 一条消息可以触发多次模型调用

[Web 发送逻辑](../apps/web/src/features/personal-agent/runtime/use-agent-task-actions.ts)和 [Flutter 发送逻辑](../apps/flutter_client/lib/features/agent/agent_task_requests.dart)给请求附上 `operationId`。[ConversationMessageService](../backend/agent/src/main/java/com/donts/backend/agent/application/conversation/ConversationMessageService.java) 检查重复提交，在一个事务里记录用户消息并创建任务。此时客户端收到的成功响应只说明请求已经受理。

[AgentWorker](../backend/agent/src/main/java/com/donts/backend/agent/infrastructure/execution/task/AgentWorker.java) 领取任务，[TaskRunner](../backend/agent/src/main/java/com/donts/backend/agent/application/execution/TaskRunner.java) 加载本次输入。通用任务交给 [AgentScopeEngine](../backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/AgentScopeEngine.java)。从收集卡片整理成文、替换文章图表等带有固定工作流的请求另有专门执行器。

[HarnessFactory](../backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/HarnessFactory.java) 把[主提示词](../backend/agent/src/main/resources/agent-prompts/personal-agent-v3.md)、模型、工具和状态存储交给 AgentScope 的 `HarnessAgent`。模型收到本轮目标、可见历史、引用材料与可用工具的参数说明。每次调用工具，后端把结果加入上下文，模型据此决定继续操作还是回答。[LeaseStream](../backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/LeaseStream.java) 负责消费框架事件，外层引擎还要处理暂停、输出截断和交付检查。

### 模型怎样准确找到一段文字

如果只给出标题，模型可以先用 `search` 找出候选文章。拿到文档 ID 后，`read_doc` 能读 Markdown、大纲或单个块。大纲给出修订号、块 ID 和摘录，长段落可再按块读取。模型只会看到请求中装入的内容和工具返回的数据。

例如修正「待验证的假设」中的一句话，模型可以给 `edit_doc` 传入下面的参数。两个 ID 是示意值。

```json
{
  "documentId": "11111111-1111-4111-8111-111111111111",
  "baseRevision": 7,
  "operations": [
    {
      "type": "replace_text",
      "blockId": "22222222-2222-4222-8222-222222222222",
      "oldText": "收到 turn_end，就可以把任务标记为完成。",
      "newText": "turn_end 表示本轮结束。收到 agent_end 后，再判断任务成败。"
    }
  ]
}
```

[DocumentAuthoringTools](../backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/contentedit/DocumentAuthoringTools.java) 定义参数和可用操作。[DocumentAuthoringService](../backend/agent/src/main/java/com/donts/backend/agent/application/content/DocumentAuthoringService.java) 读取当前账号的文章，检查第 7 版是否还有效，把操作编译成编辑计划，调用知识库的预览接口。找不到目标或匹配不唯一时，工具会把问题返回给模型。

### 为什么点完确认还能接着聊

默认模式下，后端固定候选内容并暂停工具调用。等待期间不用一直占着模型连接。

- **确认**时，[ProposalDecisions](../backend/agent/src/main/java/com/donts/backend/agent/application/approval/ProposalDecisions.java) 校验提案摘要、任务、会话与文章版本。仍是第 7 版时，知识库提交修改，后端在同一事务保存回执。普通任务重新入队，[ApprovalResumption](../backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/checkpoint/ApprovalResumption.java) 将回执配回原来的工具调用，模型据此继续回答。
- **拒绝**这份文章提案时，本次修改不会写入。原任务受阻，其他待审批提案也会失效。此前已经提交的操作会保留。
- **另一台设备先保存**时，旧提案与新修订冲突。先查看最新正文，再要求 Agent 基于新版重做。

最终，[TaskDelivery](../backend/agent/src/main/java/com/donts/backend/agent/application/execution/TaskDelivery.java) 根据已读材料、提案和已交付文件等记录核验结果。判断文章是否保存，应看操作回执与文章历史。模型回答的事实和措辞仍需要你审阅。

## 哪些事需要我决定

| 情形 | 默认审批 | Bypass 免审批 |
| --- | --- | --- |
| 读取有权访问的文章、搜索、生成回答 | 直接执行 | 直接执行 |
| 新建或修改文章、整理收集卡片、已授权的 MCP 写操作 | 展示提案，等你决定 | 可自动批准，保留提案与回执 |
| 发布博客、创建对外分享链接 | 必须确认 | 必须确认 |
| 助手提问、首次接入或扩大 MCP 授权 | 等你回复或授权 | 等你回复或授权 |
| 文档修订冲突、外部写入结果未知 | 停下核对 | 停下核对 |

审批模式随任务提交时的设置固定。中途切换会影响之后提交的任务。Bypass 自动修改已有文章时，可在对话里的检查点查看差异、恢复改前版本。恢复同样会检查当前修订。

审批控制的是这些工具的写入。记忆归并、创建定时计划等有独立规则。要查看或撤销一条偏好，进入「设置 → Agent」。要暂停计划，进入 Agent 的「定时任务」。

## 为什么能接着上次的工作

- **当前对话**保留近期问答、已读内容和工作对象。指令里的「上一版」可以指向有版本的产物。要换个方向，可以从某条消息另开对话。
- **长任务**会限制单次工具输出，接近窗口上限时自动摘要。空闲时输入 `/compact` 可手动整理旧对话，原始聊天记录仍可查看。详见[上下文压缩](designs/agent-context-compaction.md)。
- **跨会话**可按需找回过去的任务，也可以保存长期偏好。想复用一套写作方法，可将流程写成 `SKILL.md`，在输入框用 `/` 选用。详见[记忆与技能](designs/agent-layered-memory.md)。

## 数据会发到哪里

文章、任务和会话由你的后端保存。普通写作无需配置模型。启用外部能力前，请先确认手头的内容适合交给对应服务。

| 能力 | 哪些数据可能离开部署环境 |
| --- | --- |
| 对话模型与向量模型 | 发给模型的指令、历史、偏好、工具结果和相关正文或图片。后台标题生成、记忆归并、收集摘要与博客资料建议也可能调用模型。启用语义检索后还会对相关记忆与历史任务生成向量。 |
| 出站代理 | 启用代理的请求会经过部署者配置的中继服务，可能包含服务商密钥与请求正文。请确认代理的管理者与数据处理方式。 |
| 联网与 MCP | Tavily 收到搜索词或待提取的网址。连接的 MCP 服务收到调用参数，授权范围在「设置 → 连接与授权」管理。 |
| E2B | 运行脚本所需的文件、材料、技能文件和命令会进入远端沙箱。沙箱内的公网访问是独立选项。 |
| 运行追踪 | 部署方启用 Langfuse 后，追踪可包含任务输入、工具信息与输出。详见[后端配置](../backend/docs/agent-runtime.md)。 |

继续阅读 [客户端交互](agent-frontend.md) · [图解前后端协议](agent-protocol.md) · [HTTP 与 SSE 速查](agent-runtime.md) · [后端执行机制](../backend/docs/agent-runtime.md) · [外部 Agent 使用 CLI](cli.md)
