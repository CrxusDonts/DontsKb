package com.donts.backend.knowledge.trash;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.api.content.TiptapNodes;
import com.donts.backend.knowledge.application.trash.TrashService;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import com.donts.backend.knowledge.domain.document.model.Document;
import com.donts.backend.knowledge.domain.document.repository.DocumentRepository;
import com.donts.backend.knowledge.domain.trash.model.TrashSummary;
import com.donts.backend.knowledge.domain.trash.repository.TrashRepository;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.assertj.core.api.ThrowableAssert.ThrowingCallable;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.mockito.InOrder;
import org.mockito.Mockito;

class TrashFlowTest {
  /**
   * 模拟回收站存储和账号锁。
   */
  private final TrashRepository trash = mock(TrashRepository.class);

  /**
   * 复用当前文档的历史追加能力，不另造历史写入协议。
   */
  private final DocumentRepository documents = mock(DocumentRepository.class);

  /**
   * 固定状态转换时刻，验证正文与历史使用同一修订时间。
   */
  private final Instant now = Instant.parse("2026-11-07T08:00:00Z");

  /**
   * 被测回收站服务。
   */
  private final TrashService service =
      new TrashService(trash, documents, Clock.fixed(now, ZoneOffset.UTC));

  private static void assertError(ErrorCode code, ThrowingCallable action) {
    assertThatThrownBy(action)
        .isInstanceOfSatisfying(
            BusinessException.class, error -> assertThat(error.getCode()).isEqualTo(code));
  }

  @Test
  void trashesSingleOwnedDocumentAndAppendsNewRevisionWithoutChangingContent() {
    Document current = document(3);
    allowTransition(current, false);
    Document result = service.trash("alice", current.id(), 3);
    assertThat(result.revision()).isEqualTo(4);
    assertThat(result.title()).isEqualTo(current.title());
    assertThat(result.content()).isSameAs(current.content());
    assertThat(result.createdAt()).isEqualTo(current.createdAt());
    assertThat(result.updatedAt()).isEqualTo(now);
    verify(documents).appendVersion(result);
    verify(trash).clearNavigation("alice", current.id(), true);
    ArgumentCaptor<Document> write = ArgumentCaptor.forClass(Document.class);
    verify(trash).transition(write.capture(), eq(3L), eq(false));
    assertThat(write.getValue()).isEqualTo(result);
  }

  @Test
  void staleRestoreRejectsRevisionBeforeCountingActiveDocuments() {
    Document current = document(4);
    allowTransition(current, true);
    assertError(ErrorCode.REVISION_CONFLICT, () -> service.restore("alice", current.id(), 3));
    verify(documents, never()).countActiveOwned(anyString());
  }

  @Test
  void fullTreeRejectsRestoreBeforeWriting() {
    Document current = document(4);
    allowTransition(current, true);
    when(documents.countActiveOwned("alice")).thenReturn(10_000L);
    assertError(ErrorCode.INVALID_INPUT, () -> service.restore("alice", current.id(), 4));
    InOrder order = inOrder(trash, documents);
    order.verify(trash).lockOwner("alice");
    order.verify(trash).loadOwned("alice", current.id(), true);
    order.verify(documents).countActiveOwned("alice");
    verify(trash, never()).transition(any(), anyLong(), anyBoolean());
    verify(trash, never()).clearNavigation(any(), any(), anyBoolean());
    verify(documents, never()).appendVersion(any());
  }

  @Test
  void restoresOwnedDocumentAsNewRevisionAndClearsItsNavigation() {
    when(documents.countActiveOwned("alice")).thenReturn(9999L);
    Document current = document(4);
    allowTransition(current, true);
    Document result = service.restore("alice", current.id(), 4);
    assertThat(result.revision()).isEqualTo(5);
    assertThat(result.content()).isSameAs(current.content());
    assertThat(result.createdAt()).isEqualTo(current.createdAt());
    verify(trash).transition(result, 4, true);
    verify(trash).clearNavigation("alice", current.id(), false);
    verify(documents).appendVersion(result);
  }

  @Test
  void locksOwnerBeforeReadingAndWritingState() {
    Document current = document(1);
    allowTransition(current, false);
    service.trash("alice", current.id(), 1);
    InOrder sequence = Mockito.inOrder(trash);
    sequence.verify(trash).lockOwner("alice");
    sequence.verify(trash).loadOwned("alice", current.id(), false);
    sequence.verify(trash).transition(any(), eq(1L), eq(false));
  }

