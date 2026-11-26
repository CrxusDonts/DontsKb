package com.donts.backend.agent.application.conversation.dto;

import com.donts.backend.agent.domain.task.model.CreateDocumentRequirement;
import com.donts.backend.agent.domain.task.model.DeliveryRequirement;
import com.donts.backend.agent.domain.task.model.DocumentRef;
import com.donts.backend.agent.domain.task.model.EditRequirement;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.List;
import java.util.UUID;

/**
 * 用户明确请求的文章草稿交付。
 *
 * @param kind 新建或增补
 * @param documentId 待增补的文章标识
 * @param baseRevision 待增补的文章修订
 */
public record DocumentDraftRequest(String kind, String documentId, Long baseRevision) {
  /** 准备一篇新文章。 */
  public static final String CREATE = "create";

  /** 准备对指定文章的增补。 */
  public static final String INSERT = "insert";

  public DocumentDraftRequest {
    if (CREATE.equals(kind)) {
      if (documentId != null || baseRevision != null) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
    } else {
      if (!INSERT.equals(kind) || documentId == null || baseRevision == null || baseRevision < 1) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
      try {
        documentId = UUID.fromString(documentId).toString();
      } catch (IllegalArgumentException invalid) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
    }
  }

  public static List<DeliveryRequirement> deliveries(
      DocumentDraftRequest draft, long goalRevision) {
    if (draft == null) {
      return List.of();
    }
    String id = UUID.randomUUID().toString();
    if (CREATE.equals(draft.kind())) {
      return List.of(new CreateDocumentRequirement(id, goalRevision, "新文章草稿", true));
    }
    return List.of(
        new EditRequirement(
            id, goalRevision, "文章增补草稿", draft.documentId(), draft.baseRevision(), true));
  }

  public DocumentRef target() {
    return INSERT.equals(kind) ? new DocumentRef(documentId, baseRevision) : null;
  }
}
