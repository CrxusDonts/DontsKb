package com.donts.backend.knowledge.document;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.application.content.DocumentAssetValidator;
import com.donts.backend.knowledge.application.document.DocumentService;
import com.donts.backend.knowledge.application.reference.ReferenceService;
import com.donts.backend.knowledge.domain.document.repository.DocumentRepository;
import com.donts.backend.knowledge.domain.reference.model.Backlink;
import com.donts.backend.knowledge.domain.reference.repository.ReferenceRepository;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import org.junit.jupiter.api.Test;

class ReferenceServiceTest {
  private final DocumentRepository documents = mock(DocumentRepository.class);
  private final DocumentAssetValidator assetValidator = mock(DocumentAssetValidator.class);
  private final ReferenceRepository references = mock(ReferenceRepository.class);
  private final Clock clock = Clock.fixed(Instant.parse("2026-11-21T00:00:00Z"), ZoneOffset.UTC);
  private final ReferenceService service =
      new ReferenceService(new DocumentService(documents, clock, assetValidator), references);

  @Test
  void backlinksVerifiesActiveOwnershipWithoutDeserializingFullDocument() {
    when(documents.existsActiveOwned("alice", "doc-1")).thenReturn(true);
    Backlink link = new Backlink("doc-2", "来源页", "block-1", "target-block", "摘录");
    when(references.backlinks("alice", "doc-1", 20)).thenReturn(List.of(link));

    assertThat(service.backlinks("alice", "doc-1", 20)).containsExactly(link);
    verify(documents).existsActiveOwned("alice", "doc-1");
    verify(documents, never()).findOwned(anyString(), anyString());
  }

  @Test
  void backlinksRejectsMissingForeignOrTrashedDocumentBeforeQueryingReferences() {
    when(documents.existsActiveOwned("bob", "doc-1")).thenReturn(false);

    assertThatThrownBy(() -> service.backlinks("bob", "doc-1", 20))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.NOT_FOUND));
    verify(documents, never()).findOwned(anyString(), anyString());
    verify(references, never()).backlinks(anyString(), anyString(), anyInt());
  }
}
