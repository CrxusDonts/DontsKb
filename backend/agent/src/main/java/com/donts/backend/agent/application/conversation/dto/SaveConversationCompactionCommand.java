package com.donts.backend.agent.application.conversation.dto;

import java.time.Instant;
import lombok.Builder;

/**
 * 原子提交会话压缩记录、系统边界消息与 SSE 事件的持久化命令。
 *
 * @param id 新建压缩记录标识（UUID）
 * @param messageId 新建系统边界消息标识（UUID）
 * @param conversationId 所属会话标识
 * @param ownerId 可信账号标识
 * @param operationId 幂等操作标识
 * @param requestHash 规范化请求指纹
 * @param anchorTaskId 纳入压缩的最后终态任务标识，可为 null
 * @param anchorCreatedAt 锚点时间
 * @param compactedTurns 本次压缩涵盖的轮次数
 * @param sourceChars 压缩前源文本字符总数
 * @param summaryChars 摘要字符数
 * @param instruction 可选保留重点说明
 * @param summaryText 压缩生成的结构化交接摘要正文
 * @param contextUsage 压缩提交后服务端权威计算的最新会话上下文占用，随 SSE 压缩事件一并推送，可为 null
 */
@Builder(toBuilder = true)
public record SaveConversationCompactionCommand(
    String id,
    String messageId,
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
    ConversationContextUsage contextUsage) {}
