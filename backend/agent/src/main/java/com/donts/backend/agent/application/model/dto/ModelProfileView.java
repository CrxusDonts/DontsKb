package com.donts.backend.agent.application.model.dto;

import java.util.List;
import java.util.Set;
import lombok.Builder;

/**
 * 公开模型目录中不含凭据的不可变版本。
 * @param archived archived 的值
 * @param configurationVersionId configurationVersionId 的值
 * @param enabled enabled 的值
 * @param id id 的值
 * @param modelName modelName 的值
 * @param providerId 所属服务商
 * @param name name 的值
 * @param options options 的值
 * @param reasoningSummary reasoningSummary 的值
 * @param revision revision 的值
 * @param supportsVision 是否声明支持图片，null 表示未知
 * @param supportedEfforts 用户显式声明的支持思考强度集合（空表示自动推断）
 * @param effectiveSupportedEfforts 经三级策略解析后按规范序排列的生效思考强度列表
 * @param supportedEffortsSource 生效思考强度来源（configured | inferred | none）
 */
@Builder(toBuilder = true)
public record ModelProfileView(
    String id,
    long revision,
    String configurationVersionId,
    String name,
    String providerId,
    String modelName,
    boolean enabled,
    boolean archived,
    boolean reasoningSummary,
    ModelExecutionOptions options,
    Set<String> supportedEfforts,
    Boolean supportsVision,
    List<String> effectiveSupportedEfforts,
    String supportedEffortsSource) {
  public ModelProfileView {
    supportedEfforts = supportedEfforts == null ? Set.of() : Set.copyOf(supportedEfforts);
    effectiveSupportedEfforts =
        effectiveSupportedEfforts == null ? List.of() : List.copyOf(effectiveSupportedEfforts);
  }
}
