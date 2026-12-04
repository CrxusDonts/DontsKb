package com.donts.backend.agent.infrastructure.persistence.conversation;

import com.donts.backend.agent.application.conversation.dto.ConversationCompactionRecord;
import java.time.Instant;
import lombok.Builder;

/**
 * {@code agent_conversation_compactions} 表的持久化行投影。
 *
 * @param id 压缩记录标识
 * @param conversationId 所属会话标识
 * @param ownerId 可信账号标识
 * @param operationId 客户端幂等操作标识
 * @param requestHash 规范化请求指纹
 * @param anchorTaskId 纳入本次压缩的最后一个终态任务标识，可为空
 * @param anchorCreatedAt 锚点对应的基准时间
 * @param compactedTurns 本次压缩涵盖的轮次数
 * @param sourceChars 压缩前源文本字符数
 * @param summaryChars 生成的摘要字符数
 * @param instruction 可选用户保留重点说明
 * @param summaryText 压缩生成的结构化交接摘要正文
 * @param messageId 关联的会话消息标识
 * @param createdAt 创建时刻
 */
@Builder(toBuilder = true)
public record ConversationCompactionRow(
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
   * 转换为应用层压缩领域记录。
   *
   * @return 不可变压缩领域记录
   */
  public ConversationCompactionRecord toRecord() {
    return ConversationCompactionRecord.builder()
        .id(id)
        .conversationId(conversationId)
        .ownerId(ownerId)
        .operationId(operationId)
        .requestHash(requestHash)
        .anchorTaskId(anchorTaskId)
        .anchorCreatedAt(anchorCreatedAt)
        .compactedTurns(compactedTurns)
        .sourceChars(sourceChars)
        .summaryChars(summaryChars)
        .instruction(instruction)
        .summaryText(summaryText)
        .messageId(messageId)
        .createdAt(createdAt)
        .build();
  }
}
