package com.donts.backend.agent.application.conversation.dto;

import lombok.Builder;

/**
 * 服务端基于已结算模型请求聚合的真实 Prompt 缓存命中遥测视图。
 *
 * @param inputTokens 会话全部已结算请求（input_tokens > 0）的输入 token 总和
 * @param cachedTokens 上述同一批已结算请求的缓存命中 token 总和（<= inputTokens）
 * @param settledRequests 纳入统计的已结算模型请求数（>= 1）
 * @param latestInputTokens 最近一次已结算请求的输入 token，可为空
 * @param latestCachedTokens 最近一次已结算请求的缓存命中 token，可为空
 */
@Builder(toBuilder = true)
public record ConversationPromptCacheUsage(
    long inputTokens,
    long cachedTokens,
    int settledRequests,
    Long latestInputTokens,
    Long latestCachedTokens) {}
