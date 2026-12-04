package com.donts.backend.agent.application.conversation.dto;

import com.donts.backend.agent.domain.task.model.ConversationExchange;
import java.time.Instant;
import java.util.List;

/**
 * 从上次压缩锚点之后提取出的待压缩对话切片与并发核对锚点。
 *
 * @param priorSummary 前序已生效的压缩摘要（本会话上次压缩或分支继承），不存在时为 null
 * @param exchanges 上次压缩点之后新增的全部可压缩对话轮次
 * @param anchorTaskId 本次压缩对应的最后一个终态任务标识；仅压缩分支历史时为 null
 * @param anchorCreatedAt 本次压缩锚点对应的基准时间
 * @param latestTerminalTaskId 当前会话全部终态任务中的最后一个任务标识，无终态任务时为 null
 */
public record CompactableHistory(
    String priorSummary,
    List<ConversationExchange> exchanges,
    String anchorTaskId,
    Instant anchorCreatedAt,
    String latestTerminalTaskId) {
  public CompactableHistory {
    exchanges = exchanges == null ? List.of() : List.copyOf(exchanges);
  }
}
