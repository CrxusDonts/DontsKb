package com.donts.backend.agent.infrastructure.persistence.task;

import com.donts.backend.agent.application.conversation.dto.ConversationPromptCacheUsage;

/**
 * 聚合会话内已结算模型请求输入与缓存命中统计的 MyBatis 只读投影行。
 *
 * @param settledRequests 纳入统计的已结算请求数
 * @param inputTokens 已结算请求输入 token 总和
 * @param cachedTokens 已结算请求缓存命中 token 总和
 * @param latestInputTokens 最近一次已结算请求的输入 token，可为空
 * @param latestCachedTokens 最近一次已结算请求的缓存命中 token，可为空
 */
public record PromptCacheUsageRow(
    int settledRequests,
    long inputTokens,
    long cachedTokens,
    Long latestInputTokens,
    Long latestCachedTokens) {
  public ConversationPromptCacheUsage toView() {
    if (settledRequests <= 0 || inputTokens <= 0L) {
      return null;
    }
    long safeCached = Math.min(inputTokens, Math.max(0L, cachedTokens));
    Long safeLatestInput =
        latestInputTokens != null && latestInputTokens > 0L ? latestInputTokens : null;
    Long safeLatestCached =
        safeLatestInput == null || latestCachedTokens == null
            ? null
            : Math.min(safeLatestInput, Math.max(0L, latestCachedTokens));
    return ConversationPromptCacheUsage.builder()
        .inputTokens(inputTokens)
        .cachedTokens(safeCached)
        .settledRequests(settledRequests)
        .latestInputTokens(safeLatestInput)
        .latestCachedTokens(safeLatestCached)
        .build();
  }
}
