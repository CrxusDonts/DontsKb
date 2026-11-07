package com.donts.backend.agent.interfaces.http.conversation.dto;

/**
 * 创建会话的幂等输入。
 *
 * @param operationId 客户端生成的 UUID 操作标识，重试复用原值
 */
public record CreateConversationRequest(String operationId) {}
