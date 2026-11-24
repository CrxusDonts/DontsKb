package com.donts.backend.agent.application.conversation.dto;

/**
 * 独立会话答复（如状态查询或澄清）在调用模型时记录的用量与耗时元数据。
 *
 * @param modelId 本次回答使用的模型标识，纯快照答复时为 null
 * @param inputTokens 输入 token 数，未知时为 null
 * @param outputTokens 输出 token 数，未知时为 null
 * @param cachedTokens 命中缓存的输入 token 数，未知时为 null
 * @param latencyMillis 本次答复总耗时（毫秒），未统计时为 null
 */
public record MessageUsageView(
    String modelId,
    Integer inputTokens,
    Integer outputTokens,
    Integer cachedTokens,
    Long latencyMillis) {}
