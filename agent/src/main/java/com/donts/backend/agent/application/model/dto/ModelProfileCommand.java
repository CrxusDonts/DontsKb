package com.donts.backend.agent.application.model.dto;

import java.util.Set;
import lombok.Builder;

/**
 * 模型版本写入；凭据不会进入日志或响应。
 * @param apiKey apiKey 的值
 * @param baseRevision baseRevision 的值
 * @param baseUrl baseUrl 的值
 * @param enabled enabled 的值
 * @param maxOutputTokens maxOutputTokens 的值
 * @param modelName modelName 的值
 * @param name name 的值
 * @param operationId operationId 的值
 * @param reasoningEffort reasoningEffort 的值
 * @param reasoningSummary reasoningSummary 的值
 * @param requestTimeoutSeconds requestTimeoutSeconds 的值
 * @param supportsVision 是否声明支持图片，null 表示未知
 * @param supportedEfforts supportedEfforts 的值
 */
@Builder(toBuilder = true)
public record ModelProfileCommand(
    String operationId,
    Long baseRevision,
    String name,
    String baseUrl,
    String modelName,
    String apiKey,
    Boolean enabled,
    Boolean reasoningSummary,
    String reasoningEffort,
    Integer maxOutputTokens,
    Integer requestTimeoutSeconds,
    Set<String> supportedEfforts,
    Boolean supportsVision) {
  @Override
  public String toString() {
    return "ModelProfileCommand[apiKey=REDACTED]";
  }

  public static class ModelProfileCommandBuilder {
    @Override
    public String toString() {
      return "ModelProfileCommandBuilder[apiKey=REDACTED]";
    }
  }
}
