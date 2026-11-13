package com.donts.backend.agent.application.model.dto;

import lombok.Builder;

/** 不可变个人模型版本，密文仅用于受控工厂。
 * @param id 全局唯一版本
 * @param ownerId 可信账号
 * @param revision 账号配置修订
 * @param baseUrl 受控Responses基础地址
 * @param modelName 模型名称
 * @param enabled 当时是否允许任务
 * @param credential 绑定owner和版本的密文
 */
@Builder(toBuilder = true)
public record ModelConfiguration(
    String id,
    String ownerId,
    long revision,
    String baseUrl,
    String modelName,
    boolean enabled,
    String credential) {
  public static class ModelConfigurationBuilder {
    @Override
    public String toString() {
      return "ModelConfigurationBuilder[credential=REDACTED]";
    }
  }

  @Override
  public String toString() {
    return "ModelConfiguration[id=" + id + ",credential=REDACTED]";
  }

  public ModelView model(boolean permitted) {
    return new ModelView(id, modelName, id, enabled && permitted, "responses");
  }
}
