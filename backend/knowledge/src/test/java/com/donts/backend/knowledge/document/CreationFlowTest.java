package com.donts.backend.knowledge.document;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.api.KnowledgeApi.SourceCreation;
import com.donts.backend.knowledge.api.content.TiptapNodes;
import com.donts.backend.knowledge.application.content.DocumentAssetValidator;
import com.donts.backend.knowledge.application.document.CreateDocumentCommand;
import com.donts.backend.knowledge.application.document.DocumentCreationService;
import com.donts.backend.knowledge.application.document.DocumentService;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import com.donts.backend.knowledge.domain.document.model.CreationReceipt;
import com.donts.backend.knowledge.domain.document.model.Document;
import com.donts.backend.knowledge.domain.document.repository.CreationRepository;
import com.donts.backend.knowledge.domain.document.repository.DocumentRepository;
import com.donts.backend.knowledge.domain.tree.model.NavigationEntry;
import com.donts.backend.knowledge.domain.tree.model.NavigationNode;
import com.donts.backend.knowledge.domain.tree.repository.NavigationRepository;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicReference;
import org.assertj.core.api.ThrowableAssert.ThrowingCallable;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

class CreationFlowTest {
  /**
   * 账号与操作标识使用真实 UUID 形态，跨账号同操作仍独立。
   */
  private static final String OWNER = "11111111-1111-4111-8111-111111111111";

  /**
   * 客户端持久化的创建操作标识，网络重试复用。
   */
  private static final String OPERATION = "22222222-2222-4222-8222-222222222222";

  /**
   * 目标父页面，避免创建后另发移动请求产生半成功。
   */
  private static final String PARENT = "33333333-3333-4333-8333-333333333333";

  /**
   * 模拟文档读写，保留文档校验和创建规则。
   */
  private final DocumentRepository documents = mock(DocumentRepository.class);

  /**
   * 模拟账号导航锁和树快照。
   */
  private final NavigationRepository navigation = mock(NavigationRepository.class);

  /**
   * 模拟创建回执读写。
   */
  private final CreationRepository receipts = mock(CreationRepository.class);

  /**
   * 捕获本次实际创建对象，供完整导航快照包含新节点。
   */
  private final AtomicReference<Document> inserted = new AtomicReference<>();

  /**
   * 测试文档创建与页面树规则，存储使用模拟对象。
   */
  private final DocumentCreationService service =
      new DocumentCreationService(
          new DocumentService(
              documents,
              Clock.fixed(Instant.parse("2026-11-07T00:00:00Z"), ZoneOffset.UTC),
              mock(DocumentAssetValidator.class)),
          navigation,
          receipts);

  @BeforeEach
  void storageBoundaries() {
    when(navigation.lockOwner(OWNER)).thenReturn(true);
    when(receipts.findOwned(OWNER, OPERATION)).thenReturn(Optional.empty());
    doAnswer(
            call -> {
              inserted.set(call.getArgument(0));
              return null;
            })
        .when(documents)
        .insert(any());
    when(navigation.listOwned(eq(OWNER), anyInt()))
        .thenAnswer(
            call ->
                List.of(
                    new NavigationEntry(PARENT, "父页面", null, 0),
                    new NavigationEntry(inserted.get().id(), inserted.get().title(), null, null)));
  }

  @Test
  void createsInsideParentAndReplaysOriginalReceiptWithoutRewritingTreeOrHistory() {
    CreateDocumentCommand request = command("  标题  ", OPERATION, PARENT, null);
    Document created = service.create(OWNER, request);
    ArgumentCaptor<List<NavigationNode>> tree = ArgumentCaptor.forClass(List.class);
    verify(navigation).saveOwned(eq(OWNER), tree.capture());
    assertThat(tree.getValue()).containsExactly(new NavigationNode(created.id(), "标题", PARENT, 0));
    ArgumentCaptor<CreationReceipt> receipt = ArgumentCaptor.forClass(CreationReceipt.class);
    verify(receipts).insert(eq(OWNER), eq(OPERATION), receipt.capture());
    when(receipts.findOwned(OWNER, OPERATION)).thenReturn(Optional.of(receipt.getValue()));
    assertThat(service.create(OWNER, command("标题", OPERATION, PARENT, null))).isEqualTo(created);
    verify(documents).insert(created);
    verify(documents).appendVersion(created);
    verify(navigation).saveOwned(eq(OWNER), any());
  }

