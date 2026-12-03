package com.donts.backend.agent.application.task.port;

import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.dto.StreamDeltaBatch;
import com.donts.backend.agent.application.task.dto.StreamMessagePage;

/**
 * 任务流式输出、思考片段、消息闭合及有界分页回读的单一职责持久化端口。
 */
public interface TaskStreamStore {
  /**
   * 按批序号幂等写入一批有序文本与思考增量片段，并同事务追加对应流事件。
   *
   * @param lease 当前运行租约
   * @param batch 有序增量批次
   */
  void appendDeltas(RunLease lease, StreamDeltaBatch batch);

  /**
   * 向当前未闭合流消息追加单段正文增量。
   *
   * @param lease 当前运行租约
   * @param text 新增正文文本片段
   */
  void delta(RunLease lease, String text);

  /**
   * 在单任务思考字节上限内追加模型思考片段。
   *
   * @param lease 当前运行租约
   * @param text 新增思考文本片段
   */
  void thinking(RunLease lease, String text);

  /**
   * 闭合先前未完成回答流并通知前端重新开始回答输出。
   *
   * @param lease 当前运行租约
   */
  void retryAnswer(RunLease lease);

  /** 撤回本轮仍打开的无效候选答复，并通知订阅者移除该消息。 */
  void discardAnswer(RunLease lease);

  /**
   * 仅闭合当前租约下仍处于打开状态的流式消息（幂等，无打开消息时静默返回）。
   *
   * @param lease 当前运行租约
   */
  void closeOpenStream(RunLease lease);

  /**
   * 按固定会话快照游标分页读取任务已闭合的历史流消息。
   *
   * @param ownerId 可信账号标识
   * @param taskId 任务标识
   * @param cursor 上一页返回的不透明游标
   * @return 有界流消息分页结果
   */
  StreamMessagePage messagePage(String ownerId, String taskId, String cursor);
}
