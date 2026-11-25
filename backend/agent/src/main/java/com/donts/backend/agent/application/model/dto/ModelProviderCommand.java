package com.donts.backend.agent.application.model.dto;

import lombok.Builder;

/** 服务商写入命令。
 * @param operationId 幂等标识
 * @param baseRevision 基础修订
 * @param name 名称
 * @param apiStyle 协议
 * @param baseUrl 基础地址
 * @param apiKey 待加密凭据
 * @param useProxy 是否使用代理
 */
@Builder
public record ModelProviderCommand(
    String operationId,
    Long baseRevision,
    String name,
    String apiStyle,
    String baseUrl,
    String apiKey,
    Boolean useProxy) {
  @Override
  public String toString() {
    return "ModelProviderCommand[apiKey=REDACTED]";
  }

  public static class ModelProviderCommandBuilder {
    @Override
    public String toString() {
      return "ModelProviderCommandBuilder[apiKey=REDACTED]";
    }
  }
}
