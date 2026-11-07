package com.donts.backend.knowledge.contentasset;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.identity.api.CurrentActor;
import com.donts.backend.knowledge.api.content.TiptapNodes;
import com.donts.backend.knowledge.application.content.ContentAssetService;
import com.donts.backend.knowledge.application.content.DocumentAssetValidator;
import com.donts.backend.knowledge.application.document.DocumentService;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import com.donts.backend.knowledge.domain.document.model.Document;
import com.donts.backend.knowledge.domain.document.repository.DocumentRepository;
import com.donts.backend.knowledge.infrastructure.persistence.content.ContentAssetMapper;
import com.donts.backend.knowledge.infrastructure.persistence.document.DocumentMapper;
import com.donts.backend.knowledge.infrastructure.persistence.document.MybatisDocuments;
import com.donts.backend.knowledge.infrastructure.persistence.reference.ContentProjectionMapper;
import com.donts.backend.knowledge.interfaces.http.content.ContentAssetController;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.assertj.core.api.ThrowableAssert.ThrowingCallable;
import org.junit.jupiter.api.Test;
import org.mockito.InOrder;
import org.springframework.beans.factory.ObjectProvider;

class ContentAssetFlowTest {
  /**
   * 正文首现资源标识，符合原生资源的 UUID 契约。
   */
  private static final String FIRST = "11111111-1111-1111-1111-111111111111";

  /**
   * 正文后续资源标识，与首现资源保持不同身份。
   */
  private static final String SECOND = "22222222-2222-2222-2222-222222222222";

  /**
   * 可选附件公开边界的容器入口，不替换真实业务校验。
   */
  @SuppressWarnings("unchecked")
  private final ObjectProvider<AssetApi> provider = mock(ObjectProvider.class);

  /**
   * 批量归属查询的外部边界；不读取对象存储字节。
   */
  private final AssetApi assets = mock(AssetApi.class);

  /**
   * 文档存储边界，应用与资源校验使用真实实现。
   */
  private final DocumentRepository documents = mock(DocumentRepository.class);

  /**
   * 确定性的业务时钟，避免修订断言依赖系统时间。
   */
  private final Clock clock = Clock.fixed(Instant.parse("2026-11-07T00:00:00Z"), ZoneOffset.UTC);

  /**
   * 跨模块元数据归属和图片类型的真实校验入口。
   */
  private final DocumentAssetValidator validator = new DocumentAssetValidator(provider);

  /**
   * 实际创建和保存流程，包含正文校验、资源验证及历史调用。
   */
  private final DocumentService service = new DocumentService(documents, clock, validator);

  @Test
  void createsWithOneOwnedMetadataQueryAndValidatesEveryImageUseBeforeWriting() {
    DocumentContent content = media();
    when(provider.getIfAvailable()).thenReturn(assets);
    when(assets.listOwned("alice", List.of(FIRST, SECOND)))
        .thenReturn(List.of(asset(SECOND, "image/png"), asset(FIRST, "application/pdf")));

    Document created = service.create("alice", "媒体文档", content);

    assertThat(created.content()).isEqualTo(content);
    InOrder order = inOrder(assets, documents);
    order.verify(assets).listOwned("alice", List.of(FIRST, SECOND));
    order.verify(documents).insert(created);
    order.verify(documents).appendVersion(created);
    verify(assets, never()).read(anyString(), anyString());
  }

  @Test
  void ordinaryDocumentsWorkWithAssetsDisabledWithoutResolvingOptionalApi() {
    service.create("alice", "普通文档", plain());
    verifyNoInteractions(provider, assets);
    verify(documents).insert(any());
    verify(documents).appendVersion(any());
  }

  @Test
  void unavailableAssetsAndMissingOwnershipFailBeforeAnyWrite() {
    assertError(ErrorCode.DEPENDENCY_UNAVAILABLE, () -> service.create("alice", "媒体", media()));
    when(provider.getIfAvailable()).thenReturn(assets);
    when(assets.listOwned("alice", List.of(FIRST, SECOND)))
        .thenReturn(List.of(asset(FIRST, "application/pdf")));
    assertError(ErrorCode.NOT_FOUND, () -> service.create("alice", "媒体", media()));
    verifyNoInteractions(documents);
  }

  @Test
  void rejectsUnsupportedImageMetadataEvenWhenSameAssetFirstAppearsAsFile() {
    DocumentContent content =
        body(List.of(block("attachment", "file", FIRST), block("assetImage", "image", FIRST)));
    when(provider.getIfAvailable()).thenReturn(assets);
    when(assets.listOwned("alice", List.of(FIRST)))
        .thenReturn(List.of(asset(FIRST, "image/svg+xml")));
    assertError(ErrorCode.INVALID_INPUT, () -> service.create("alice", "媒体", content));
    verifyNoInteractions(documents);
  }

  @Test
  void authorizationAndRevisionConflictsPrecedeAssetLookupAndNeverAppendHistory() {
    Document current = Document.create("alice", "旧正文", plain(), clock.instant());
    when(documents.findOwned("alice", current.id())).thenReturn(Optional.of(current));
    assertError(
        ErrorCode.REVISION_CONFLICT, () -> service.save("alice", current.id(), 2, "媒体", media()));
    assertError(ErrorCode.NOT_FOUND, () -> service.save("bob", current.id(), 1, "媒体", media()));
    verifyNoInteractions(provider, assets);
    verify(documents, never()).update(any(), anyLong());
    verify(documents, never()).appendVersion(any());
  }

