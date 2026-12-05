package com.donts.backend.agent.application.task.dto;

import lombok.Builder;

/**
 * 当前预算轮次的额度扣减和实际尝试；未知 usage 的输出继续计入预留。
 * @param cachedTokens cachedTokens 的值
 * @param activeMillis 当前预算轮次主动执行毫秒数
 * @param inputTokens inputTokens 的值
 * @param latestInputTokens 当前预算轮次最近一次已结算模型请求的实际输入 token 数，可为空
 * @param modelAttempts modelAttempts 的值
 * @param modelCharges modelCharges 的值
 * @param outputTokensReserved outputTokensReserved 的值
 * @param outputTokensUsed outputTokensUsed 的值
 * @param outputUsageUnknownAttempts outputUsageUnknownAttempts 的值
 * @param toolAttempts toolAttempts 的值
 * @param toolCharges toolCharges 的值
 */
@Builder(toBuilder = true)
public record ExecutionUsageView(
    long modelCharges,
    long modelAttempts,
    long toolCharges,
    long toolAttempts,
    long outputTokensUsed,
    long outputTokensReserved,
    long outputUsageUnknownAttempts,
    Long inputTokens,
    Long cachedTokens,
    Long activeMillis,
    Long latestInputTokens) {}
