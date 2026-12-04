package com.donts.backend.knowledge.contentedit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.edit.CommitContentEdit;
import com.donts.backend.knowledge.api.edit.ContentEditOperation;
import com.donts.backend.knowledge.api.edit.ContentEditPlan;
import com.donts.backend.knowledge.api.edit.ContentEditPreview;
import com.donts.backend.knowledge.application.content.DocumentAssetValidator;
import com.donts.backend.knowledge.application.contentedit.ContentEditCompiler;
import com.donts.backend.knowledge.application.contentedit.ContentEditService;
import com.donts.backend.knowledge.application.document.DocumentService;
import com.donts.backend.knowledge.application.exchange.markdown.MarkdownExchangeService;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.editor.model.FieldValue;
import com.donts.backend.knowledge.domain.content.editor.model.list.ListItemNode;
import com.donts.backend.knowledge.domain.content.editor.model.list.OrderedListAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.list.OrderedListNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.BlockAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.text.DocNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.ParagraphNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.TextNode;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import com.donts.backend.knowledge.domain.document.model.ContentEditReceipt;
import com.donts.backend.knowledge.domain.document.model.ContentEditResult;
import com.donts.backend.knowledge.domain.document.model.Document;
import com.donts.backend.knowledge.domain.document.repository.ContentEditRepository;
import com.donts.backend.knowledge.domain.document.repository.DocumentRepository;
import com.donts.backend.knowledge.domain.tree.repository.NavigationRepository;
import com.donts.backend.knowledge.infrastructure.content.markdown.CommonMarkMarkdownCodec;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.stream.IntStream;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.ObjectProvider;

class ContentEditFlowTest {
  /**
   * 模拟文档读写，保留编辑编译和正文校验。
   */
  private final DocumentRepository repository = mock(DocumentRepository.class);

  /**
   * 本用例没有资源引用，无需访问附件模块。
   */
  private final DocumentAssetValidator validator =
      new DocumentAssetValidator(mock(ObjectProvider.class));

  /**
   * 固定测试时间。
   */
  private final Clock clock = Clock.fixed(Instant.parse("2026-11-07T00:00:00Z"), ZoneOffset.UTC);

  /**
   * 文档服务负责修订检查和历史保存。
   */
  private final DocumentService documents = new DocumentService(repository, clock, validator);

  /**
   * 模拟导航锁。
   */
  private final NavigationRepository navigation = mock(NavigationRepository.class);

  /**
   * 模拟编辑回执读写。
   */
  private final ContentEditRepository receipts = mock(ContentEditRepository.class);

  /**
   * 使用项目的 Markdown 转换器。
   */
  private final ContentEditCompiler compiler =
      new ContentEditCompiler(
          new MarkdownExchangeService(
              new CommonMarkMarkdownCodec(), documents, mock(ObjectProvider.class)));

  /**
   * 被测内容编辑服务。
   */
  private final ContentEditService service =
      new ContentEditService(documents, compiler, validator, navigation, receipts);

  private static ListItemNode listItem(String id, String paragraphId, String text) {
    return new ListItemNode(
        new BlockAttributes(FieldValue.of(id)),
        null,
        List.of(new ParagraphNode(paragraphId, List.of(new TextNode(text, null)))),
        null);
  }

  @Test
  void previewsWithoutWritesAndCommitsThroughOneHistoryThenReplaysOriginalResult() {
    Document current = setup();
    ContentEditPlan plan = textPlan();
    ContentEditPreview preview = service.preview("alice", current.id(), plan);
    assertThat(preview.changedBlockIds()).containsExactly("paragraph");
    verify(repository, never()).update(any(), anyLong());
    ContentEditResult result =
        service.commit("alice", current.id(), new CommitContentEdit(plan, preview.digest()));
    assertThat(result.revision()).isEqualTo(2);
    ArgumentCaptor<Document> saved = ArgumentCaptor.forClass(Document.class);
    verify(repository).appendVersion(saved.capture());
    assertThat(saved.getValue().content().plainText()).isEqualTo("修改文字");
    ArgumentCaptor<ContentEditReceipt> receipt = ArgumentCaptor.forClass(ContentEditReceipt.class);
    verify(receipts)
        .insert(eq("alice"), eq(current.id()), eq(plan.operationId()), receipt.capture());
    when(receipts.find("alice", current.id(), plan.operationId()))
        .thenReturn(Optional.of(receipt.getValue()));
    when(repository.findOwned("alice", current.id())).thenReturn(Optional.of(saved.getValue()));
    ContentEditResult replay =
        service.commit("alice", current.id(), new CommitContentEdit(plan, preview.digest()));
    assertThat(replay).isEqualTo(result.replay());
  }

