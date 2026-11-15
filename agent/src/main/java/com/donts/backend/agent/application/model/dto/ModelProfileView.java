package com.donts.backend.agent.application.model.dto;

import java.util.Set;
import lombok.Builder;

/**
 * 公开模型目录中不含凭据的不可变版本。
 * @param archived archived 的值
 * @param baseUrl baseUrl 的值
 * @param configurationVersionId configurationVersionId 的值
 * @param enabled enabled 的值
 * @param hasApiKey hasApiKey 的值
 * @param id id 的值
 * @param modelName modelName 的值
 * @param name name 的值
 * @param options options 的值
 * @param reasoningSummary reasoningSummary 的值
 * @param revision revision 的值
 * @param supportsVision 是否声明支持图片，null 表示未知
 * @param supportedEfforts supportedEfforts 的值
 */
@Builder(toBuilder = true)
public record ModelProfileView(
    String id,
    long revision,
    String configurationVersionId,
    String name,
    String baseUrl,
    String modelName,
    boolean enabled,
    boolean archived,
    boolean hasApiKey,
    boolean reasoningSummary,
    ModelExecutionOptions options,
    Set<String> supportedEfforts,
    Boolean supportsVision) {
  public ModelProfileView {
    supportedEfforts = supportedEfforts == null ? Set.of() : Set.copyOf(supportedEfforts);
  }
}
