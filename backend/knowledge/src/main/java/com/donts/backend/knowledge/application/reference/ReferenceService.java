package com.donts.backend.knowledge.application.reference;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.application.document.DocumentService;
import com.donts.backend.knowledge.domain.document.model.Document;
import com.donts.backend.knowledge.domain.reference.model.Backlink;
import com.donts.backend.knowledge.domain.reference.model.DocumentLink;
import com.donts.backend.knowledge.domain.reference.repository.ReferenceRepository;
import com.donts.backend.knowledge.domain.reference.service.ContentProjection;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

@Service
@RequiredArgsConstructor
public class ReferenceService {
  /**
   * 当前页面归属与回收状态的统一读取。
   */
  private final DocumentService documents;

  /**
   * 随正文保存原子更新的入站关系投影。
   */
  private final ReferenceRepository references;

  public List<Backlink> backlinks(String ownerId, String documentId, int limit) {
    documents.requireActiveOwned(ownerId, documentId);
    if (limit < 1 || limit > 1000) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return references.backlinks(ownerId, documentId, limit);
  }

  public List<DocumentLink> outbound(String ownerId, String documentId) {
    Document document = documents.get(ownerId, documentId);
    return ContentProjection.links(document.content());
  }
}