  @Test
  void sourceReplayChecksTheOriginalRequestBeforeCallingTheConverter() {
    SourceCreation source = new SourceCreation("capture:abc", null, PARENT, null);
    Document created =
        service.createFromSource(
            OWNER,
            OPERATION,
            source,
            "原始标题",
            () -> command("原始标题", OPERATION, PARENT, null).content());
    ArgumentCaptor<CreationReceipt> saved = ArgumentCaptor.forClass(CreationReceipt.class);
    verify(receipts).insert(eq(OWNER), eq(OPERATION), saved.capture());
    when(receipts.findOwned(OWNER, OPERATION)).thenReturn(Optional.of(saved.getValue()));
    assertThat(
            service.createFromSource(
                OWNER,
                OPERATION,
                source,
                "后台派生的新标题",
                () -> {
                  throw new AssertionError("回执命中后不应重新转换");
                }))
        .isEqualTo(created);
    SourceCreation changed = new SourceCreation("capture:abc", "指定标题", PARENT, null);
    assertError(
        ErrorCode.OPERATION_CONFLICT,
        () ->
            service.createFromSource(
                OWNER,
                OPERATION,
                changed,
                "指定标题",
                () -> {
                  throw new AssertionError("冲突也不能执行转换");
                }));
    verify(documents).insert(created);
    verify(documents).appendVersion(created);
  }

  @Test
  void reusedOperationWithChangedPayloadFailsBeforeAnyNewWrite() {
    Document created = service.create(OWNER, command("标题", OPERATION, null, null));
    ArgumentCaptor<CreationReceipt> saved = ArgumentCaptor.forClass(CreationReceipt.class);
    verify(receipts).insert(eq(OWNER), eq(OPERATION), saved.capture());
    when(receipts.findOwned(OWNER, OPERATION)).thenReturn(Optional.of(saved.getValue()));
    assertError(
        ErrorCode.OPERATION_CONFLICT,
        () -> service.create(OWNER, command("另一个标题", OPERATION, null, null)));
    verify(documents).insert(created);
    verify(documents).appendVersion(created);
  }

  @Test
  void supportsNonIdempotentInternalClientsAndAppendsToExistingRoot() {
    Document created = service.create(OWNER, command(null, null, null, null));
    assertThat(created.title()).isEmpty();
    ArgumentCaptor<List<NavigationNode>> tree = ArgumentCaptor.forClass(List.class);
    verify(navigation).saveOwned(eq(OWNER), tree.capture());
    assertThat(tree.getValue()).containsExactly(new NavigationNode(created.id(), "", null, 1));
    verify(receipts, never()).insert(any(), any(), any());
  }

  @Test
  void rejectsBadIdentityPositionAndMissingOwnerOrParent() {
    assertError(ErrorCode.INVALID_INPUT, () -> command("标题", "bad", null, null));
    assertError(ErrorCode.INVALID_INPUT, () -> command("标题", null, "bad", null));
    assertError(ErrorCode.INVALID_INPUT, () -> command("标题", null, null, -1));
    when(navigation.lockOwner(OWNER)).thenReturn(false);
    assertError(
        ErrorCode.NOT_FOUND, () -> service.create(OWNER, command("标题", OPERATION, null, null)));
    verify(documents, never()).insert(any());
    when(navigation.lockOwner(OWNER)).thenReturn(true);
    assertError(
        ErrorCode.NOT_FOUND,
        () ->
            service.create(
                OWNER, command("标题", OPERATION, "44444444-4444-4444-8444-444444444444", null)));
    verify(receipts, never()).insert(any(), any(), any());
  }

  @Test
  void doesNotConfirmSuccessWhenReceiptOrNavigationStorageFails() {
    doThrow(new IllegalStateException("receipt unavailable"))
        .when(receipts)
        .insert(any(), any(), any());
    assertThatThrownBy(() -> service.create(OWNER, command("标题", OPERATION, null, 0)))
        .isInstanceOf(IllegalStateException.class)
        .hasMessage("receipt unavailable");
  }

  private CreateDocumentCommand command(
      String title, String operationId, String parentId, Integer position) {
    EditorNode paragraph =
        TiptapNodes.node("paragraph", Map.of("blockId", "p"), null, List.of(), null);
    DocumentContent content =
        new DocumentContent(4, TiptapNodes.node("doc", null, null, List.of(paragraph), null));
    return new CreateDocumentCommand(title, content, operationId, parentId, position);
  }

  private void assertError(ErrorCode code, ThrowingCallable action) {
    assertThatThrownBy(action)
        .isInstanceOfSatisfying(
            BusinessException.class, error -> assertThat(error.getCode()).isEqualTo(code));
  }
}
