package com.donts.backend.knowledge.attachment;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.api.content.TiptapNodes;
import com.donts.backend.knowledge.application.attachment.DocumentAttachmentService;
import com.donts.backend.knowledge.application.content.DocumentAssetValidator;
import com.donts.backend.knowledge.application.document.DocumentService;
import com.donts.backend.knowledge.domain.attachment.model.DocumentAttachment;
import com.donts.backend.knowledge.domain.attachment.repository.DocumentAttachmentRepository;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import com.donts.backend.knowledge.domain.document.model.Document;
import com.donts.backend.knowledge.domain.document.repository.DocumentRepository;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.assertj.core.api.ThrowableAssert.ThrowingCallable;
import org.junit.jupiter.api.Test;
import org.mockito.InOrder;

class DocumentAttachmentFlowTest {
  /**
   * 固定测试时间，用于记录附件绑定时刻。
   */
  private final Clock clock = Clock.fixed(Instant.parse("2026-11-07T00:00:00Z"), ZoneOffset.UTC);

  /**
   * 模拟文档读写。
   */
  private final DocumentRepository documents = mock(DocumentRepository.class);

  /**
   * 模拟正文资源校验；媒体校验另有测试。
   */
  private final DocumentAssetValidator assetValidator = mock(DocumentAssetValidator.class);

  /**
   * 模拟附件 API，测试无需对象存储。
   */
  private final AssetApi assets = mock(AssetApi.class);

  /**
   * 模拟附件关联读写和账号锁。
   */
  private final DocumentAttachmentRepository attachments = mock(DocumentAttachmentRepository.class);

  /**
   * 组合验证文档归属校验与附件关联流程。
   */
  private final DocumentAttachmentService service =
      new DocumentAttachmentService(
          new DocumentService(documents, clock, assetValidator), assets, attachments, clock);

  /**
   * 当前账号可访问的文档。
   */
  private final Document document =
      Document.create(
          "alice",
          "文档",
          new DocumentContent(
              4,
              TiptapNodes.node(
                  "doc",
                  null,
                  null,
                  List.of(
                      TiptapNodes.node(
                          "paragraph",
                          Map.of("blockId", "attachment-block"),
                          null,
                          List.of(),
                          null)),
                  null)),
          clock.instant());

  @Test
  void bindsOwnedAssetAfterOwnerLockAndActiveDocumentCheckWithoutChangingBody() {
    prepare();
    AssetView asset = asset("asset-1");
    when(assets.get("alice", asset.id())).thenReturn(asset);
    when(attachments.listAssetIds("alice", document.id(), 101)).thenReturn(List.of());

    assertThat(service.bind("alice", document.id(), asset.id())).isEqualTo(asset);
    InOrder order = inOrder(attachments, documents, assets);
    order.verify(attachments).lockOwner("alice");
    order.verify(documents).existsActiveOwned("alice", document.id());
    order.verify(assets).get("alice", asset.id());
    order.verify(attachments).listAssetIds("alice", document.id(), 101);
    order
        .verify(attachments)
        .bind(new DocumentAttachment("alice", document.id(), asset.id(), clock.instant()));
    verify(documents, never()).findOwned(anyString(), anyString());
    verify(documents, never()).update(any(), anyLong());
    verify(documents, never()).appendVersion(any());
  }

  @Test
  void duplicateBindingRemainsIdempotentEvenAtTheHundredAssetLimit() {
    prepare();
    List<String> ids = hundredIds();
    when(assets.get("alice", "asset-0")).thenReturn(asset("asset-0"));
    when(attachments.listAssetIds("alice", document.id(), 101)).thenReturn(ids);

    assertThat(service.bind("alice", document.id(), "asset-0")).isEqualTo(asset("asset-0"));
    verify(attachments, never()).bind(any());
  }

  @Test
  void listsInBindingOrderWithOneBatchMetadataCallAndNoPerAssetLookup() {
    prepare();
    List<String> ids = List.of("second-upload", "first-upload");
    List<AssetView> ordered = List.of(asset("second-upload"), asset("first-upload"));
    when(attachments.listAssetIds("alice", document.id(), 101)).thenReturn(ids);
    when(assets.listOwned("alice", ids)).thenReturn(ordered);

    assertThat(service.list("alice", document.id())).containsExactlyElementsOf(ordered);
    verify(assets).listOwned("alice", ids);
    verify(assets, never()).get(anyString(), anyString());
    verify(attachments, never()).lockOwner(anyString());
  }

