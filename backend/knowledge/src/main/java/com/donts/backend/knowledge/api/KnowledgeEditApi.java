package com.donts.backend.knowledge.api;

import com.donts.backend.knowledge.api.edit.CommitContentEdit;
import com.donts.backend.knowledge.api.edit.ContentEditPlan;
import com.donts.backend.knowledge.api.edit.ContentEditPreview;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import java.util.List;
import java.util.Optional;
import lombok.Builder;

/**
 * 经校验的不可变候选与正式CAS写入；调用方不能绕过正文历史和资源归属。
 */
public interface KnowledgeEditApi {
  PreparedEdit preview(String owner, String document, ContentEditPlan plan);

  EditReceipt commit(String owner, String document, CommitContentEdit request);

  boolean currentRevision(String owner, String document, long revision);

  Optional<EditReceipt> receipt(String owner, String document, String operation);

  record ProposedDocument(String title, DocumentContent content) {}

  record PreparedEdit(
      KnowledgeApi.DocumentSnapshot before,
      ProposedDocument candidate,
      ContentEditPreview preview) {}

  @Builder
  record EditReceipt(
      String documentId,
      String operationId,
      long baseRevision,
      long revision,
      String resultHash,
      List<String> changedBlockIds,
      int changedBlockCount,
      boolean truncated,
      boolean replayed) {
    public EditReceipt {
      changedBlockIds = List.copyOf(changedBlockIds);
    }
  }
}
