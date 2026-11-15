package com.donts.backend.agent.application.model.dto;

/**
 * 账号内操作的不可变非秘密回执。
 *
 * @param requestHash 请求指纹
 * @param result 配置回执
 * @param defaultResult 默认选择回执
 */
public record ModelProfileReceipt(
    String requestHash, ModelProfileView result, ModelCatalogHead defaultResult) {}
