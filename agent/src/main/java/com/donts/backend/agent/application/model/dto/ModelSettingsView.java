package com.donts.backend.agent.application.model.dto;

import lombok.Builder;

/**
 * 公开非秘密配置，不含密钥片段或密文。
 *
 * @param revision               个人配置修订，部署默认为0
 * @param baseUrl                服务基础地址
 * @param modelName              模型名称
 * @param enabled                是否允许新任务
 * @param hasApiKey              是否有凭据
 * @param source                 personal或deployment
 * @param credentialStorageReady 服务端密钥存储是否就绪
 * @param apiStyle               固定responses
 * @param reasoningSummary       是否显式请求原生推理摘要
 */
@com.fasterxml.jackson.annotation.JsonInclude(
    com.fasterxml.jackson.annotation.JsonInclude.Include.ALWAYS)
@Builder(toBuilder = true)
public record ModelSettingsView(
    long revision,
    String baseUrl,
    String modelName,
    boolean enabled,
    boolean hasApiKey,
    String source,
    boolean credentialStorageReady,
    String apiStyle,
    boolean reasoningSummary) {}
