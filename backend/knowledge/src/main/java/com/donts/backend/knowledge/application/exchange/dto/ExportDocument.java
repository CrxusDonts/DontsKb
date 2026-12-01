package com.donts.backend.knowledge.application.exchange.dto;

import com.donts.backend.knowledge.api.KnowledgeApi.DocumentSnapshot;
import java.util.List;

/**
 * @param document      当前活动正文与标签的一致快照
 * @param parentId      所选集合内父页面，null为根
 * @param position      同级0基顺序
 * @param attachmentIds 手工附件列表，按绑定顺序保留
 */
public record ExportDocument(
    DocumentSnapshot document, String parentId, int position, List<String> attachmentIds) {
  public ExportDocument {
    attachmentIds = attachmentIds == null ? List.of() : List.copyOf(attachmentIds);
  }
}
