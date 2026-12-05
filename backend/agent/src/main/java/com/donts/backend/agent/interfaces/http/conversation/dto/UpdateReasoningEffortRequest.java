package com.donts.backend.agent.interfaces.http.conversation.dto;

/**
 * 切换或清除会话级思考强度覆盖的 HTTP 请求体。
 *
 * @param reasoningEffort 目标思考强度编码（none | minimal | low | medium | high | xhigh | max），null 表示清除覆盖并跟随模型默认
 */
public record UpdateReasoningEffortRequest(String reasoningEffort) {}
