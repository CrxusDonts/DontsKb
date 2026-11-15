# 思考事件与实时观察验收

对应[09-03 任务](../redesign/tasks/09-03-streaming.md)和[统一 Agent 计划任务 3](../superpowers/plans/2026-11-10-unified-agent.md)。

## 实现

- `AgentScopeEngine.consume` 接收 AgentScope 2.0.4 的 `ThinkingBlockDeltaEvent`，调用
  `TaskStore.thinking`，最终由 `MybatisTaskStore` 追加 `thinking_delta`。
  思考和回答共用 `EventPayload.text`，思考不写入 `partial_text` 或 `answer`，也不参与完成判定。
- V35 增加独立的任务思考字节预算，跨执行恢复累计；UTF-8 上限 65536 字节。
  导致超限的整段及后续思考被丢弃，任务仍继续。内部计数 65537 表示停止记录，不代表记录了额外字节。
  预算更新和事件追加在同一事务内，沿用会话锁和租约围栏。
- V35 先将历史 `kind_resolved` 事件改为 `activity`，保留序号、时间与载荷，再更新类型约束。
- `ConversationEvents.append` 通过事务 `afterCommit` 通知，回滚不通知。
  `EventSignal` 用 `ConcurrentHashMap` 保存有观察者的会话，每会话一个通知版本与监视器；
  版本变化是合并许可，同一通知唤醒所有观察者，每个观察者独立消费版本，突发通知不形成无界队列。
- `AgentEventsController` 在读取积压之前注册观察者，发完积压后最多等待 15 秒。
  收到通知立即续读，等待超时发送心跳；等待受剩余连接时间限制，原 24 秒窗口不变。
  完成、超时、错误回调主动关闭订阅并唤醒等待，循环退出也通过 `try-with-resources` 注销；
  最后一位观察者离开时移除会话通道，观察容量在 `finally` 归还。

## 确定性与真实环境证据

`UnifiedHarnessTest.thinkingDeltasPrecedeAnswerAndNeverReachAnswerCallback` 用脚本模型依次产生两段思考与一段回答，
验证思考先于回答且回答回调和最终回答只含正文。新增断言在实现前失败，缺少两段 `thinking_delta`，实现后通过。

`EventSignalTest` 覆盖两个已进入定时等待的虚拟线程收到同一通知、读取积压与等待之间的通知保留、
突发合并、跨会话隔离、超时和重复关闭。时延阈值为 2 秒，完整快速测试中通知到等待者返回实测 **0.06075 ms**。

`UnifiedAgentIT` 使用本次 Testcontainers 专用 PostgreSQL 17.6、Redis 7.4.2、SeaweedFS 4.52，
启动真实 JAR 和回环合成 Chat Completions/SSE 模型服务，HTTP 监听随机端口。
模型被闩锁阻塞，观察者收到真实积压后才释放模型，随后断言 SSE 类型顺序、真实 JSON 文本载荷与数据库中思考/回答分离。
超限场景先记录恰好 65536 字节（中文及 ASCII），再发送四字节字符和短片段，确认后两段均不记录且任务完成。
迁移场景从 V32 升级到 V35，验证旧事件转为 `activity`、原载荷保留、新类型可写、旧类型被约束拒绝。

`AgentStreamingStoreIT` 使用另一组本次专用 PostgreSQL/Redis 和真实 Spring 事务，验证：
事务未提交时不唤醒；回滚不留事件、不耗预算、不通知；提交后立即可续读；停止后的迟到租约不能写思考事件。
测试只清理自己创建的中间件与进程。

## 实际命令与结果

- `./mvnw -pl agent -am test`：414 项通过，0 失败、0 错误、0 跳过。
- `./mvnw -pl backend-app -am test`：558 项通过，0 失败、0 错误、0 跳过。
- `./mvnw -pl backend-app -am verify -Pintegration -Dit.test=UnifiedAgentIT,AgentStreamingStoreIT -Dtest=NoTests -Dsurefire.failIfNoSpecifiedTests=false`：7 项真实集成用例通过。该命令单独选择集成用例；快速测试由上述两条命令独立运行。
- `python3 scripts/check_docs.py`、`git diff --check`：通过。

最近一次真实 HTTP 运行中，从释放脚本模型到 SSE 观察者收到回答，普通思考为 **93.396 ms**，
超限思考为 **70.320 ms**。该数值包含合成协议、模型适配、数据库提交和网络读取，属于本机观测值，不是生产 SLA。

## 边界

本次模型为确定性回环协议夹具，没有调用真实模型或外部服务。进程内通知只服务当前实例，数据库仍是事件事实与重连依据。
未变更前端，未重启 8080，未合并、推送或部署。
