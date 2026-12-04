package com.donts.backend.agent.application.conversation.dto;

import java.time.Instant;
import lombok.Builder;

/**
 * 会话上下文压缩的持久化领域记录。
 *
 * @param id 压缩记录标识
 * @param conversationId 所属会话标识
 * @param ownerId 可信账号标识
 * @param operationId 幂等操作标识
 * @param requestHash 规范化请求指纹（用于核对同 operationId 重放一致性）
 * @param anchorTaskId 纳入压缩的最后一个终态任务标识，仅压缩分支历史时为 null
 * @param anchorCreatedAt 锚点对应的基准时间
 * @param compactedTurns 本次压缩涵盖的轮次数
 * @param sourceChars 压缩前源文本字符总数
 * @param summaryChars 摘要正文字符数
 * @param instruction 可选保留重点说明
 * @param summaryText 压缩生成的结构化交接摘要正文
 * @param messageId 关联的会话消息标识
 * @param createdAt 创建时刻
 */
@Builder(toBuilder = true)
public record ConversationCompactionRecord(
    String id,
    String conversationId,
    String ownerId,
    String operationId,
    String requestHash,
    String anchorTaskId,
    Instant anchorCreatedAt,
    int compactedTurns,
    int sourceChars,
    int summaryChars,
    String instruction,
    String summaryText,
    String messageId,
    Instant createdAt) {
  /**
   * 投影为面向客户端的公开压缩结果视图。
   *
   * @param sequence 会话最新或对应事件序号
   * @return 公开压缩结果视图
   */
  public ConversationCompactionView view(long sequence) {
    return ConversationCompactionView.builder()
        .id(id)
        .conversationId(conversationId)
        .messageId(messageId)
        .anchorTaskId(anchorTaskId)
        .compactedTurns(compactedTurns)
        .sourceChars(sourceChars)
        .summaryChars(summaryChars)
        .instruction(instruction)
        .summary(summaryText)
        .createdAt(createdAt)
        .sequence(sequence)
        .build();
  }
}
