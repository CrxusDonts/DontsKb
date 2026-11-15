package com.donts.backend.agent.application.model.dto;

import java.util.List;
import lombok.Builder;

/**
 * 归属和修订一致的模型目录页。
 * @param revision 目录修订
 * @param defaultSource 默认来源
 * @param defaultProfileId 个人默认配置身份
 * @param items 当前页非秘密配置
 * @param nextCursor 后续页游标
 */
@Builder
public record ModelCatalogView(
    long revision,
    @com.fasterxml.jackson.annotation.JsonInclude(
            com.fasterxml.jackson.annotation.JsonInclude.Include.ALWAYS)
        String defaultSource,
    String defaultProfileId,
    List<ModelProfileView> items,
    String nextCursor) {
  public ModelCatalogView {
    items = List.copyOf(items);
  }
}