  @Test
  void missingForeignOrTrashedDocumentRejectsAllAccessBeforeReadingAssets() {
    when(attachments.lockOwner("alice")).thenReturn(true);
    when(documents.existsActiveOwned("alice", document.id())).thenReturn(false);

    assertError(ErrorCode.NOT_FOUND, () -> service.list("alice", document.id()));
    assertError(ErrorCode.NOT_FOUND, () -> service.bind("alice", document.id(), "asset-1"));
    assertError(ErrorCode.NOT_FOUND, () -> service.unbind("alice", document.id(), "asset-1"));
    verify(documents, never()).findOwned(anyString(), anyString());
    verify(assets, never()).get(anyString(), anyString());
    verify(assets, never()).listOwned(anyString(), anyList());
    verify(attachments, never()).listAssetIds(anyString(), anyString(), anyInt());
    verify(attachments, never()).bind(any());
    verify(attachments, never()).unbind(anyString(), anyString(), anyString());
  }

  @Test
  void foreignOrMissingAssetCannotBeBoundOrUnbound() {
    prepare();
    when(assets.get("alice", "foreign-asset"))
        .thenThrow(new BusinessException(ErrorCode.NOT_FOUND));

    assertError(ErrorCode.NOT_FOUND, () -> service.bind("alice", document.id(), "foreign-asset"));
    assertError(ErrorCode.NOT_FOUND, () -> service.unbind("alice", document.id(), "foreign-asset"));
    verify(attachments, never()).bind(any());
    verify(attachments, never()).unbind(anyString(), anyString(), anyString());
  }

  @Test
  void newBindingPastTheLimitOrInvalidAssetIdCannotWriteAnything() {
    prepare();
    when(assets.get("alice", "new-asset")).thenReturn(asset("new-asset"));
    when(attachments.listAssetIds("alice", document.id(), 101)).thenReturn(hundredIds());

    assertError(ErrorCode.INVALID_INPUT, () -> service.bind("alice", document.id(), "new-asset"));
    assertError(ErrorCode.INVALID_INPUT, () -> service.bind("alice", document.id(), null));
    assertError(ErrorCode.INVALID_INPUT, () -> service.bind("alice", document.id(), " "));
    verify(attachments, never()).bind(any());
  }

  @Test
  void unbindDeletesOnlyTheExactLinkAndNeverTheDocumentOrAsset() {
    prepare();
    when(assets.get("alice", "asset-1")).thenReturn(asset("asset-1"));

    service.unbind("alice", document.id(), "asset-1");
    verify(attachments).unbind("alice", document.id(), "asset-1");
    verify(documents, never()).update(any(), anyLong());
    verify(documents, never()).appendVersion(any());
    verify(assets, never()).upload(anyString(), anyString(), anyString(), any());
    verify(assets, never()).read(anyString(), anyString());
  }

  @Test
  void failedLinkWritePropagatesSoTheBindingTransactionCanRollBack() {
    prepare();
    when(assets.get("alice", "asset-1")).thenReturn(asset("asset-1"));
    when(attachments.listAssetIds("alice", document.id(), 101)).thenReturn(List.of());
    IllegalStateException failure = new IllegalStateException("database unavailable");
    doThrow(failure).when(attachments).bind(any());

    assertThatThrownBy(() -> service.bind("alice", document.id(), "asset-1")).isSameAs(failure);
  }

  private void prepare() {
    when(attachments.lockOwner("alice")).thenReturn(true);
    when(documents.existsActiveOwned("alice", document.id())).thenReturn(true);
  }

  private AssetView asset(String id) {
    return AssetView.builder()
        .id(id)
        .fileName(id + ".txt")
        .contentType("text/plain")
        .size(1)
        .sha256("a".repeat(64))
        .createdAt(clock.instant())
        .build();
  }

  private List<String> hundredIds() {
    List<String> ids = new ArrayList<>();
    for (int index = 0; index < 100; index++) {
      ids.add("asset-" + index);
    }
    return ids;
  }

  private void assertError(ErrorCode code, ThrowingCallable action) {
    assertThatThrownBy(action)
        .isInstanceOfSatisfying(
            BusinessException.class, error -> assertThat(error.getCode()).isEqualTo(code));
  }
}
