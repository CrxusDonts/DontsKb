package com.donts.backend.knowledge.history;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.content.TiptapNodes;
import com.donts.backend.knowledge.application.content.DocumentAssetValidator;
import com.donts.backend.knowledge.application.document.DocumentService;
import com.donts.backend.knowledge.application.history.HistoryService;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import com.donts.backend.knowledge.domain.document.model.Document;
import com.donts.backend.knowledge.domain.document.repository.DocumentRepository;
import com.donts.backend.knowledge.domain.history.model.DocumentVersion;
import com.donts.backend.knowledge.domain.history.model.DocumentVersionSummary;
import com.donts.backend.knowledge.domain.history.model.HistoryEntry;
import com.donts.backend.knowledge.infrastructure.persistence.history.HistoryMapper;
import com.donts.backend.knowledge.infrastructure.persistence.history.HistoryRow;
import com.donts.backend.knowledge.infrastructure.persistence.history.MybatisHistory;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.assertj.core.api.ThrowableAssert.ThrowingCallable;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

class HistoryFlowTest {
  /**
   * 历史SQL访问边界，正文JSON转换保留真实实现。
   */
  private final HistoryMapper mapper = mock(HistoryMapper.class);

  /**
   * 当前文档持久化边界，文档读取、保存、冲突与历史编排保留真实实现。
   */
  private final DocumentRepository repository = mock(DocumentRepository.class);

  /**
   * 历史基础正文回归隔离资源元数据能力，媒体恢复另由完整流程验证。
   */
  private final DocumentAssetValidator assetValidator = mock(DocumentAssetValidator.class);

  /**
   * 保存新修订所用的固定时间。
   */
  private final Instant now = Instant.parse("2026-11-07T02:00:00Z");

  /**
   * 当前文档首版创建时间，不因恢复而改变。
   */
  private final Instant createdAt = now.minusSeconds(120);

  /**
   * 当前修订已达到 3；恢复第 1 版应产生第 4 版。
   */
  private final Document current =
      new Document(
          "document-1", "alice", "当前标题", content("当前正文"), 3, createdAt, now.minusSeconds(30));

  /**
   * 对外用例入口，真实执行历史适配和文档保存逻辑。
   */
  private final HistoryService service =
      new HistoryService(
          new DocumentService(repository, Clock.fixed(now, ZoneOffset.UTC), assetValidator),
          new MybatisHistory(mapper));

  @Test
  void pagesHistoryByStableRevisionAndRejectsInvalidCursor() {
    when(repository.findOwned("alice", current.id())).thenReturn(Optional.of(current));
    HistoryEntry newest = new HistoryEntry(3, "当前标题", now, 1, null, null);
    HistoryEntry older = new HistoryEntry(2, "前一标题", createdAt, 1, null, null);
    when(mapper.pageOwned("alice", current.id(), null, 2)).thenReturn(List.of(newest, older));
    assertThat(service.page("alice", current.id(), 1, null).items()).containsExactly(newest);
    assertThat(service.page("alice", current.id(), 1, null).nextCursor()).isEqualTo("2");
    when(mapper.pageOwned("alice", current.id(), 2L, 2)).thenReturn(List.of(older));
    assertThat(service.page("alice", current.id(), 1, "2").items()).containsExactly(older);
    assertThat(service.page("alice", current.id(), 1, "2").nextCursor()).isNull();
    for (String cursor : List.of("0", "-1", "not-a-cursor", "1.0", "9999999999999999999999")) {
      assertError(ErrorCode.INVALID_INPUT, () -> service.page("alice", current.id(), 1, cursor));
    }
  }

  @Test
  void checkpointMarksExistingSnapshotWithoutSavingOrChangingRevision() {
    when(repository.findOwned("alice", current.id())).thenReturn(Optional.of(current));
    when(mapper.lockCurrentRevision("alice", current.id())).thenReturn(3L);
    HistoryEntry checkpoint = new HistoryEntry(3, "当前标题", now, 1, now, "发布前");
    when(mapper.entryOwned("alice", current.id(), 3)).thenReturn(checkpoint);
    assertThat(service.checkpoint("alice", current.id(), 3, "  发布前  ")).isEqualTo(checkpoint);
    verify(mapper).insertCheckpoint("alice", current.id(), 3, "发布前");
    verify(repository, never()).update(any(), anyLong());
    verify(repository, never()).appendVersion(any());
    when(mapper.lockCurrentRevision("alice", current.id())).thenReturn(4L);
    assertError(
        ErrorCode.REVISION_CONFLICT, () -> service.checkpoint("alice", current.id(), 3, "发布前"));
  }

  @Test
  void listsOwnedVersionSummariesWithBoundedLimit() {
    when(repository.findOwned("alice", current.id())).thenReturn(Optional.of(current));
    DocumentVersionSummary summary = new DocumentVersionSummary(3, "当前标题", current.updatedAt());
    when(mapper.listOwned("alice", current.id(), 50)).thenReturn(List.of(summary));
    assertThat(service.list("alice", current.id(), 50)).containsExactly(summary);
  }

