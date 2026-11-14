package com.donts.backend.agent.application.model.dto;

import lombok.Builder;

/**
 * 不可变个人模型版本，密文仅用于受控工厂。
 *
 * @param id         全局唯一版本
 * @param ownerId    可信账号
 * @param revision   账号配置修订
 * @param baseUrl    受控Responses基础地址
 * @param modelName  模型名称
 * @param enabled    当时是否允许任务
 * @param credential 绑定owner和版本的密文
 * @param reasoningSummary 是否显式请求原生推理摘要
 */
@Builder(toBuilder = true)
public record ModelConfiguration(
    String id,
    String ownerId,
    long revision,
    String baseUrl,
    String modelName,
    boolean enabled,
    String credential,
    boolean reasoningSummary) {
  /**
   * 唯一支持的 OpenAI Responses 协议风格编码。
   */
  public static final String API_STYLE_RESPONSES = "responses";

  @Override
  public String toString() {
    return "ModelConfiguration[id=" + id + ",credential=REDACTED]";
  }

  public ModelView model(boolean permitted) {
    return new ModelView(id, modelName, id, enabled && permitted, API_STYLE_RESPONSES);
  }

  public static class ModelConfigurationBuilder {
    @Override
    public String toString() {
      return "ModelConfigurationBuilder[credential=REDACTED]";
    }
  }
}
