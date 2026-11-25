package com.donts.backend.agent.application.model.dto;

import lombok.Builder;

/** 服务商持久化记录。
 * @param id 标识
 * @param ownerId 归属账号
 * @param name 名称
 * @param apiStyle 协议
 * @param baseUrl 基础地址
 * @param credential 加密凭据
 * @param credentialBinding 凭据绑定标识
 * @param currentVersionId 当前版本
 * @param revision 修订
 * @param useProxy 是否使用代理
 * @param archived 是否归档
 */
@Builder
public record ModelProviderRecord(
    String id,
    String ownerId,
    String name,
    String apiStyle,
    String baseUrl,
    String credential,
    String credentialBinding,
    String currentVersionId,
    long revision,
    boolean useProxy,
    boolean archived) {
  public ModelProviderView view() {
    return ModelProviderView.builder()
        .id(id)
        .name(name)
        .apiStyle(apiStyle)
        .baseUrl(baseUrl)
        .hasApiKey(credential != null)
        .revision(revision)
        .useProxy(useProxy)
        .archived(archived)
        .build();
  }

  public static class ModelProviderRecordBuilder {
    @Override
    public String toString() {
      return "ModelProviderRecordBuilder[credential=REDACTED]";
    }
  }

  @Override
  public String toString() {
    return "ModelProviderRecord[id=" + id + ",credential=REDACTED]";
  }
}
