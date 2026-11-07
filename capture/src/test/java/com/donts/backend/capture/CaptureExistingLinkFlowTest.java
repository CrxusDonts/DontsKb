package com.donts.backend.capture;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.capture.application.CaptureService;
import com.donts.backend.capture.domain.model.Capture;
import com.donts.backend.capture.domain.model.CaptureInput;
import com.donts.backend.capture.domain.model.CaptureSource;
import com.donts.backend.capture.domain.preview.repository.PreviewRepository;
import com.donts.backend.capture.domain.repository.CaptureRepository;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.api.KnowledgeApi;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;

class CaptureExistingLinkFlowTest {
  @Test
  @SuppressWarnings("unchecked")
  void removingOneAssociationCanRetainExistingTrashedTargetButCannotAddNewTrashedTarget() {
    CaptureRepository repository = mock(CaptureRepository.class);
    ObjectProvider<AssetApi> assets = mock(ObjectProvider.class);
    KnowledgeApi knowledge = mock(KnowledgeApi.class);
    Instant now = Instant.parse("2026-11-07T08:00:00Z");
    CaptureService service =
        new CaptureService(
            repository,
            assets,
            knowledge,
            Clock.fixed(now, ZoneOffset.UTC),
            mock(PreviewRepository.class));
    String first = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
    String existingTrashed = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
    String newTrashed = "dddddddd-dddd-dddd-dddd-dddddddddddd";
    Capture card =
        Capture.create(
            "alice",
            new CaptureInput(
                "cccccccc-cccc-cccc-cccc-cccccccccccc",
                "保留已有关联",
                CaptureSource.WEB,
                null,
                null,
                null,
                List.of()),
            now);
    Capture linked = card.withDocuments(1, List.of(first, existingTrashed), now);
    when(repository.lockOwner("alice")).thenReturn(true);
    when(repository.findOwned("alice", card.id())).thenReturn(Optional.of(linked));
    when(repository.update(any(Capture.class), anyLong())).thenReturn(true);
    when(knowledge.requireActiveDocuments("alice", List.of(existingTrashed)))
        .thenThrow(new BusinessException(ErrorCode.NOT_FOUND));
    when(knowledge.requireActiveDocuments("alice", List.of(newTrashed)))
        .thenThrow(new BusinessException(ErrorCode.NOT_FOUND));
    when(knowledge.listOwnedDocuments("alice", List.of(existingTrashed)))
        .thenReturn(List.of(new KnowledgeApi.DocumentReference(existingTrashed, "已回收", 2, true)));

    assertThat(
            service
                .replaceLinks("alice", card.id(), 2, List.of(existingTrashed))
                .linkedDocuments()
                .getFirst()
                .trashed())
        .isTrue();
    verify(knowledge, never()).requireActiveDocuments("alice", List.of(existingTrashed));
    verify(repository).replaceDocumentLinks("alice", card.id(), List.of(existingTrashed));
    assertThatThrownBy(
            () -> service.replaceLinks("alice", card.id(), 2, List.of(existingTrashed, newTrashed)))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.NOT_FOUND));
    verify(repository, times(1)).update(any(Capture.class), anyLong());
  }
}