  @Test
  void readsImmutableSnapshotWithActualContentDecoding() {
    allowVersion();
    DocumentVersion version = service.get("alice", current.id(), 1);
    assertThat(version.documentId()).isEqualTo(current.id());
    assertThat(version.revision()).isEqualTo(1);
    assertThat(version.title()).isEqualTo("原始标题");
    assertThat(version.content().plainText()).isEqualTo("原始正文");
    assertThat(version.savedAt()).isEqualTo(createdAt);
  }

  @Test
  void restoresSnapshotAsNewRevisionAndPreservesOriginalIdentity() {
    allowVersion();
    when(repository.update(any(), eq(3L))).thenReturn(true);
    Document restored = service.restore("alice", current.id(), 1, 3);
    assertThat(restored.id()).isEqualTo(current.id());
    assertThat(restored.ownerId()).isEqualTo("alice");
    assertThat(restored.createdAt()).isEqualTo(createdAt);
    assertThat(restored.updatedAt()).isEqualTo(now);
    assertThat(restored.revision()).isEqualTo(4);
    assertThat(restored.title()).isEqualTo("原始标题");
    assertThat(restored.content().plainText()).isEqualTo("原始正文");
    ArgumentCaptor<Document> write = ArgumentCaptor.forClass(Document.class);
    verify(repository).update(write.capture(), eq(3L));
    assertThat(write.getValue()).isEqualTo(restored);
    verify(repository).appendVersion(restored);
    assertThat(current.revision()).isEqualTo(3);
  }

  @Test
  void rejectsStaleBaseRevisionWithoutWriting() {
    allowVersion();
    assertError(ErrorCode.REVISION_CONFLICT, () -> service.restore("alice", current.id(), 1, 2));
    verify(repository, never()).update(any(), anyLong());
    verify(repository, never()).appendVersion(any());
  }

  @Test
  void catchesConcurrentChangeWithoutAppendingHistory() {
    allowVersion();
    when(repository.update(any(), eq(3L))).thenReturn(false);
    assertError(ErrorCode.REVISION_CONFLICT, () -> service.restore("alice", current.id(), 1, 3));
    verify(repository, never()).appendVersion(any());
  }

  @Test
  void missingSnapshotReturnsNotFoundAndNeverWrites() {
    when(repository.findOwned("alice", current.id())).thenReturn(Optional.of(current));
    assertError(ErrorCode.NOT_FOUND, () -> service.get("alice", current.id(), 9));
    assertError(ErrorCode.NOT_FOUND, () -> service.restore("alice", current.id(), 9, 3));
    verify(repository, never()).update(any(), anyLong());
  }

  @Test
  void foreignOwnerCannotListReadOrRestoreAnySnapshot() {
    when(repository.findOwned("bob", current.id())).thenReturn(Optional.empty());
    assertError(ErrorCode.NOT_FOUND, () -> service.list("bob", current.id(), 50));
    assertError(ErrorCode.NOT_FOUND, () -> service.get("bob", current.id(), 1));
    assertError(ErrorCode.NOT_FOUND, () -> service.restore("bob", current.id(), 1, 3));
    verify(mapper, never()).findOwned(any(), any(), anyLong());
    verify(mapper, never()).listOwned(any(), any(), anyInt());
    verify(repository, never()).update(any(), anyLong());
  }

  @Test
  void rejectsInvalidBoundsBeforeReadingHistory() {
    when(repository.findOwned("alice", current.id())).thenReturn(Optional.of(current));
    assertError(ErrorCode.INVALID_INPUT, () -> service.list("alice", current.id(), 0));
    assertError(ErrorCode.INVALID_INPUT, () -> service.list("alice", current.id(), 101));
    assertError(ErrorCode.INVALID_INPUT, () -> service.get("alice", current.id(), 0));
    assertError(ErrorCode.INVALID_INPUT, () -> service.restore("alice", current.id(), 1, 0));
    verify(mapper, never()).findOwned(any(), any(), anyLong());
  }

  @Test
  void propagatesNewHistoryFailureForTransactionRollback() {
    allowVersion();
    when(repository.update(any(), eq(3L))).thenReturn(true);
    doThrow(new IllegalStateException("history unavailable")).when(repository).appendVersion(any());
    assertThatThrownBy(() -> service.restore("alice", current.id(), 1, 3))
        .isInstanceOf(IllegalStateException.class)
        .hasMessage("history unavailable");
  }

  private void allowVersion() {
    when(repository.findOwned("alice", current.id())).thenReturn(Optional.of(current));
    when(mapper.findOwned("alice", current.id(), 1))
        .thenReturn(
            new HistoryRow(current.id(), 1, "原始标题", JsonUtils.toJson(content("原始正文")), createdAt));
  }

  private static DocumentContent content(String text) {
    EditorNode leaf = TiptapNodes.node("text", null, text, null, null);
    EditorNode block =
        TiptapNodes.node("paragraph", Map.of("blockId", "p"), null, List.of(leaf), null);
    return new DocumentContent(4, TiptapNodes.node("doc", null, null, List.of(block), null));
  }

  private static void assertError(ErrorCode code, ThrowingCallable action) {
    assertThatThrownBy(action)
        .isInstanceOfSatisfying(
            BusinessException.class, error -> assertThat(error.getCode()).isEqualTo(code));
  }
}
