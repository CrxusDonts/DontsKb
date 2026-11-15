package com.donts.backend.agent.application.serviceconfig.port;

import com.donts.backend.agent.application.serviceconfig.dto.ToolServiceProvider;
import com.fasterxml.jackson.annotation.JsonIgnore;

/** 只在请求内存持有解密后的凭据，不可输出到日志。
 * @param ownerId 可信账号
 * @param provider 服务标识
 * @param version 不可变版本标识
 * @param apiKey 仅请求内存持有的解密Key
 * @param templateId E2B模板标识
 */
public record ToolServiceConnection(
    String ownerId,
    ToolServiceProvider provider,
    String version,
    @JsonIgnore String apiKey,
    String templateId) {
  @Override
  public String toString() {
    return "ToolServiceConnection[provider=" + provider + ", version=" + version + "]";
  }
}