  @Test
  void markdownIdsAndCanonicalAttributeOrderAreStableAcrossRepeatedPreview() {
    Document current = setup();
    ContentEditPlan plan =
        new ContentEditPlan(
            UUID.randomUUID().toString(),
            1,
            null,
            List.of(new ContentEditOperation.Insert(null, null, null, "## 标题\n\n**正文**")));
    ContentEditPreview first = service.preview("alice", current.id(), plan);
    assertThat(service.preview("alice", current.id(), plan)).isEqualTo(first);
    assertThat(first.changedBlockCount()).isEqualTo(2);
    ContentEditPlan parsed = JsonUtils.fromJson(JsonUtils.toJson(plan), ContentEditPlan.class);
    assertThat(service.preview("alice", current.id(), parsed)).isEqualTo(first);
    ContentEditPlan invalid =
        new ContentEditPlan(
            plan.operationId(),
            1,
            null,
            List.of(
                new ContentEditOperation.Attributes("paragraph", Map.of("blockId", "changed"))));
    assertThatThrownBy(() -> service.preview("alice", current.id(), invalid))
        .isInstanceOf(BusinessException.class);
  }

  @Test
  void rejectsModifiedCandidateStaleBaseInvalidInputAndCrossOwnerWithoutSaving() {
    Document current = setup();
    ContentEditPlan plan = textPlan();
    assertThatThrownBy(
            () ->
                service.commit("alice", current.id(), new CommitContentEdit(plan, "0".repeat(64))))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.PREVIEW_MISMATCH));
    ContentEditPlan stale = new ContentEditPlan(plan.operationId(), 2, null, plan.operations());
    assertThatThrownBy(() -> service.preview("alice", current.id(), stale))
        .isInstanceOf(BusinessException.class);
    assertThatThrownBy(() -> service.preview("bob", current.id(), plan))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.NOT_FOUND));
    assertThatThrownBy(
            () -> compiler.requestHash(new ContentEditPlan(plan.operationId(), 1, null, List.of())))
        .isInstanceOf(BusinessException.class);
    verify(repository, never()).update(any(), anyLong());
  }

  @Test
  void decodedSetContentRequiresAnArrayAndExplicitEmptyArrayClearsOnlyTheCandidate() {
    Document current = setup();
    for (String contentField : List.of("", ", \"content\": null")) {
      String json =
          """
          {"operationId":"11111111-1111-4111-8111-111111111111","baseRevision":1,
           "operations":[{"type":"set_content","blockId":"paragraph"%s}]}
          """
              .formatted(contentField);
      ContentEditPlan plan = JsonUtils.fromJson(json, ContentEditPlan.class);
      assertThatThrownBy(() -> compiler.compile(current, plan, compiler.requestHash(plan)))
          .isInstanceOfSatisfying(
              BusinessException.class,
              error -> assertThat(error.getCode()).isEqualTo(ErrorCode.INVALID_INPUT));
      assertThat(current.content().plainText()).isEqualTo("原始文字");
    }
    ContentEditPlan clear =
        JsonUtils.fromJson(
            """
          {"operationId":"11111111-1111-4111-8111-111111111111","baseRevision":1,
           "operations":[{"type":"set_content","blockId":"paragraph","content":[]}]}
          """,
            ContentEditPlan.class);
    EditorNode cleared =
        compiler.compile(current, clear, compiler.requestHash(clear)).content().editor();
    assertThat(cleared.children().getFirst().content()).isEmpty();
    assertThat(current.content().plainText()).isEqualTo("原始文字");
  }

  @Test
  void attributePatchDoesNotMaterializeOrOverwriteIndependentlyStagedListChildren() {
    Document current = orderedListDocument();
    ListItemNode inserted = listItem("new-item", "new-paragraph", "新条目");
    ContentEditPlan plan =
        new ContentEditPlan(
            UUID.randomUUID().toString(),
            1,
            null,
            List.of(
                new ContentEditOperation.Delete(List.of("old-item")),
                new ContentEditOperation.Attributes("list", Map.of("start", 2)),
                new ContentEditOperation.Insert("list", null, List.of(inserted), null),
                new ContentEditOperation.Attributes("list", Map.of("type", "a"))));

    OrderedListNode result =
        (OrderedListNode)
            compiler
                .compile(current, plan, compiler.requestHash(plan))
                .content()
                .editor()
                .children()
                .getFirst();
    assertThat(result.attributes().start().value()).isEqualTo(2);
    assertThat(result.attributes().type().value()).isEqualTo("a");
    assertThat(result.children()).containsExactly(inserted);
    assertThat(current.content().editor().children().getFirst().children())
        .extracting(EditorNode::blockId)
        .containsExactly("old-item");
    assertThat(current.content().plainText()).isEqualTo("旧条目");
  }

  @Test
  void invalidAttributePatchInTemporarilyEmptyListRejectsWithoutChangingTheSource() {
    Document current = orderedListDocument();
    for (Map<String, Object> attributes :
        List.of(Map.<String, Object>of("start", 0), Map.<String, Object>of("unknown", true))) {
      ContentEditPlan plan =
          new ContentEditPlan(
              UUID.randomUUID().toString(),
              1,
              null,
              List.of(
                  new ContentEditOperation.Delete(List.of("old-item")),
                  new ContentEditOperation.Attributes("list", attributes),
                  new ContentEditOperation.Insert(
                      "list", null, List.of(listItem("new-item", "new-paragraph", "新条目")), null)));
      assertThatThrownBy(() -> compiler.compile(current, plan, compiler.requestHash(plan)))
          .isInstanceOfSatisfying(
              BusinessException.class,
              error -> assertThat(error.getCode()).isEqualTo(ErrorCode.INVALID_INPUT));
      assertThat(current.content().plainText()).isEqualTo("旧条目");
      assertThat(
              ((OrderedListNode) current.content().editor().children().getFirst())
                  .attributes()
                  .start())
          .isEqualTo(FieldValue.absent());
    }
  }

  @Test
  void publicPlanRejectsSelectionsLargerThanOneHundredBeforeCompilation() {
    List<String> ids = IntStream.range(0, 101).mapToObj(index -> "selected-" + index).toList();
    for (ContentEditOperation operation :
        List.of(
            new ContentEditOperation.Move(ids, null, null), new ContentEditOperation.Delete(ids))) {
      ContentEditPlan plan =
          new ContentEditPlan(UUID.randomUUID().toString(), 1, null, List.of(operation));
      assertThatThrownBy(() -> compiler.requestHash(plan))
          .isInstanceOfSatisfying(
              BusinessException.class,
              error -> assertThat(error.getCode()).isEqualTo(ErrorCode.INVALID_INPUT));
    }
  }

  private Document orderedListDocument() {
    Document source = setup();
    OrderedListNode list =
        new OrderedListNode(
            new OrderedListAttributes(
                FieldValue.of("list"), FieldValue.absent(), FieldValue.absent()),
            null,
            List.of(listItem("old-item", "old-paragraph", "旧条目")),
            null);
    return new Document(
        source.id(),
        source.ownerId(),
        source.title(),
        new DocumentContent(4, new DocNode(List.of(list))),
        1,
        source.createdAt(),
        source.updatedAt());
  }

  private Document setup() {
    Document document =
        new Document(
            "11111111-1111-4111-8111-111111111111",
            "alice",
            "原始标题",
            new DocumentContent(
                4,
                new DocNode(
                    List.of(new ParagraphNode("paragraph", List.of(new TextNode("原始文字", null)))))),
            1,
            clock.instant(),
            clock.instant());
    when(repository.findOwned("alice", document.id())).thenReturn(Optional.of(document));
    when(repository.update(any(), eq(1L))).thenReturn(true);
    when(navigation.lockOwner("alice")).thenReturn(true);
    return document;
  }

  @Test
  void controllerRejectsNullRequestBodiesWithInvalidInput() {
    var controller =
        new com.donts.backend.knowledge.interfaces.http.contentedit.ContentEditController(
            service, () -> "alice");
    assertThatThrownBy(() -> controller.preview("doc-1", null))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.INVALID_INPUT));
    assertThatThrownBy(() -> controller.commit("doc-1", null))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.INVALID_INPUT));
  }

  private ContentEditPlan textPlan() {
    return new ContentEditPlan(
        UUID.randomUUID().toString(),
        1,
        null,
        List.of(new ContentEditOperation.Text("paragraph", "原始", "修改", null)));
  }
}
