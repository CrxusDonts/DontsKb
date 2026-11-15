package com.donts.backend.agent.application.model.dto;

/**
 * 不含凭据的账号默认指针。
 * @param source 已确认个人默认来源，未选择时为空
 * @param profileId 个人默认配置身份，未选择时为空
 */
public record ModelCatalogHead(
    @com.fasterxml.jackson.annotation.JsonInclude(
            com.fasterxml.jackson.annotation.JsonInclude.Include.ALWAYS)
        String source,
    String profileId) {
  public ModelCatalogHead {
    if (source == null
        ? profileId != null
        : !"personal".equals(source) || profileId == null || profileId.isBlank()) {
      throw new IllegalArgumentException("Invalid model default");
    }
  }
}
