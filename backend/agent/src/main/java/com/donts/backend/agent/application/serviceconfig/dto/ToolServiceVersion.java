package com.donts.backend.agent.application.serviceconfig.dto;

import com.fasterxml.jackson.annotation.JsonIgnore;
import lombok.Builder;

/** 本人服务配置的不可变加密版本。
 * @param id 不可变版本标识
 * @param ownerId 可信账号
 * @param provider 服务标识
 * @param revision 配置修订号
 * @param enabled 此版本是否启用
 * @param credential 带版本的加密Key或代理令牌
 * @param templateId E2B模板标识
 * @param allowInternet 仅E2B有效；是否允许沙箱访问互联网
 * @param endpointUrl 仅outbound_proxy有效；规范化后的代理根地址
 */
@Builder
public record ToolServiceVersion(
    String id,
    String ownerId,
    String provider,
    long revision,
    boolean enabled,
    @JsonIgnore String credential,
    String templateId,
    boolean allowInternet,
    String endpointUrl) {
  @Override
  public String toString() {
    return "ToolServiceVersion[id=" + id + ", provider=" + provider + "]";
  }

  public static class ToolServiceVersionBuilder {
    @Override
    public String toString() {
      return "ToolServiceVersionBuilder[redacted]";
    }
  }
}
