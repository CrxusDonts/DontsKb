package com.donts.backend.agent.application.model.dto;

/**
 * @param requestHash 绑定操作的加盐请求摘要
 * @param result      原操作的非秘密完整结果
 */
public record ModelSettingsReceipt(String requestHash, ModelSettingsView result) {}