  @Test
  void contentAssetsUsesTrustedActorAndOneActiveDocumentSnapshotInReferenceOrder() {
    Document current = Document.create("alice", "媒体", media(), clock.instant());
    when(documents.findOwned("alice", current.id())).thenReturn(Optional.of(current));
    when(provider.getIfAvailable()).thenReturn(assets);
    AssetView first = asset(FIRST, "application/pdf");
    AssetView second = asset(SECOND, "image/png");
    when(assets.listOwned("alice", List.of(FIRST, SECOND))).thenReturn(List.of(second, first));
    CurrentActor actor = mock(CurrentActor.class);
    when(actor.requireUserId()).thenReturn("alice");
    ContentAssetController controller =
        new ContentAssetController(new ContentAssetService(service, validator), actor);

    assertThat(controller.list(current.id()).data()).containsExactly(first, second);
    InOrder order = inOrder(actor, documents, assets);
    order.verify(actor).requireUserId();
    order.verify(documents).findOwned("alice", current.id());
    order.verify(assets).listOwned("alice", List.of(FIRST, SECOND));
    verify(documents, never()).update(any(), anyLong());
    verify(documents, never()).appendVersion(any());
  }

  @Test
  void failedCasLeavesReferencesUntouchedAndSuccessfulWritesPublishOrderedReferences() {
    DocumentMapper mapper = mock(DocumentMapper.class);
    ContentAssetMapper references = mock(ContentAssetMapper.class);
    MybatisDocuments repository =
        new MybatisDocuments(mapper, references, mock(ContentProjectionMapper.class));
    Document current = Document.create("alice", "媒体", media(), clock.instant());
    assertThat(repository.update(current, 1)).isFalse();
    verifyNoInteractions(references);

    when(mapper.update(any(), eq(1L))).thenReturn(1);
    assertThat(repository.update(current, 1)).isTrue();
    InOrder order = inOrder(mapper, references);
    order.verify(mapper, times(2)).update(any(), eq(1L));
    order.verify(references).deleteCurrent("alice", current.id());
    order.verify(references).insertCurrent("alice", current.id(), List.of(FIRST, SECOND));
    repository.appendVersion(current);
    order.verify(mapper).appendVersion(any());
    order.verify(references).insertVersion("alice", current.id(), 1, List.of(FIRST, SECOND));
  }

  @Test
  void snapshotFailurePropagatesBeforeAnyHistoryReferenceWrite() {
    DocumentMapper mapper = mock(DocumentMapper.class);
    ContentAssetMapper references = mock(ContentAssetMapper.class);
    MybatisDocuments repository =
        new MybatisDocuments(mapper, references, mock(ContentProjectionMapper.class));
    doThrow(new IllegalStateException("snapshot failed")).when(mapper).appendVersion(any());
    assertThatThrownBy(
            () ->
                repository.appendVersion(Document.create("alice", "媒体", media(), clock.instant())))
        .isInstanceOf(IllegalStateException.class);
    verify(references, never()).insertVersion(anyString(), anyString(), anyLong(), anyList());
  }

  @Test
  void removingAllMediaClearsOnlyCurrentReferencesAndKeepsHistoricalReferences() {
    DocumentMapper mapper = mock(DocumentMapper.class);
    ContentAssetMapper references = mock(ContentAssetMapper.class);
    MybatisDocuments repository =
        new MybatisDocuments(mapper, references, mock(ContentProjectionMapper.class));
    Document changed = Document.create("alice", "普通正文", plain(), clock.instant());
    when(mapper.update(any(), eq(1L))).thenReturn(1);

    assertThat(repository.update(changed, 1)).isTrue();
    repository.appendVersion(changed);

    verify(references).deleteCurrent("alice", changed.id());
    verify(references, never()).insertCurrent(anyString(), anyString(), anyList());
    verify(references, never()).insertVersion(anyString(), anyString(), anyLong(), anyList());
    verify(mapper).appendVersion(any());
  }

  private DocumentContent media() {
    return body(
        List.of(
            block("attachment", "first", FIRST),
            block("assetImage", "second", SECOND),
            block("attachment", "again", FIRST)));
  }

  private EditorNode block(String type, String blockId, String assetId) {
    return TiptapNodes.node(
        type,
        Map.of(
            "blockId",
            blockId,
            "assetId",
            assetId,
            "filename",
            "资源",
            "mimeType",
            SECOND.equals(assetId) ? "image/png" : "application/pdf",
            "size",
            3,
            "alt",
            "资源说明"),
        null,
        null,
        null);
  }

  private DocumentContent body(List<EditorNode> blocks) {
    return new DocumentContent(4, TiptapNodes.node("doc", null, null, blocks, null));
  }

  private DocumentContent plain() {
    return body(
        List.of(TiptapNodes.node("paragraph", Map.of("blockId", "plain"), null, List.of(), null)));
  }

  private AssetView asset(String id, String type) {
    return new AssetView(id, "资源", type, 3, "a".repeat(64), clock.instant());
  }

  private void assertError(ErrorCode expected, ThrowingCallable action) {
    assertThatThrownBy(action)
        .isInstanceOfSatisfying(
            BusinessException.class, error -> assertThat(error.getCode()).isEqualTo(expected));
  }
}
