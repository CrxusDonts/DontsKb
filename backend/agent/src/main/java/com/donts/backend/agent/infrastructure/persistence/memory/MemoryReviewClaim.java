package com.donts.backend.agent.infrastructure.persistence.memory;

/**
 * 队列单次领取令牌。重领或结束后旧令牌失效。
 *
 * @param claimToken 本次租约的唯一令牌
 * @param messageId 原话标识
 * @param ownerId 来源账号
 */
public record MemoryReviewClaim(String ownerId, String messageId, String claimToken) {}
