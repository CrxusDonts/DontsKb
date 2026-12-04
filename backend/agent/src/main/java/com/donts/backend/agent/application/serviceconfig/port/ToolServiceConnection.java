package com.donts.backend.agent.application.serviceconfig.port;

import com.donts.backend.agent.application.serviceconfig.dto.ToolServiceProvider;
import com.fasterxml.jackson.annotation.JsonIgnore;
import lombok.Builder;

/** 只在请求内存持有解密后的凭据，不可输出到日志。
 * @param ownerId 可信账号
 * @param provider 服务标识
 * @param version 不可变版本标识
 * @param apiKey 仅请求内存持有的解密Key或代理令牌
 * @param templateId E2B模板标识
 * @param allowInternet 仅E2B有效；是否允许沙箱访问互联网
 * @param endpointUrl 仅outbound_proxy有效；规范化后的代理根地址
 */
@Builder
public record ToolServiceConnection(
    String ownerId,
    ToolServiceProvider provider,
    String version,
    @JsonIgnore String apiKey,
    String templateId,
    boolean allowInternet,
    String endpointUrl) {
  public ToolServiceConnection(
      String ownerId,
      ToolServiceProvider provider,
      String version,
      String apiKey,
      String templateId) {
    this(ownerId, provider, version, apiKey, templateId, false, null);
  }

  public ToolServiceConnection(
      String ownerId,
      ToolServiceProvider provider,
      String version,
      String apiKey,
      String templateId,
      boolean allowInternet) {
    this(ownerId, provider, version, apiKey, templateId, allowInternet, null);
  }

  @Override
  public String toString() {
    return "ToolServiceConnection[provider=" + provider + ", version=" + version + "]";
  }

  /** 构建中的敏感凭据同样不得通过日志暴露。 */
  public static class ToolServiceConnectionBuilder {
    @Override
    public String toString() {
      return "ToolServiceConnection.ToolServiceConnectionBuilder[provider="
          + provider
          + ", version="
          + version
          + ", apiKey=<redacted>]";
    }
  }
}
