package com.donts.backend.capture.workflow;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.capture.application.workflow.CaptureWorkflowService;
import com.donts.backend.capture.application.workflow.dto.*;
import com.donts.backend.capture.application.workflow.port.CaptureWorkflowStore;
import com.donts.backend.capture.application.workflow.port.CaptureWorkflowStore.BatchReplay;
import com.donts.backend.capture.application.workflow.port.CaptureWorkflowStore.ConfirmationReplay;
import com.donts.backend.capture.application.workflow.port.CaptureWorkflowStore.StoredPreview;
import com.donts.backend.capture.domain.model.Capture;
import com.donts.backend.capture.domain.model.CaptureInput;
import com.donts.backend.capture.domain.model.CaptureSource;
import com.donts.backend.capture.domain.repository.CaptureRepository;
import com.donts.backend.capture.domain.workflow.model.CaptureBatchAction;
import com.donts.backend.capture.domain.workflow.model.CapturePreviewMode;
import com.donts.backend.capture.domain.workflow.model.CaptureSelection;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.api.KnowledgeApi.DocumentSnapshot;
import com.donts.backend.knowledge.api.content.TiptapNodes;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNodeType;
import com.donts.backend.knowledge.domain.content.editor.model.media.AssetImageNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.DocNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.HeadingNode;
import com.donts.backend.knowledge.domain.content.model.ContentAssetReference;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.ObjectProvider;

class CaptureWorkflowFlowTest {
  /**
   * 模拟卡片读写和锁。
   */
  private final CaptureRepository cards = mock(CaptureRepository.class);

  /**
   * 模拟预览和成功回执存储。
   */
  private final CaptureWorkflowStore workflows = mock(CaptureWorkflowStore.class);

  /**
   * 可选资源模块，不含资源的材料整理不要求启用附件。
   */
  @SuppressWarnings("unchecked")
  private final ObjectProvider<AssetApi> assets = mock(ObjectProvider.class);

  /**
   * 模拟知识模块 API。
   */
  private final KnowledgeApi knowledge = mock(KnowledgeApi.class);

  /**
   * 固定测试时间。
   */
  private final Instant now = Instant.parse("2026-11-07T08:00:00Z");

  /**
   * 被测预览、确认和批处理流程。
   */
  private final CaptureWorkflowService service =
      new CaptureWorkflowService(
          cards, workflows, assets, knowledge, Clock.fixed(now, ZoneOffset.UTC));

  @Test
  void batchKeepsExistingTrashedTargetsWhenNoCardAddsThem() {
    Capture original = prepare("保留已回收目标");
    Capture linked = original.withDocuments(1, List.of(target()), now);
    when(cards.findOwned("alice", linked.id())).thenReturn(Optional.of(linked));
    when(cards.update(any(Capture.class), anyLong())).thenReturn(true);
    when(knowledge.requireActiveDocuments("alice", List.of(target())))
        .thenThrow(new BusinessException(ErrorCode.NOT_FOUND));

    assertThat(
            service
                .batch(
                    "alice",
                    new BatchInput(
                        operation(),
                        List.of(new CaptureSelection(linked.id(), 2)),
                        CaptureBatchAction.LINK,
                        List.of(target())))
                .items()
                .getFirst()
                .revision())
        .isEqualTo(3);

    verify(knowledge, never()).requireActiveDocuments("alice", List.of(target()));
  }

  @Test
  void frozenPreviewReplaysSameBlockIdsAfterMaterialChanges() {
    Capture card = prepare("冻结原文");
    PreviewInput input = createInput(card);
    PreviewResponse first = service.preview("alice", input);
    ArgumentCaptor<String> hash = ArgumentCaptor.forClass(String.class);
    verify(workflows).insertPreview(anyString(), anyString(), hash.capture(), any());
    when(workflows.findPreview("alice", operation()))
        .thenReturn(Optional.of(new StoredPreview(hash.getValue(), first)));
    when(cards.findOwned("alice", card.id()))
        .thenReturn(Optional.of(card.edit(1, true, "已编辑", false, null, now)));

    assertThat(service.preview("alice", input)).isEqualTo(first);
    verify(workflows, times(1)).insertPreview(anyString(), anyString(), anyString(), any());
  }

