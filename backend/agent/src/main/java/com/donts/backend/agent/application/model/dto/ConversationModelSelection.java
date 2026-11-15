package com.donts.backend.agent.application.model.dto;

/**
 * 会话模型选择及其并发修订。
 *
 * @param revision 选择修订
 * @param selection 确认选择，未选择时为空
 */
public record ConversationModelSelection(
    long revision,
    @com.fasterxml.jackson.annotation.JsonInclude(
            com.fasterxml.jackson.annotation.JsonInclude.Include.ALWAYS)
        ModelSelection selection) {}
