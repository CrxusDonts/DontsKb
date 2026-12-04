package com.donts.backend.agent.application.conversation.dto;

import java.time.Instant;
import lombok.Builder;

/**
 * 会话最近一次已提交上下文压缩的摘要指标视图。
 *
 * @param compactedAt 最近一次压缩提交时刻（UTC ISO 8601）
 * @param compactedTurns 本次压缩涵盖的对话轮次数
 * @param sourceChars 压缩前参与汇总的源文本字符数
 * @param summaryChars 生成的交接摘要字符数
 * @param savedTokensEstimate 估算释放的 token 数量（非负）
 */
@Builder
public record ConversationLastCompactionView(
    Instant compactedAt,
    int compactedTurns,
    int sourceChars,
    int summaryChars,
    int savedTokensEstimate) {}
