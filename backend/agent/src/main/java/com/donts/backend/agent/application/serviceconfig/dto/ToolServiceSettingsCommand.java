package com.donts.backend.agent.application.serviceconfig.dto;

import lombok.Builder;

/** 本人服务配置的保存命令。
 * @param operationId 幂等操作标识
 * @param baseRevision 期待配置修订号
 * @param enabled 是否启用
 * @param apiKey 新Key；null保留
 * @param templateId E2B模板标识；null清空
 * @param clearCredential 是否明确清除Key
 * @param allowInternet 仅E2B有效，是否允许沙箱出网
 */
@Builder
public record ToolServiceSettingsCommand(
    String operationId,
    long baseRevision,
    boolean enabled,
    String apiKey,
    String templateId,
    boolean clearCredential,
    Boolean allowInternet) {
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
    this(operationId, baseRevision, enabled, apiKey, templateId, clearCredential, Boolean.FALSE);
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
