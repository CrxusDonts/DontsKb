# Pi Agent 的工具调用循环

[DontsApp](../../README.md) / [文档](../README.md) / 源码阅读示例

为什么只提了一个问题，却收到了两次 `turn_end`？

假设我们在 Pi 外面写了一层服务，把 Agent 事件转成 SSE。用户问「请求为什么超时」，页面上能看到模型请求读取日志，随后就显示「已完成」。日志工具明明返回了堆栈，诊断建议去哪了？

**先查消费端在哪里退出循环。** 在 [Pi 的 `runLoop`](https://github.com/earendil-works/pi/blob/main/packages/agent/src/agent-loop.ts) 里，一次运行可以包含多轮模型调用。第一个 `turn_end` 到来时，模型甚至可能还没看过工具结果。

## 把事件转成 SSE

`turn_end` 表示本轮结束。收到 `agent_end` 后，再判断任务成败。

下面是消费端的控制流示意。假设 `events` 提供一次运行的事件，转发和记录分别由应用处理。

```ts
for await (const event of events) {
  forwardToClient(event)
  if (event.type === "turn_end") recordTurn(event)
  if (event.type === "agent_end") break
}
```

注意最后一行只停止读取。Pi 在模型出错或被中止时也会发出 `agent_end`。如果直接在这里写入 `completed`，用户点了停止也可能被算作成功。检查终止原因和业务交付后，才能决定该怎样收尾。[参见模型异常与中止分支](https://github.com/earendil-works/pi/blob/main/packages/agent/src/agent-loop.ts#L232-L246)

## 两次请求，一次运行

下面是一条简化的正常路径。日志工具是示例中提供的只读工具，假定调用成功、没有要求提前停止，也没有新的用户指令。

```mermaid
sequenceDiagram
    participant M as 模型
    participant A as Agent Loop
    participant T as 日志工具
    A->>M: ① 分析请求超时
    M-->>A: 请求读取日志
    A->>T: read
    T-->>A: 返回堆栈
    Note over A: 追加工具结果，发出 turn_end
    A->>M: ② 带上工具结果
    M-->>A: 给出诊断建议
    Note over A: 发出 turn_end
    Note over A: 没有后续工作，发出 agent_end
```

把断点放到第一次发出 `turn_end` 的位置，分别看两份数据。助手消息里的工具调用表达了模型**想读什么**。工具结果里才有**实际读到了什么**。执行器把结果写回上下文，下一轮推理才能使用它。此时切断 SSE，客户端就会漏掉下面那条诊断建议。

## 谁决定继续推理

读 [工具执行与结果回填](https://github.com/earendil-works/pi/blob/main/packages/agent/src/agent-loop.ts#L248-L285) 时，可以沿三个变量往下跟。

| 观察点 | 在这个例子里发生了什么 |
| --- | --- |
| `currentContext.messages` | 日志工具返回的结果已追加到消息列表，下一次请求能使用这段堆栈。 |
| `hasMoreToolCalls` | 工具批次没有要求终止，内层循环可以继续。这个变量为真时，本批工具可能已经全跑完了。 |
| `pendingMessages` | 执行期间如果收到补充指令，也可能进入下一轮。 |

还有两处容易漏看。宿主提供的 `finishTurn` 钩子可以显式决定结束或继续。内层循环自然退出后，外层还会检查排队的 follow-up 消息。所以即使这一轮没有工具调用，也不能据此断言整个运行已结束。[参见外层循环的退出条件](https://github.com/earendil-works/pi/blob/main/packages/agent/src/agent-loop.ts#L274-L305)

## 事件和业务状态

给事件消费者写回归测试时，我会先覆盖这三条路径。

| 输入 | 要验证的结果 |
| --- | --- |
| 第一轮读日志，第二轮回答 | 第一个 `turn_end` 后仍在订阅，最终答复只展示一次。 |
| 模型被中止，随后收到 `agent_end` | 停止消费，保留中止原因，避免把它算作成功。 |
| 浏览器断线，服务端仍在执行 | 连接清理与取消任务分开处理。重连后按服务端记录恢复进度。 |

最后一条取决于服务端如何设计。以 DontsApp 为例，Java 后端使用 AgentScope。客户端先取会话快照，再从 `sequence` 续订 SSE。写文章还要等提案确认和保存回执。即使前端已经显示一段流式回答，文章也可能仍停在原来的修订。

可以继续对照 [DontsApp 的事件协议](../agent-runtime.md#公开-http-api-与-sse-事件协议)、[任务交付检查](../../backend/agent/src/main/java/com/donts/backend/agent/application/execution/TaskDelivery.java)和[改稿后的恢复路径](../internal-agent.md#为什么点完确认还能接着聊)。
