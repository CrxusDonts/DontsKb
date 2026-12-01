package com.donts.backend.agent.interfaces.http.conversation.dto;

/**
 * 会话手动改名请求。
 *
 * @param title 用户提交的标题
 */
public record RenameConversationRequest(String title) {}