  @Test
  void resourcePreviewUsesOwnedMetadataAndPersistsNativePayloadWithoutRemoteReads() {
    String assetId = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
    Capture card =
        Capture.create(
            "alice",
            new CaptureInput(
                operation(), "图像材料", CaptureSource.WEB, null, null, null, List.of(assetId)),
            now);
    when(cards.lockOwner("alice")).thenReturn(true);
    when(cards.findOwned("alice", card.id())).thenReturn(Optional.of(card));
    AssetApi api = mock(AssetApi.class);
    when(assets.getIfAvailable()).thenReturn(api);
    when(api.listOwned("alice", List.of(assetId)))
        .thenReturn(
            List.of(
                AssetView.builder()
                    .id(assetId)
                    .fileName("image.png")
                    .contentType("image/png")
                    .size(123)
                    .sha256("0".repeat(64))
                    .createdAt(now)
                    .build()));

    PreviewResponse result = service.preview("alice", createInput(card));

    assertThat(result.content().editor()).isInstanceOf(DocNode.class);
    assertThat(result.content().editor().children().getFirst()).isInstanceOf(HeadingNode.class);
    assertThat(result.content().editor().children())
        .filteredOn(node -> node.type() == EditorNodeType.ASSET_IMAGE)
        .singleElement()
        .isInstanceOf(AssetImageNode.class);
    assertThat(result.content().assetReferences())
        .extracting(ContentAssetReference::assetId)
        .containsExactly(assetId);
    assertThat(
            JsonUtils.toJson(JsonUtils.fromJson(JsonUtils.toJson(result), PreviewResponse.class)))
        .isEqualTo(JsonUtils.toJson(result));
    verify(api).listOwned("alice", List.of(assetId));
    verify(api, never()).read(anyString(), anyString());
  }

