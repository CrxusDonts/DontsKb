package com.donts.backend.knowledge.application.contentedit;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.api.KnowledgeApi.DocumentSnapshot;
import com.donts.backend.knowledge.api.KnowledgeEditApi;
import com.donts.backend.knowledge.api.edit.CommitContentEdit;
import com.donts.backend.knowledge.api.edit.ContentEditPlan;
import com.donts.backend.knowledge.application.contentedit.dto.CompiledContentEdit;
import com.donts.backend.knowledge.domain.document.model.ContentEditReceipt;
import com.donts.backend.knowledge.domain.document.model.ContentEditResult;
import com.donts.backend.knowledge.domain.document.repository.ContentEditRepository;
import com.donts.backend.knowledge.domain.tree.repository.NavigationRepository;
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
  private final NavigationRepository navigation;

  private static EditReceipt view(ContentEditResult r) {
    return EditReceipt.builder()
        .documentId(r.documentId())
        .operationId(r.operationId())
        .baseRevision(r.baseRevision())
        .revision(r.revision())
        .resultHash(r.resultHash())
        .changedBlockIds(r.changedBlockIds())
        .changedBlockCount(r.changedBlockCount())
        .truncated(r.truncated())
        .replayed(r.replayed())
        .build();
  }

  @Override
  @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
  public PreparedEdit preview(String owner, String document, ContentEditPlan plan) {
    DocumentSnapshot before = knowledge.readSnapshot(owner, document);
    CompiledContentEdit compiled = edits.prepare(owner, document, plan);
    ProposedDocument proposed = new ProposedDocument(compiled.title(), compiled.content());
    return new PreparedEdit(before, proposed, compiled.preview());
  }

  @Override
  @Transactional
  public EditReceipt commit(String owner, String document, CommitContentEdit request) {
    ContentEditResult result = edits.commit(owner, document, request);
    return view(result);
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
    Optional<ContentEditReceipt> existing = receipts.find(owner, document, operation);
    return existing.map(
        receipt -> {
          ContentEditResult replayed = receipt.result().replay();
          return view(replayed);
        });
  }
}
