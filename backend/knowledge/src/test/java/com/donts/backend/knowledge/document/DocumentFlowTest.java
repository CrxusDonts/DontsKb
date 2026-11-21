package com.donts.backend.knowledge.document;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.api.content.TiptapNodes;
import com.donts.backend.knowledge.application.content.DocumentAssetValidator;
import com.donts.backend.knowledge.application.document.DocumentService;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import com.donts.backend.knowledge.domain.document.model.Document;
import com.donts.backend.knowledge.domain.document.repository.DocumentRepository;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.assertj.core.api.ThrowableAssert.ThrowingCallable;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

class DocumentFlowTest {
  /**
   * 固定测试时间，避免历史断言依赖系统时钟。
   */
  private final Clock clock = Clock.fixed(Instant.parse("2026-11-07T00:00:00Z"), ZoneOffset.UTC);

  /**
   * 模拟文档读写，保留正文和文档校验。
   */
  private final DocumentRepository repository = mock(DocumentRepository.class);

  /**
   * 模拟资源校验；媒体流程另有测试。
   */
  private final DocumentAssetValidator assetValidator = mock(DocumentAssetValidator.class);

  /**
   * 被测文档服务。
   */
  private final DocumentService service = new DocumentService(repository, clock, assetValidator);

  @Test
  void createsOwnedDocumentWithInitialRevisionAndHistory() {
    Document created = service.create("alice", "  我的笔记  ", content("第一段"));
    assertThat(created.ownerId()).isEqualTo("alice");
    assertThat(created.title()).isEqualTo("我的笔记");
    assertThat(created.revision()).isEqualTo(1);
    assertThat(created.content().plainText()).isEqualTo("第一段");
    verify(repository).insert(created);
    verify(repository).appendVersion(created);
  }

  @Test
  void directConstructionRejectsInvalidTitles() {
    DocumentContent body = content("正文");
    Instant now = clock.instant();
    for (String title :
        List.of("字".repeat(201), "标题\u0000内容", "标题\n内容", String.valueOf((char) 0xD800))) {
      assertError(
          ErrorCode.INVALID_INPUT,
          () -> new Document("document-1", "alice", title, body, 1, now, now));
    }
    assertThat(new Document("document-1", "alice", "😀".repeat(200), body, 1, now, now).title())
        .isEqualTo("😀".repeat(200));
  }

  @Test
  void normalizesTitlesAtEveryDocumentEntryPoint() {
    DocumentContent body = content("正文");
    Instant now = clock.instant();
    Document restored = new Document("document-1", "alice", "  标题  ", body, 1, now, now);
    assertThat(restored.title()).isEqualTo("标题");
    assertThat(Document.create("alice", null, body, now).title()).isEmpty();
    assertThat(
            Document.createWithId("12345678-1234-1234-1234-123456789abc", "alice", null, body, now)
                .title())
        .isEmpty();
    assertThat(restored.save(1, null, body, now).title()).isEmpty();
    assertError(
        ErrorCode.INVALID_INPUT,
        () -> new Document("document-1", "alice", null, body, 1, now, now));
  }

  @Test
  void savesValidatedContentAndAdvancesExactlyOneRevision() {
    Document current = document();
    when(repository.findOwned("alice", current.id())).thenReturn(Optional.of(current));
    when(repository.update(any(Document.class), eq(1L))).thenReturn(true);
    Document saved = service.save("alice", current.id(), 1, "新标题", content("新的正文"));
    assertThat(saved.title()).isEqualTo("新标题");
    assertThat(saved.revision()).isEqualTo(2);
    assertThat(saved.content().plainText()).isEqualTo("新的正文");
    assertThat(current.revision()).isEqualTo(1);
    ArgumentCaptor<Document> submitted = ArgumentCaptor.forClass(Document.class);
    verify(repository).update(submitted.capture(), eq(1L));
    assertThat(submitted.getValue().content().plainText()).isEqualTo("新的正文");
    verify(repository).appendVersion(saved);
  }

  @Test
  void rejectsStaleRevisionBeforeWriting() {
    Document current = document();
    when(repository.findOwned("alice", current.id())).thenReturn(Optional.of(current));
    assertError(
        ErrorCode.REVISION_CONFLICT,
        () -> service.save("alice", current.id(), 2, "标题", content("正文")));
    verify(repository, never()).update(any(), anyLong());
    verify(repository, never()).appendVersion(any());
  }

