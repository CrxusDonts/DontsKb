package com.donts.backend.agent.application.conversation.dto;

/**
 * 手动触发会话上下文压缩的应用命令。
 *
 * @param operationId 客户端幂等操作标识（UUID）
 * @param instruction 可选保留重点说明（不超过 500 字符），未填写时为 null
 */
public record CompactConversationCommand(String operationId, String instruction) {}
