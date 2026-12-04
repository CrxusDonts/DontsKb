package com.donts.backend.agent.interfaces.http.conversation.dto;

/**
 * 手动触发会话上下文压缩的 HTTP 请求体。
 *
 * @param operationId 客户端幂等操作标识（UUID，必填）
 * @param instruction 可选保留重点说明（不超过 500 字符），如「保留架构与接口决策」
 */
public record CompactConversationRequest(String operationId, String instruction) {}
