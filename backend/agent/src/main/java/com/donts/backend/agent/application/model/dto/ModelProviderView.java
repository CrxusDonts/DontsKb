package com.donts.backend.agent.application.model.dto;

import lombok.Builder;

/** 服务商公开视图。
 * @param id 标识
 * @param name 名称
 * @param apiStyle 协议
 * @param baseUrl 基础地址
 * @param hasApiKey 是否配置凭据
 * @param revision 修订
 * @param useProxy 是否使用代理
 * @param archived 是否归档
 */
@Builder(toBuilder = true)
public record ModelProviderView(
    String id,
    String name,
    String apiStyle,
    String baseUrl,
    boolean hasApiKey,
    long revision,
    boolean useProxy,
    boolean archived) {}