  @Test
  void catchesRaceAtStorageBoundaryWithoutWritingHistory() {
    Document current = document();
    when(repository.findOwned("alice", current.id())).thenReturn(Optional.of(current));
    when(repository.update(any(), eq(1L))).thenReturn(false);
    assertError(
        ErrorCode.REVISION_CONFLICT,
        () -> service.save("alice", current.id(), 1, "标题", content("正文")));
    verify(repository, never()).appendVersion(any());
  }

  @Test
  void hidesDocumentsOutsideActorOwnership() {
    when(repository.findOwned("bob", "document-1")).thenReturn(Optional.empty());
    when(repository.existsActiveOwned("bob", "document-1")).thenReturn(false);
    when(repository.existsActiveOwned("alice", "document-1")).thenReturn(true);
    service.requireActiveOwned("alice", "document-1");
    assertError(ErrorCode.NOT_FOUND, () -> service.requireActiveOwned("bob", "document-1"));
    verify(repository, never()).findOwned(anyString(), anyString());
    assertError(ErrorCode.NOT_FOUND, () -> service.get("bob", "document-1"));
    assertError(
        ErrorCode.NOT_FOUND, () -> service.save("bob", "document-1", 1, "标题", content("正文")));
    verify(repository, never()).update(any(), anyLong());
  }

  @Test
  void propagatesHistoryFailureSoTransactionCanRollBack() {
    Document current = document();
    when(repository.findOwned("alice", current.id())).thenReturn(Optional.of(current));
    when(repository.update(any(), eq(1L))).thenReturn(true);
    doThrow(new IllegalStateException("storage failed")).when(repository).appendVersion(any());
    assertThatThrownBy(() -> service.save("alice", current.id(), 1, "标题", content("正文")))
        .isInstanceOf(IllegalStateException.class);
  }

  @Test
  void rejectsUnknownContentVersionAndUnsupportedNodes() {
    assertError(ErrorCode.INVALID_INPUT, () -> new DocumentContent(5, content("内容").editor()));
    assertError(
        ErrorCode.INVALID_INPUT, () -> TiptapNodes.node("script", null, null, List.of(), null));
  }

  @Test
  void rejectsDuplicateBlockIdentitiesAndInvalidHeadingLevel() {
    EditorNode paragraph = content("内容").editor().children().getFirst();
    assertError(
        ErrorCode.INVALID_INPUT,
        () ->
            new DocumentContent(
                4, TiptapNodes.node("doc", null, null, List.of(paragraph, paragraph), null)));
    assertError(
        ErrorCode.INVALID_INPUT,
        () ->
            TiptapNodes.node(
                "heading", Map.of("blockId", "heading-1", "level", 7), null, List.of(), null));
  }

  @Test
  void unpersistableUnicodeIsRejectedBeforeAnyWrite() {
    for (String invalid : List.of("abc" + (char) 0 + "def", String.valueOf((char) 0xD800))) {
      assertError(ErrorCode.INVALID_INPUT, () -> service.create("alice", "标题", content(invalid)));
      assertError(ErrorCode.INVALID_INPUT, () -> service.create("alice", invalid, content("正文")));
    }
    verify(repository, never()).insert(any());
    verify(repository, never()).appendVersion(any());
  }

  @Test
  void plainTextPreservesLeadingEmptyParagraphSeparators() {
    EditorNode empty =
        TiptapNodes.node("paragraph", Map.of("blockId", "empty"), null, List.of(), null);
    EditorNode paragraph = content("正文").editor().children().getFirst();
    DocumentContent value =
        new DocumentContent(
            4, TiptapNodes.node("doc", null, null, List.of(empty, paragraph), null));
    assertThat(value.plainText()).isEqualTo("\n正文");
  }

  private Document document() {
    return Document.create("alice", "旧标题", content("旧内容"), clock.instant());
  }

  private DocumentContent content(String text) {
    EditorNode leaf = TiptapNodes.node("text", null, text, null, null);
    EditorNode paragraph =
        TiptapNodes.node("paragraph", Map.of("blockId", "block-1"), null, List.of(leaf), null);
    return new DocumentContent(4, TiptapNodes.node("doc", null, null, List.of(paragraph), null));
  }

  private void assertError(ErrorCode code, ThrowingCallable action) {
    assertThatThrownBy(action)
        .isInstanceOfSatisfying(
            BusinessException.class, error -> assertThat(error.getCode()).isEqualTo(code));
  }
}
