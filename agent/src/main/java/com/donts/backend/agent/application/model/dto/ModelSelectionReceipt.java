package com.donts.backend.agent.application.model.dto;

/**
 * 选择变更的原输入指纹及回执。
 *
 * @param fingerprint 请求指纹
 * @param result 操作回执
 */
public record ModelSelectionReceipt(String fingerprint, ConversationModelSelection result) {}
