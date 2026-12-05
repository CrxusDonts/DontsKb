package com.donts.backend.agent.application.task.port;

import com.donts.backend.agent.application.conversation.dto.ConversationPromptCacheUsage;
import com.donts.backend.agent.application.task.dto.ExecutionBudgetRemaining;
import com.donts.backend.agent.application.task.dto.RunLease;

/**
 * 任务执行预算（活跃时间、模型请求、输出 token、工具调用）的单一职责持久化端口。
 */
public interface TaskBudgetStore {
  /**
   * 在租约围栏内查询当前预算周期的剩余活跃时间与剩余模型请求次数。
   *
   * @param lease 当前运行租约
   * @return 剩余预算视图
   */
  ExecutionBudgetRemaining remaining(RunLease lease);

  /**
   * 以纯只读查询核验租约活跃性并返回剩余预算（严禁悲观行锁），供后台守护通道高频轮询。
   *
   * @param lease 当前运行租约
   * @return 剩余预算视图
   */
  default ExecutionBudgetRemaining remainingReadOnly(RunLease lease) {
    return remaining(lease);
  }

  /** 在租约围栏内检查当前预算能否预留完整的输出额度。 */
  boolean canReserveOutputTokens(RunLease lease, int maxOutput);

  /**
   * 按幂等操作标识预留一次模型请求及最大输出 token 预算，并闭合先前的流式消息。
   *
   * @param lease 当前运行租约
   * @param operationId 模型请求幂等标识
   * @param maxOutput 本次请求预留的最大输出 token 数
   */
  void reserveModel(RunLease lease, String operationId, int maxOutput);

  /** 子模型使用同一父预算，但不切换父模型流消息或当前动作。 */
  void reserveDelegatedModel(RunLease lease, String operationId, int maxOutput);

  /**
   * 使用模型实际返回的完整用量结算原预留记录；未知或非法用量不得调用覆盖。
   *
   * @param lease 当前运行租约
   * @param operationId 模型请求幂等标识
   * @param inputTokens 实际输入 token 数
   * @param outputTokens 实际输出 token 数
   * @param cachedTokens 命中缓存的输入 token 数
   */
  void settleModel(
      RunLease lease, String operationId, int inputTokens, int outputTokens, int cachedTokens);

  /**
   * 结算子任务或任务内压缩等派生模型调用的真实用量，不刷新父会话的主上下文占用计量表。
   *
   * @param lease 当前运行租约
   * @param operationId 模型请求幂等标识
   * @param inputTokens 实际输入 token 数
   * @param outputTokens 实际输出 token 数
   * @param cachedTokens 命中缓存的输入 token 数
   */
  default void settleDelegatedModel(
      RunLease lease, String operationId, int inputTokens, int outputTokens, int cachedTokens) {
    settleModel(lease, operationId, inputTokens, outputTokens, cachedTokens);
  }

  /**
   * 为一次工具调用校验参数摘要并按规则预留工具预算；恢复已批准的同调用不重复扣费。
   *
   * @param lease 当前运行租约
   * @param toolName 精确工具名称
   * @param callId 工具调用标识
   * @param inputHash 规范化参数的 SHA-256 摘要
   * @param ask 是否属于需要用户批准或回复的工具
   * @param trustedRecovery 是否处于受信任断点恢复回放路径
   */
  void reserveTool(
      RunLease lease,
      String toolName,
      String callId,
      String inputHash,
      boolean ask,
      boolean trustedRecovery);

  /**
   * 聚合指定会话全部已结算且有效输入 token 为正的模型请求 Prompt 缓存命中统计；无有效已结算请求时返回 null。
   *
   * @param ownerId 可信账号标识
   * @param conversationId 会话标识
   * @return 缓存命中统计视图，尚无有效请求时为 null
   */
  default ConversationPromptCacheUsage promptCacheUsage(String ownerId, String conversationId) {
    return null;
  }
}
