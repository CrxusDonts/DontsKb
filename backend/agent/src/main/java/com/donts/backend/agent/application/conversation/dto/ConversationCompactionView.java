package com.donts.backend.agent.application.conversation.dto;

import java.time.Instant;
import lombok.Builder;

/**
 * 手动会话级上下文压缩的公开响应视图，与 OpenAPI {@code AgentConversationCompaction} 严格一致。
 *
 * @param id 压缩记录稳定标识（UUID）
 * @param conversationId 所属会话标识（UUID）
 * @param messageId 对应写入的 {@code system/compaction_summary} 会话消息标识（UUID）
 * @param anchorTaskId 纳入本次压缩的最后一个终态任务标识；仅压缩分支历史时为 null
 * @param compactedTurns 本次压缩涵盖的对话轮次数（至少为 1）
 * @param sourceChars 压缩前参与汇总的源文本字符数（非负）
 * @param summaryChars 生成的交接摘要字符数（至少为 1）
 * @param instruction 用户可选填写的保留重点说明，未填写时为 null
 * @param summary 生成的结构化 Markdown 交接摘要正文
 * @param createdAt 压缩记录提交时刻（UTC ISO 8601）
 * @param sequence 对应边界消息事件的单调递增会话序号（至少为 1）
 */
@Builder(toBuilder = true)
public record ConversationCompactionView(
    String id,
    String conversationId,
    String messageId,
    String anchorTaskId,
    int compactedTurns,
    int sourceChars,
    int summaryChars,
    String instruction,
    String summary,
    Instant createdAt,
    long sequence) {}
