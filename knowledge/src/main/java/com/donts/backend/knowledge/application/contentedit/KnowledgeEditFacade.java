package com.donts.backend.knowledge.application.contentedit;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.api.KnowledgeEditApi;
import com.donts.backend.knowledge.api.edit.CommitContentEdit;
import com.donts.backend.knowledge.api.edit.ContentEditPlan;
import com.donts.backend.knowledge.domain.document.model.ContentEditResult;
import com.donts.backend.knowledge.domain.document.repository.ContentEditRepository;
import java.util.List;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
public class KnowledgeEditFacade implements KnowledgeEditApi {
  private final KnowledgeApi knowledge;
  private final ContentEditService edits;
  private final ContentEditRepository receipts;
  private final com.donts.backend.knowledge.domain.tree.repository.NavigationRepository navigation;

  @Override
  @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
  public PreparedEdit preview(String owner, String document, ContentEditPlan plan) {
    var before = knowledge.readSnapshot(owner, document);
    var compiled = edits.prepare(owner, document, plan);
    return new PreparedEdit(
        before, new ProposedDocument(compiled.title(), compiled.content()), compiled.preview());
  }

  @Override
  @Transactional
  public EditReceipt commit(String owner, String document, CommitContentEdit request) {
    return view(edits.commit(owner, document, request));
  }

  @Override
  @Transactional
  public boolean currentRevision(String owner, String document, long revision) {
    if (!navigation.lockOwner(owner)) throw new BusinessException(ErrorCode.NOT_FOUND);
    return knowledge.readSnapshot(owner, document).revision() == revision;
  }

  @Override
  public Optional<EditReceipt> receipt(String owner, String document, String operation) {
    if (knowledge.listOwnedDocuments(owner, List.of(document)).isEmpty())
      throw new BusinessException(ErrorCode.NOT_FOUND);
    return receipts.find(owner, document, operation).map(r -> view(r.result().replay()));
  }

  private static EditReceipt view(ContentEditResult r) {
    return new EditReceipt(
        r.documentId(),
        r.operationId(),
        r.baseRevision(),
        r.revision(),
        r.resultHash(),
        r.changedBlockIds(),
        r.changedBlockCount(),
        r.truncated(),
        r.replayed());
  }
}
