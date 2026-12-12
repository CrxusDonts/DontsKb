package com.donts.backend.knowledge.domain.exchange.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.domain.attachment.model.DocumentAttachment;
import com.donts.backend.knowledge.domain.document.model.Document;
import com.donts.backend.knowledge.domain.tag.model.Tag;
import java.util.List;

/** 同一数据库快照内的导出源，手工附件保持绑定顺序。 */
public record ExportPage(Document document, List<Tag> tags, List<String> attachmentIds) {
  public ExportPage {
    if (attachmentIds.size() > DocumentAttachment.MAX_ATTACHMENTS) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    tags = List.copyOf(tags);
    attachmentIds = List.copyOf(attachmentIds);
  }
}
