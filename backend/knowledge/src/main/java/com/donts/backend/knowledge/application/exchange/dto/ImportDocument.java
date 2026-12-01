package com.donts.backend.knowledge.application.exchange.dto;

import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import java.util.List;
import lombok.Builder;

/**
 * @param id            调用方预分配的新UUID，只能新建
 * @param title         新页面标题
 * @param content       完整正文
 * @param parentId      本批内部父页面或null
 * @param position      同批同级0基位置
 * @param tags          标签名称，最多20个
 * @param attachmentIds 要同事务绑定的私有手工附件，最多100个
 */
@Builder
public record ImportDocument(
    String id,
    String title,
    DocumentContent content,
    String parentId,
    int position,
    List<String> tags,
    List<String> attachmentIds) {
  public ImportDocument {
    tags = tags == null ? null : List.copyOf(tags);
    attachmentIds = attachmentIds == null ? List.of() : List.copyOf(attachmentIds);
  }
}
