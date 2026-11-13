package com.donts.backend.agent.application.model.dto;

import lombok.Builder;

/** 仅当前可信账号可更新；空Key保持已保存个人凭据。
 * @param operationId 幂等操作UUID
 * @param baseRevision 已读取修订，初次为0
 * @param baseUrl Responses API基础地址
 * @param modelName 模型标识
 * @param apiKey 新密钥，null表示保持
 * @param enabled 是否供新任务使用
 */
@Builder(toBuilder = true)
public record ModelSettingsCommand(
    String operationId,
    Long baseRevision,
    String baseUrl,
    String modelName,
    String apiKey,
    Boolean enabled) {
  public static class ModelSettingsCommandBuilder {
    @Override
    public String toString() {
      return "ModelSettingsCommandBuilder[apiKey=REDACTED]";
    }
  }

  @Override
  public String toString() {
    return "ModelSettingsCommand[apiKey=REDACTED]";
  }
}
