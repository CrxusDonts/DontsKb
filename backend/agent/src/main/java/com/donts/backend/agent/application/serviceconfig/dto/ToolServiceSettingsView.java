package com.donts.backend.agent.application.serviceconfig.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import lombok.Builder;

/** 本人服务配置的安全响应。
 * @param provider 服务标识
 * @param revision 配置修订号
 * @param enabled 是否启用
 * @param credentialConfigured 是否保存过Key或令牌
 * @param templateId E2B模板标识
 * @param credentialStorageReady 部署主密钥是否就绪
 * @param available 配置完整且可解密，不代表远端连通性
 * @param allowInternet 仅E2B有效；是否允许沙箱访问互联网
 * @param endpointUrl 仅outbound_proxy有效；代理根地址
 */
@Builder
public record ToolServiceSettingsView(
    String provider,
    long revision,
    boolean enabled,
    boolean credentialConfigured,
    @JsonInclude(JsonInclude.Include.ALWAYS) String templateId,
    boolean credentialStorageReady,
    boolean available,
    boolean allowInternet,
    @JsonInclude(JsonInclude.Include.ALWAYS) String endpointUrl) {}
