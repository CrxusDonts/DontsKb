package com.donts.backend.agent.interfaces.http.conversation.dto;

import com.donts.backend.agent.application.conversation.dto.ForkAnchor;

/**
 * 客户端提交稳定锚点与重试操作标识，历史正文由服务端读取。
 *
 * @param operationId 客户端生成的 UUID 重试标识
 * @param anchor 来源会话内的文字位置
 */
public record ForkConversationRequest(String operationId, ForkAnchor anchor) {}