  @Test
  void batchSuccessfulReplayDoesNotReapplyAfterCardChanges() {
    Capture card = prepare("批处理原回执");
    when(cards.update(any(Capture.class), anyLong())).thenReturn(true);
    BatchInput request =
        new BatchInput(
            operation(),
            List.of(new CaptureSelection(card.id(), 1)),
            CaptureBatchAction.ARCHIVE,
            null);
    BatchReceipt first = service.batch("alice", request);
    ArgumentCaptor<String> hash = ArgumentCaptor.forClass(String.class);
    verify(workflows).recordBatch(anyString(), anyString(), hash.capture(), any());
    when(workflows.findBatch("alice", operation()))
        .thenReturn(Optional.of(new BatchReplay(hash.getValue(), first)));

    assertThat(service.batch("alice", request)).isEqualTo(first);
    verify(cards, times(1)).update(any(Capture.class), anyLong());
    assertThatThrownBy(
            () ->
                service.batch(
                    "alice",
                    new BatchInput(operation(), request.items(), CaptureBatchAction.TRASH, null)))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.OPERATION_CONFLICT));
  }

  @Test
  void previewPreservesLiteralRawNoteAndSourceAndDoesNotCreateDocument() {
    Capture card = prepare("原始 **材料**\n第二行");
    PreviewResponse preview = service.preview("alice", createInput(card));

    assertThat(preview.content().schemaVersion()).isEqualTo(4);
    assertThat(preview.content().plainText()).contains("原始 **材料**", "第二行", "备注", "来源");
    assertThat(preview.expiresAt()).isEqualTo(now.plusSeconds(1800));
    assertThat(preview.mode()).isEqualTo("create");
    verify(knowledge, never())
        .createDocument(anyString(), anyString(), anyString(), any(), any(), any());
    verify(assets, never()).getIfAvailable();
    verify(workflows)
        .insertPreview(anyString(), anyString(), anyString(), any(PreviewResponse.class));
  }

  @Test
  void appendPreviewKeepsOriginalNativeNodesAndRejectsStaleTargetRevision() {
    Capture card = prepare("追加材料");
    DocumentContent original = content("existing-block", "原有正文");
    when(knowledge.readSnapshot("alice", target()))
        .thenReturn(
            DocumentSnapshot.builder()
                .id(target())
                .title("保留目标标题")
                .content(original)
                .revision(5)
                .updatedAt(now)
                .tags(List.of())
                .build());
    PreviewInput request =
        PreviewInput.builder()
            .clientOperationId(operation())
            .mode(CapturePreviewMode.APPEND)
            .items(List.of(new CaptureSelection(card.id(), 1)))
            .title(null)
            .parentId(null)
            .position(null)
            .targetDocumentId(target())
            .targetBaseRevision(5L)
            .build();

    PreviewResponse preview = service.preview("alice", request);

    assertThat(preview.title()).isEqualTo("保留目标标题");
    assertThat(preview.content().editor().children().getFirst())
        .isEqualTo(original.editor().children().getFirst());
    assertThat(preview.content().plainText()).contains("原有正文", "追加材料");
    assertThat(preview.targetBaseRevision()).isEqualTo(5);
    when(knowledge.readSnapshot("alice", target()))
        .thenReturn(
            DocumentSnapshot.builder()
                .id(target())
                .title("新目标")
                .content(original)
                .revision(6)
                .updatedAt(now)
                .tags(List.of())
                .build());
    assertThatThrownBy(() -> service.preview("alice", request))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.REVISION_CONFLICT));
  }

  @Test
  void confirmationUsesFrozenContentAndStoresReceiptAfterAllCardChanges() {
    Capture card = prepare("确认原文");
    PreviewResponse preview = service.preview("alice", createInput(card));
    when(workflows.findPreview("alice", operation()))
        .thenReturn(Optional.of(new StoredPreview("hash", preview)));
    when(cards.update(any(Capture.class), anyLong())).thenReturn(true);
    when(knowledge.createDocument(
            "alice", operation(), preview.title(), preview.content(), null, null))
        .thenReturn(
            DocumentSnapshot.builder()
                .id(target())
                .title(preview.title())
                .content(preview.content())
                .revision(1)
                .updatedAt(now)
                .tags(List.of())
                .build());

    ConfirmationReceipt receipt = service.confirm("alice", operation(), preview.digest());

    assertThat(receipt.documentId()).isEqualTo(target());
    assertThat(receipt.items().getFirst().revision()).isEqualTo(2);
    assertThat(receipt.items().getFirst().organizationState()).isEqualTo("organized");
    verify(cards).replaceDocumentLinks("alice", card.id(), List.of(target()));
    verify(workflows).recordConfirmation("alice", operation(), preview.digest(), receipt);
  }

  @Test
  void confirmedReplaySkipsExpiryAndCurrentCardOrDocumentChecks() {
    ConfirmationReceipt receipt = new ConfirmationReceipt(target(), 1, List.of());
    when(cards.lockOwner("alice")).thenReturn(true);
    when(workflows.findConfirmation("alice", operation()))
        .thenReturn(Optional.of(new ConfirmationReplay("a".repeat(64), receipt)));

    assertThat(service.confirm("alice", operation(), "a".repeat(64))).isEqualTo(receipt);

    verify(workflows, never()).findPreview("alice", operation());
    verify(cards, never()).findOwned(anyString(), anyString());
    verify(knowledge, never()).readSnapshot(anyString(), anyString());
  }

  @Test
  void appendConfirmationUsesDocumentCasAndFailureDoesNotMutateCards() {
    Capture card = prepare("追加失败时保留");
    DocumentContent original = content("original", "原文");
    when(knowledge.readSnapshot("alice", target()))
        .thenReturn(
            DocumentSnapshot.builder()
                .id(target())
                .title("原标题")
                .content(original)
                .revision(5)
                .updatedAt(now)
                .tags(List.of())
                .build());
    PreviewResponse preview =
        service.preview(
            "alice",
            PreviewInput.builder()
                .clientOperationId(operation())
                .mode(CapturePreviewMode.APPEND)
                .items(List.of(new CaptureSelection(card.id(), 1)))
                .title(null)
                .parentId(null)
                .position(null)
                .targetDocumentId(target())
                .targetBaseRevision(5L)
                .build());
    when(workflows.findPreview("alice", operation()))
        .thenReturn(Optional.of(new StoredPreview("hash", preview)));
    when(knowledge.saveDocument("alice", target(), 5, "原标题", preview.content()))
        .thenThrow(new BusinessException(ErrorCode.REVISION_CONFLICT));

    String operationId = operation();
    String digest = preview.digest();
    assertThatThrownBy(() -> service.confirm("alice", operationId, digest))
        .isInstanceOf(BusinessException.class);

    verify(cards, never()).update(any(Capture.class), anyLong());
    verify(workflows, never()).recordConfirmation(anyString(), anyString(), anyString(), any());
  }

  @Test
  void expiredOrChangedPreviewFailsBeforeDocumentCreation() {
    Capture card = prepare("过期保护");
    PreviewResponse preview = service.preview("alice", createInput(card));
    when(workflows.findPreview("alice", operation()))
        .thenReturn(Optional.of(new StoredPreview("hash", preview)));
    CaptureWorkflowService later =
        new CaptureWorkflowService(
            cards,
            workflows,
            assets,
            knowledge,
            Clock.fixed(now.plusSeconds(1801), ZoneOffset.UTC));
    assertThatThrownBy(() -> later.confirm("alice", operation(), preview.digest()))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.INVALID_INPUT));
    when(cards.findOwned("alice", card.id()))
        .thenReturn(Optional.of(card.edit(1, true, "新标题", false, null, now)));
    String operationId = operation();
    String digest = preview.digest();
    assertThatThrownBy(() -> service.confirm("alice", operationId, digest))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.REVISION_CONFLICT));
    verify(knowledge, never())
        .createDocument(anyString(), anyString(), anyString(), any(), any(), any());
  }

  @Test
  void batchValidatesEveryRevisionBeforeWritingAndRejectsDuplicateSelection() {
    Capture first = prepare("第一份");
    Capture second =
        Capture.create(
            "alice",
            new CaptureInput(operation(), "第二份", CaptureSource.WEB, null, null, null, List.of()),
            now);
    when(cards.findOwned("alice", second.id())).thenReturn(Optional.of(second));
    BatchInput input =
        new BatchInput(
            operation(),
            List.of(new CaptureSelection(first.id(), 1), new CaptureSelection(second.id(), 2)),
            CaptureBatchAction.ARCHIVE,
            null);

    assertThatThrownBy(() -> service.batch("alice", input)).isInstanceOf(BusinessException.class);

    verify(cards, never()).update(any(Capture.class), anyLong());
    String operationId = operation();
    List<CaptureSelection> duplicateSelections =
        List.of(new CaptureSelection(first.id(), 1), new CaptureSelection(first.id(), 1));
    assertThatThrownBy(
            () ->
                new BatchInput(operationId, duplicateSelections, CaptureBatchAction.ARCHIVE, null))
        .isInstanceOf(BusinessException.class);
  }

  @Test
  void batchAddsOwnedTargetsPreservingPriorLinksAndReturnsOriginalReplay() {
    Capture card = prepare("批量关联");
    Capture linked = card.withDocuments(1, List.of("bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"), now);
    when(cards.findOwned("alice", card.id())).thenReturn(Optional.of(linked));
    when(cards.update(any(Capture.class), anyLong())).thenReturn(true);
    BatchInput request =
        new BatchInput(
            operation(),
            List.of(new CaptureSelection(card.id(), 2)),
            CaptureBatchAction.LINK,
            List.of(target()));

    assertThat(service.batch("alice", request).items().getFirst().revision()).isEqualTo(3);

    ArgumentCaptor<List<String>> links = ArgumentCaptor.captor();
    verify(cards).replaceDocumentLinks(anyString(), anyString(), links.capture());
    assertThat(links.getValue())
        .containsExactlyInAnyOrder(target(), "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb");
    verify(knowledge).requireActiveDocuments("alice", List.of(target()));
  }

  private Capture prepare(String text) {
    Capture capture =
        Capture.create(
            "alice",
            new CaptureInput(
                operation(),
                text,
                CaptureSource.WEB,
                "https://example.com/source",
                null,
                "备注",
                List.of()),
            now);
    when(cards.lockOwner("alice")).thenReturn(true);
    when(cards.findOwned("alice", capture.id())).thenReturn(Optional.of(capture));
    return capture;
  }

  private PreviewInput createInput(Capture capture) {
    return PreviewInput.builder()
        .clientOperationId(operation())
        .mode(CapturePreviewMode.CREATE)
        .items(List.of(new CaptureSelection(capture.id(), 1)))
        .title("整理页面")
        .parentId(null)
        .position(null)
        .targetDocumentId(null)
        .targetBaseRevision(null)
        .build();
  }

  private DocumentContent content(String blockId, String text) {
    EditorNode paragraph =
        TiptapNodes.node(
            "paragraph",
            Map.of("blockId", blockId),
            null,
            List.of(TiptapNodes.node("text", null, text, null, null)),
            null);
    return new DocumentContent(4, TiptapNodes.node("doc", null, null, List.of(paragraph), null));
  }

  private String operation() {
    return "cccccccc-cccc-cccc-cccc-cccccccccccc";
  }

  private String target() {
    return "dddddddd-dddd-dddd-dddd-dddddddddddd";
  }
}
