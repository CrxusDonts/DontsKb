# 一次 Agent 改稿，前后端怎样配合

[文档](README.md) / [个人 Agent](internal-agent.md) / 通信协议　·　[接口速查](agent-runtime.md#核心接口速查)　·　[完整报文](examples/agent-edit.json)

你在电脑上请 Agent 修改一篇文章，合上电脑，过了几分钟在手机上点「确认」。文章已经保存，聊天窗口却还显示「排队中」。这是哪里出了问题？

**这两件事可以同时成立。** 文章由知识库保存，任务还要带着保存回执继续运行，才能回答你。要看懂这套协议，先分清三种结果。

| 想知道什么 | 看哪里 | 在这个例子里 |
| --- | --- | --- |
| 要求发出去了吗？ | 发送响应的 `data.resolution` 和 `data.task.id` | `task_created`，后台已接单 |
| 文章真的改了吗？ | 确认响应的 `data.status` 和 `data.receipt.revision` | `applied`，保存为第 8 版 |
| Agent 做完了吗？ | 最新任务的 `status` | 从 `queued` 回到 `running`，最后才是 `completed` |

## 先看一条完整路径

接着 [Pi Agent 的源码笔记](examples/pi-agent-loop.md)，我们请 DontsApp 修正第 7 版里的一句话。这次只生成一份文档提案，使用默认审批。图里把电脑和手机合在同一列，每台设备各自订阅会话。

![客户端取快照、订阅 SSE、发送消息。后台任务暂停等待审批，保存后重新入队，随后返回回答和完成状态。](assets/agent-protocol.svg)

**HTTP 提交操作，SSE 传递变化，快照回答「现在是什么样」。** 发送、确认、取消都需要各自的回执，适合单独发 HTTP 请求。后台进度只需要从服务端推向客户端，用一条会话级 SSE 连接就能观察多轮任务。

执行进度保存在数据库里。关闭标签页会断开这台设备的观察连接，后台任务仍可运行。另一台设备只要拿到当前快照，就能接手审阅。

图中只画了一种到达顺序，省略了工具进度、心跳和连接轮换。HTTP 响应和 SSE 走不同连接，前端可能先看到事件，稍后才拿到发送回执。

## 第一步，发送一条消息

打开已有会话时，客户端先请求 `GET /conversations/{id}/snapshot`。假设快照的 `sequence` 是 40，接着订阅 `GET /conversations/{id}/events?after=40`。两次请求之间如果产生了第 41 条事件，订阅仍能读到它。下文的路径都省略了 `/api/v1/agent` 前缀。

现在向 `POST /conversations/{id}/messages` 发送这条消息。

<!-- openapi POST /api/v1/agent/conversations/{id}/messages -->
```json
{
  "operationId": "00000000-0000-4000-8000-000000000011",
  "action": "new_task",
  "content": "请修正《Pi Agent 的工具调用循环》里关于 turn_end 的假设，保留时序图。",
  "expectedApprovalMode": "default"
}
```

服务端在同一个事务里保存用户消息、创建排队任务并关联两者。事务提交后唤醒 Worker。用报文中 UUID 的末两位来认这几个对象。

| 对象 | 这次的标识 | 用来回答什么 |
| --- | --- | --- |
| 会话 Conversation | `conversationId` 尾号 01 | 这条消息属于哪段对话？事件序号只在这段对话里比较。 |
| 消息 Message | `userMessage.id` 尾号 02 | 用户发了什么？发送回执和 SSE 都能带回同一条消息。 |
| 任务 Task | `task.id` 尾号 03 | 谁在执行？审批前后仍是这个任务，可能多次请求模型。 |
| 事件 Event | `sequence` 从 41 开始 | 自上次同步以来发生了哪些变化？一条消息能引出多条事件。 |

这里还有一个客户端自己生成的 `operationId`，尾号 11。发送超时、结果未知时，用原操作号和原请求内容重试。改了内容再发属于新操作。同一操作号复用不同请求会发生冲突。

<details>
<summary>为什么 HTTP 和 SSE 都回了消息，页面上却只有一条？</summary>

假设第 41 条 `message` 先到，前端可以先显示用户说的话。此时消息里的 `linkedTaskId` 可能还为空。第 42 条 `task` 通过 `triggerMessageId` 指回消息，HTTP 回执也会带回已关联的消息和任务。

Web 按消息 ID 补全关联，按任务 ID 合并任务。如果 SSE 已经把任务推进到 `running`，迟到的 `queued` 回执不会覆盖它。HTTP 响应里的 `sequence = 42` 也不能证明本机已经消费完前两条事件。见 [mergeMessageReceipt](../apps/web/src/features/personal-agent/runtime/task-stream-reconcile.ts)。

</details>

## 第二步，在手机上确认修改

Worker 领取任务后，Agent 读文章、定位段落，生成一份 `document_edit` 提案。此时任务状态是 `waiting_confirmation`，提案状态是 `pending`，文章仍是第 7 版。后台释放执行租约，等待用户决定。

手机打开会话，从快照里看到待确认任务，按提案 ID 调用 `GET /proposals/{id}` 读差异。点确认时，向 `POST /proposals/{id}/confirm` 提交一个**新的操作号**，并原样带回这份提案的 `digest`。

<!-- openapi POST /api/v1/agent/proposals/{id}/confirm -->
```json
{
  "operationId": "00000000-0000-4000-8000-000000000012",
  "digest": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
}
```

`digest` 标识你看过的候选改动，`baseRevision` 标识它基于哪一版原文。摘要由服务端提供，客户端不需要重算。下表中的两种结果都可能通过 HTTP 200 返回。

| 确认时的原文 | 提案结果 | 任务接下来怎样 |
| --- | --- | --- |
| 仍是第 7 版 | `applied`，回执中的 `revision` 为 8 | 最后一项审批已解决，原任务重新排队，下一次执行读回执继续回答 |
| 另一台设备先保存了第 8 版 | `conflicted`，旧提案没有写入 | `blocked`，原因是 `revision_conflict`。要重新读新版再改 |

如果确认请求发出后断网，用**尾号 12 的确认操作号** 调 `GET /operations/{operationId}` 核实结果。发送消息的 11 查不到这次确认。写入回执里的 `receipt.operationId` 可以是另一个 ID，它来自知识库的编辑操作。

## 第三步，把事件拼成一轮回答

回到电脑上看这次执行。下面的序号与[示例 JSON](examples/agent-edit.json)一一对应。示例只保留讲解需要的事件，真实会话还会穿插工具进度、用量或标题更新。

| 序号 | `kind` | 客户端如何处理 |
| --- | --- | --- |
| 41 → 42 | `message` → `task` | 显示用户消息，关联排队任务 03 |
| 43 → 44 | `task` → `approval` | 任务开始执行，随后展示提案 04，等待决定 |
| 45 | `approval` | 提案变成 `applied`，文章已保存。任务回到 `queued`，等待继续回答 |
| 46 | `task` | 同一任务再次进入 `running` |
| 47 → 48 | `message_delta` | 两段文字属于同一条流式消息 05，按顺序追加 |
| 49 | `message_closed` | 消息 05 不再追加文字，任务仍为 `running` |
| 50 | `result` | **这次的任务状态是 `completed`。** 显示最终回答 |

第 45 条的回执足以展示“已保存第 8 版”。第 50 条才表示整个任务完成。客户端始终按 `payload.task.status` 更新任务，回放旧版本发出的 `result + queued` 时也遵循这一点。

<details>
<summary>展开第 47 条 SSE 原始帧，看看一小段文字怎样到达前端</summary>

```text
id:47
event:message_delta
data:{"schemaVersion":2,"eventId":"00000000-0000-4000-8000-000000000047","conversationId":"00000000-0000-4000-8000-000000000001","taskId":"00000000-0000-4000-8000-000000000003","sequence":47,"occurredAt":"2026-12-12T02:00:14Z","kind":"message_delta","payload":{"messageId":"00000000-0000-4000-8000-000000000005","text":"已保存第 8 版，"}}

```

一帧以空行结束。外层 `id` 是会话事件序号，里面的 `eventId` 是事件 UUID。`payload.messageId` 指向正在增长的回答片段，和用户输入的消息 02 分开。

服务端把正文增量写入流式消息记录，同时写入事件。前端用相同的 `messageId` 追加第 48 条的「时序图保持不变。」。正常收到 `message_closed` 后，这段文字移入已结束的消息列表。如果 `payload.discarded = true`，则撤掉这段候选文字。思考摘要走独立的 `thinking_delta`，不拼进回答正文。

</details>

### 读文章失败后，怎么知道重试是否成功

打开任务的 `execution-items`，按时间顺序看每次工具调用。下面摘出一次隔离验收中的三个字段。第一次读取找不到可访问的文档，第二次读取成功，之后才执行编辑。

```json
[
  { "name": "read_doc", "status": "failed", "errorCode": "not_found" },
  { "name": "read_doc", "status": "completed" },
  { "name": "edit_doc", "status": "completed" }
]
```

原生工具通过[框架元数据](../backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/NativeToolFailure.java)声明错误码和是否需要修正输入。[时间线](../backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/trace/ToolExecutionTrace.java)按工具终态记录结果，普通失败没有专用码时记为 `tool_returned_error`。即使文件正文里有 `{"status":"needs_correction"}`，一次成功的读取仍然是 `completed`。客户端按执行项状态展示过程，按正式回执判断写入是否生效。

## 换条路径，任务会停在哪里

图里的七个状态都属于 **Task**。沿着琥珀色箭头走一次，就能看到刚才的任务为什么经过两次排队。图中以普通对话任务为例，收集整理和文章改图等固定工作流确认后可以直接完成。

![任务状态机。排队后执行，可能完成、受阻、等待审批或进入停止中。确认后重新排队，受阻任务符合条件时可恢复，停止收尾后已取消。](assets/agent-task-states.svg)

- **补充要求**。对允许引导的任务发送 `steer`，推进目标修订 `goalRevision`，作废旧的待审提案。执行中可以先保持 `running`，旧执行收尾发现目标变化时重新排队。等待确认时补充则直接重新排队。文章的 `baseRevision` 与这个数字无关。
- **拒绝或过期**。本例的文章提案被拒绝、过期或发生版本冲突后，任务受阻。先前已提交的其他修改会保留。能否继续以 `canResume` 为准，允许时发 `resume` 开启新预算轮次。
- **主动停止**。运行中的任务先进入 `stopping`，后台收尾后变为 `cancelled`。排队、待确认和受阻任务在允许取消时可直接取消。修改最近一条消息重新运行会产生新的任务 ID，旧任务通过 `supersededByTaskId` 指向它。

任务的可选字段 `modelName` 来自该任务绑定的模型版本。切换默认模型后，历史任务仍显示原模型。字段缺失时省略，不能用当前设置推断。

收到 `cancelled` 后这轮已结束。`blocked` 且 `blocker=execution_stopped` 时也显示已停止，能否继续由 `canResume` 决定。回答是否已经产生要看这轮可见的助手正文。仅有工具执行记录时还没有回答。文件和文章仍以各自的回执判断是否交付。

## 如果刚读到第 47 条就断线

手机和电脑各自记住已经应用到本机的序号。电脑只读到「已保存第 8 版，」时，手机可能已经看到了完整回答。重新连接时有两条安全路径。

1. **本机保留了截至第 47 条的完整状态。** 用 `after=47` 续订，从第 48 条开始追加。重复的 47 直接忽略。如果直接收到了 49，说明漏掉一段，停止拼接并重取快照。
2. **页面已刷新，或游标已失效。** 先取新快照。假如快照已经到 50，就直接显示完整结果，从 `after=50` 继续。不要把旧的半句再拼一次。

正常轮换连接可以沿用当前序号。Web 在观察异常后会重读快照，Flutter 在普通网络错误后可沿用现有状态重连。两个客户端遇到序号缺口、协议版本不支持或订阅返回 `409` 时都会重取快照。遇到 `401/403/404` 时停止重连，处理登录或访问权限。

<details>
<summary>心跳、错误帧与未来事件类型怎么处理？</summary>

- 订阅使用 Bearer 请求头。服务端空闲时约 15 秒发送 `heartbeat`，一条连接约 24 秒轮换。心跳里的 `sequence` 只报告游标，不消耗业务序号。
- 已建连后发生异常，服务端可能发送只有 `{"code":"agent_resync_required"}` 的 `error` 控制帧。此时重新同步。带完整事件信封的业务 `error` 则按任务状态和阻塞原因展示。
- 当前事件信封是 `schemaVersion: 2`。Web 和 Flutter 遇到未知 `kind` 或序号缺口时都重新取快照，不越过未理解的事件推进游标。传输层的 `heartbeat` 可跳过。新增事件要用同一份样例回放两端。

</details>

## 同一份调研，两种不同的要求

### 写回笔记，并交付报告

假设笔记现在是第 7 版。知道具体目标的客户端可以在创建任务时列出验收条件，即使用户原话没写文件名，服务端也能逐项核对。

<!-- openapi POST /api/v1/agent/conversations/{id}/messages -->
```json
{
  "operationId": "00000000-0000-4000-8000-000000000021",
  "action": "new_task",
  "content": "把 Pi Agent 的工具循环结论写回笔记，再给我一份可下载的报告。",
  "executionInputs": {
    "deliveries": [
      {
        "kind": "document_edit",
        "documentId": "00000000-0000-4000-8000-000000000007",
        "baseRevision": 7
      },
      { "kind": "output", "expectedPath": "pi-agent.md" }
    ]
  }
}
```

| 服务端查到的事实 | 用户能看到的结果 |
| --- | --- |
| 提案待确认 | 等待审批，笔记仍是第 7 版 |
| 修改回执匹配这篇笔记和基准版本，文件只在沙箱中 | 笔记已修改。报告尚未发布，不能宣称全部完成 |
| 工作区又收到 `outputs/pi-agent.md` 的正式发布记录 | 两项都有证据，回答通过核验后可以完成 |

`deliveries` 可省略，提供后每项都必须核验，最多 10 项。创建文章用 `{"kind":"document_create"}`。同一篇文章、同一规范化路径或重复的新建项会被拒绝。清单不增加工具或写权限。

普通聊天省略清单，服务端只根据实际操作记录成果。指定清单后，`steer` 不能替换清单。补充要求时，未变的目标保留 `deliveryId`，新修订可沿用匹配的已应用回执或正式发布记录，旧待审提案失效。改为只读会取消后续写入要求。详见[跨修订核验示例](superpowers/specs/2026-12-12-general-agent-design.md#怎样确认用户拿到了结果)。

### 先停下，只给评审意见

同一条消息可以同时传 `executionInputs.readOnly: true` 和 `executionInputs.inputAssetIds`。客户端仍发送上传接口返回的附件 ID。供模型读取的短句柄由服务端在任务内分配，客户端无需拼接。

新任务在输入框的「＋」里选「本次只读」，发送的 `executionInputs` 只需设置 `readOnly: true`。如果尾号 03 的任务已经在等审批，选择「补充并改为只读」，向同一个消息接口提交下面的请求。这里的目标修订号是任务的版本，与笔记的第 7 版无关。

<!-- openapi POST /api/v1/agent/conversations/{id}/messages -->
```json
{
  "operationId": "00000000-0000-4000-8000-000000000022",
  "action": "steer",
  "targetTaskId": "00000000-0000-4000-8000-000000000003",
  "expectedGoalRevision": 1,
  "content": "先停下，只给评审意见。",
  "executionInputs": { "readOnly": true }
}
```

等服务端快照中的 `task.readOnly` 为 `true`，再显示「任务只读」。收紧成功后，任务修订推进到 2，旧提案无法再获批。已生效的写入不会被撤销。有外部操作在途或目标修订已变化时，先刷新任务核实结果。另发一条新消息不会中断前面的任务。

## 对照报文与源码

[完整示例 JSON](examples/agent-edit.json) 中的 `snapshot`、`send`、`confirm` 和 `events` 是为了阅读而分组的样例。各组内分别放 HTTP 响应、请求与响应对、SSE 的 `data` 对象。ID、时间、摘要和文字均为构造数据。线上接口不会一次返回整份文件。

| 想验证的行为 | 实现位置 |
| --- | --- |
| 消息和任务怎样在同一事务受理 | [ConversationMessageService](../backend/agent/src/main/java/com/donts/backend/agent/application/conversation/ConversationMessageService.java) · [TaskAdmissionRepository](../backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/task/TaskAdmissionRepository.java) |
| 如何判断确认、冲突和恢复 | [ProposalDecisions](../backend/agent/src/main/java/com/donts/backend/agent/application/approval/ProposalDecisions.java) · [AgentTask](../backend/agent/src/main/java/com/donts/backend/agent/domain/task/model/AgentTask.java) |
| 回答如何落库、发给观察者 | [StreamMessageSupport](../backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/task/StreamMessageSupport.java) · [ConversationEvents](../backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/conversation/ConversationEvents.java) · [AgentEventsController](../backend/agent/src/main/java/com/donts/backend/agent/interfaces/http/conversation/AgentEventsController.java) |
| 两端如何合并事件 | [Web](../apps/web/src/features/personal-agent/runtime/task-stream.ts) · [Flutter](../apps/flutter_client/lib/features/agent/agent_snapshot_reducer.dart) · [示例回放测试](../apps/web/tests/unit/features/personal-agent/protocol-example.test.ts) · [Web 回归用例](../apps/web/tests/unit/features/personal-agent/task-stream.test.ts) |

[HTTP 与事件速查](agent-runtime.md#公开-http-api-与-sse-事件协议) · [服务端 OpenAPI](../backend/backend-app/src/main/resources/static/openapi.yaml) · [后台调度、租约与预算](../backend/docs/agent-runtime.md)
