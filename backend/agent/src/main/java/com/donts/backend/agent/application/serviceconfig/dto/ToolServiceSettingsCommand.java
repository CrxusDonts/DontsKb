package com.donts.backend.agent.application.serviceconfig.dto;

import com.fasterxml.jackson.annotation.JsonSetter;
import com.fasterxml.jackson.annotation.Nulls;
import lombok.Builder;

/** 本人服务配置的保存命令。
 * @param operationId 幂等操作标识
 * @param baseRevision 期待配置修订号
 * @param enabled 是否启用
 * @param apiKey 新Key或代理鉴权令牌；null保留
 * @param templateId E2B模板标识；null清空
 * @param clearCredential 是否明确清除Key或令牌
 * @param allowInternet 仅E2B有效，是否允许沙箱出网
 * @param endpointUrl 仅outbound_proxy有效；代理服务根地址（null清空）
 */
@Builder
public record ToolServiceSettingsCommand(
    @JsonSetter(nulls = Nulls.FAIL) String operationId,
    @JsonSetter(nulls = Nulls.FAIL) long baseRevision,
    @JsonSetter(nulls = Nulls.FAIL) boolean enabled,
    String apiKey,
    String templateId,
    @JsonSetter(nulls = Nulls.FAIL) boolean clearCredential,
    Boolean allowInternet,
    String endpointUrl) {
  public ToolServiceSettingsCommand {
    allowInternet = Boolean.TRUE.equals(allowInternet);
  }

  public ToolServiceSettingsCommand(
      String operationId,
      long baseRevision,
      boolean enabled,
      String apiKey,
      String templateId,
      boolean clearCredential) {
    this(
        operationId,
        baseRevision,
        enabled,
        apiKey,
        templateId,
        clearCredential,
        Boolean.FALSE,
        null);
  }

  public ToolServiceSettingsCommand(
      String operationId,
      long baseRevision,
      boolean enabled,
      String apiKey,
      String templateId,
      boolean clearCredential,
      Boolean allowInternet) {
    this(
        operationId,
        baseRevision,
        enabled,
        apiKey,
        templateId,
        clearCredential,
        allowInternet,
        null);
  }

  @Override
  public String toString() {
    return "ToolServiceSettingsCommand[operationId="
        + operationId
        + ", baseRevision="
        + baseRevision
        + "]";
  }

  public static class ToolServiceSettingsCommandBuilder {
    @Override
    public String toString() {
      return "ToolServiceSettingsCommandBuilder[redacted]";
    }
  }
}