  @Test
  void listsBoundedTrashSummariesWithTheirDeletionTime() {
    TrashSummary summary = new TrashSummary("doc", "标题", 4, now);
    when(trash.listOwned("alice", 50)).thenReturn(List.of(summary));
    assertThat(service.list("alice", 50)).containsExactly(summary);
    assertError(ErrorCode.INVALID_INPUT, () -> service.list("alice", 0));
    assertError(ErrorCode.INVALID_INPUT, () -> service.list("alice", 101));
  }

  @Test
  void missingOwnerCannotReadOrTransitionTarget() {
    when(trash.lockOwner("bob")).thenReturn(false);
    assertError(ErrorCode.NOT_FOUND, () -> service.trash("bob", "doc", 1));
    assertError(ErrorCode.NOT_FOUND, () -> service.restore("bob", "doc", 1));
    verify(trash, never()).loadOwned(any(), any(), anyBoolean());
    verify(documents, never()).appendVersion(any());
  }

  @Test
  void foreignMissingOrWrongStateDocumentsUseSameNotFoundResult() {
    when(trash.lockOwner("alice")).thenReturn(true);
    assertError(ErrorCode.NOT_FOUND, () -> service.trash("alice", "doc", 1));
    assertError(ErrorCode.NOT_FOUND, () -> service.restore("alice", "doc", 1));
    verify(trash, never()).transition(any(), anyLong(), anyBoolean());
    verify(documents, never()).appendVersion(any());
  }

  @Test
  void staleRevisionDoesNotChangeStateOrAppendHistory() {
    Document current = document(3);
    allowTransition(current, false);
    assertError(ErrorCode.REVISION_CONFLICT, () -> service.trash("alice", current.id(), 2));
    verify(trash, never()).transition(any(), anyLong(), anyBoolean());
    verify(trash, never()).clearNavigation(any(), any(), anyBoolean());
    verify(documents, never()).appendVersion(any());
  }

  @Test
  void concurrentContentSaveIsCaughtByStorageCas() {
    Document current = document(3);
    allowTransition(current, false);
    when(trash.transition(any(), eq(3L), eq(false))).thenReturn(false);
    assertError(ErrorCode.REVISION_CONFLICT, () -> service.trash("alice", current.id(), 3));
    verify(trash, never()).clearNavigation(any(), any(), anyBoolean());
    verify(documents, never()).appendVersion(any());
  }

  @Test
  void invalidBaseRevisionDoesNotWrite() {
    assertError(ErrorCode.INVALID_INPUT, () -> service.trash("alice", "doc", 0));
    assertError(ErrorCode.INVALID_INPUT, () -> service.restore("alice", "doc", -1));
    verify(trash, never()).transition(any(), anyLong(), anyBoolean());
    verify(documents, never()).appendVersion(any());
  }

  @Test
  void historyFailurePropagatesForWholeTransitionRollback() {
    Document current = document(3);
    allowTransition(current, false);
    doThrow(new IllegalStateException("history unavailable")).when(documents).appendVersion(any());
    assertThatThrownBy(() -> service.trash("alice", current.id(), 3))
        .isInstanceOf(IllegalStateException.class)
        .hasMessage("history unavailable");
  }

  @Test
  void navigationFailurePropagatesRatherThanReportingRestored() {
    Document current = document(4);
    allowTransition(current, true);
    doThrow(new IllegalStateException("navigation unavailable"))
        .when(trash)
        .clearNavigation(any(), any(), anyBoolean());
    assertThatThrownBy(() -> service.restore("alice", current.id(), 4))
        .isInstanceOf(IllegalStateException.class)
        .hasMessage("navigation unavailable");
  }

  private void allowTransition(Document current, boolean restoring) {
    when(trash.lockOwner("alice")).thenReturn(true);
    when(trash.loadOwned("alice", current.id(), restoring)).thenReturn(Optional.of(current));
    when(trash.transition(any(), eq(current.revision()), eq(restoring))).thenReturn(true);
  }

  private Document document(long revision) {
    EditorNode leaf = TiptapNodes.node("text", null, "原始正文", null, null);
    EditorNode paragraph =
        TiptapNodes.node("paragraph", Map.of("blockId", "p"), null, List.of(leaf), null);
    DocumentContent content =
        new DocumentContent(4, TiptapNodes.node("doc", null, null, List.of(paragraph), null));
    return new Document(
        "doc", "alice", "标题", content, revision, now.minusSeconds(300), now.minusSeconds(60));
  }
}
