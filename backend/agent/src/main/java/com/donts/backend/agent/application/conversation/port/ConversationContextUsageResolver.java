package com.donts.backend.agent.application.conversation.port;

import com.donts.backend.agent.application.conversation.dto.ConversationContextUsage;
import com.donts.backend.agent.application.task.dto.TaskView;
import java.util.List;

/**
 * 供持久化与事件发布边界在事务内按需计算实时会话上下文占用的只读端口。
 */
public interface ConversationContextUsageResolver {
  /**
   * 基于已知会话任务切片与可选实测输入 token 计算最新权威 {@link ConversationContextUsage}。
   *
   * @param ownerId 可信账号标识
   * @param conversationId 会话标识
   * @param tasks 会话任务列表（可为轻量单表投影）
   * @param activeTaskId 当前活跃任务标识，任务已终结时可为空
   * @param settledInputTokens 刚刚结算的真实输入 token 数，非模型结算路径可为空
   * @return 最新权威上下文占用视图，无法计算时返回 null
   */
  ConversationContextUsage resolve(
      String ownerId,
      String conversationId,
      List<TaskView> tasks,
      String activeTaskId,
      Integer settledInputTokens);
}
