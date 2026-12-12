package com.donts.backend.knowledge.contentasset;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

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
   * 模拟可选附件 API 的容器入口。
   */
  @SuppressWarnings("unchecked")
  private final ObjectProvider<AssetApi> provider = mock(ObjectProvider.class);

  /**
   * 模拟附件归属查询，不读取对象字节。
   */
  private final AssetApi assets = mock(AssetApi.class);

  /**
   * 模拟文档读写。
   */
  private final DocumentRepository documents = mock(DocumentRepository.class);

  /**
   * 固定测试时间，避免修订断言依赖系统时钟。
   */
  private final Clock clock = Clock.fixed(Instant.parse("2026-11-07T00:00:00Z"), ZoneOffset.UTC);

  /**
   * 校验附件归属和图片类型。
   */
  private final DocumentAssetValidator validator = new DocumentAssetValidator(provider);

  /**
   * 测试文档创建与保存，包括正文、资源和历史。
   */
  private final DocumentService service = new DocumentService(documents, clock, validator);

  @Test
  void createsWithOneOwnedMetadataQueryAndValidatesEveryImageUseBeforeWriting() {
    DocumentContent content = media();
    when(provider.getIfAvailable()).thenReturn(assets);
    when(assets.requireOwned("alice", List.of(FIRST, SECOND)))
        .thenReturn(
            Map.of(SECOND, asset(SECOND, "image/png"), FIRST, asset(FIRST, "application/pdf")));

    Document created = service.create("alice", "媒体文档", content);

    assertThat(created.content()).isEqualTo(content);
    InOrder order = inOrder(assets, documents);
    order.verify(assets).requireOwned("alice", List.of(FIRST, SECOND));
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
    when(assets.requireOwned("alice", List.of(FIRST, SECOND)))
        .thenThrow(new BusinessException(ErrorCode.NOT_FOUND));
    assertError(ErrorCode.NOT_FOUND, () -> service.create("alice", "媒体", media()));
    verifyNoInteractions(documents);
  }

  @Test
  void rejectsUnsupportedImageMetadataEvenWhenSameAssetFirstAppearsAsFile() {
    DocumentContent content =
        body(List.of(block("attachment", "file", FIRST), block("assetImage", "image", FIRST)));
    when(provider.getIfAvailable()).thenReturn(assets);
    when(assets.requireOwned("alice", List.of(FIRST)))
        .thenReturn(Map.of(FIRST, asset(FIRST, "image/svg+xml")));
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
    when(assets.requireOwned("alice", List.of(FIRST, SECOND)))
        .thenReturn(Map.of(SECOND, second, FIRST, first));
    CurrentActor actor = mock(CurrentActor.class);
    when(actor.requireUserId()).thenReturn("alice");
    ContentAssetController controller =
        new ContentAssetController(new ContentAssetService(service, validator), actor);

    assertThat(controller.list(current.id()).data()).containsExactly(first, second);
    InOrder order = inOrder(actor, documents, assets);
    order.verify(actor).requireUserId();
    order.verify(documents).findOwned("alice", current.id());
    order.verify(assets).requireOwned("alice", List.of(FIRST, SECOND));
    verify(documents, never()).update(any(), anyLong());
    verify(documents, never()).appendVersion(any());
  }

  @Test
  void sharedAssetsAreReadOnceButLaterDeclarationsAreStillValidated() {
    when(provider.getIfAvailable()).thenReturn(assets);
    AssetView first = asset(FIRST, "application/pdf");
    AssetView second = asset(SECOND, "image/png");
    when(assets.requireOwned("alice", List.of(FIRST, SECOND)))
        .thenReturn(Map.of(FIRST, first, SECOND, second));
    assertThat(validator.validateBatchOwned("alice", java.util.Collections.nCopies(100, media())))
        .containsExactly(first, second);
    verify(assets).requireOwned("alice", List.of(FIRST, SECOND));
    DocumentContent invalid = body(List.of(block("assetImage", "not-an-image", FIRST)));
    assertError(
        ErrorCode.INVALID_INPUT,
        () -> validator.validateBatchOwned("alice", List.of(media(), invalid)));
  }

  @Test
  void initialInsertWritesReferencesAndProjectionsWithoutDeletingNonexistentRows() {
    DocumentMapper mapper = mock(DocumentMapper.class);
    ContentAssetMapper references = mock(ContentAssetMapper.class);
    ContentProjectionMapper projections = mock(ContentProjectionMapper.class);
    MybatisDocuments repository = new MybatisDocuments(mapper, references, projections);
    Document created = Document.create("alice", "媒体", media(), clock.instant());
    when(mapper.insert(any())).thenReturn(1);
    repository.insert(created);
    verify(references).insertCurrent("alice", created.id(), List.of(FIRST, SECOND));
    verify(projections).insertBlocks(eq("alice"), eq(created.id()), eq(0), anyList());
    verify(references, never()).deleteCurrent(anyString(), anyString());
    verify(projections, never()).deleteLinks(anyString(), anyString());
    verify(projections, never()).deleteBlocks(anyString(), anyString());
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
    when(mapper.appendVersion("alice", current.id(), 1L)).thenReturn(1);
    repository.appendVersion(current);
    order.verify(mapper).appendVersion("alice", current.id(), 1L);
    order.verify(references).insertVersion("alice", current.id(), 1, List.of(FIRST, SECOND));
  }

  @Test
  void missingCurrentRevisionAbortsBeforeHistoryReferenceWrite() {
    DocumentMapper mapper = mock(DocumentMapper.class);
    ContentAssetMapper references = mock(ContentAssetMapper.class);
    MybatisDocuments repository =
        new MybatisDocuments(mapper, references, mock(ContentProjectionMapper.class));
    Document current = Document.create("alice", "媒体", media(), clock.instant());
    when(mapper.appendVersion("alice", current.id(), 1L)).thenReturn(0);
    assertThatThrownBy(() -> repository.appendVersion(current))
        .isInstanceOf(IllegalStateException.class);
    verifyNoInteractions(references);
  }

  @Test
  void snapshotFailurePropagatesBeforeAnyHistoryReferenceWrite() {
    DocumentMapper mapper = mock(DocumentMapper.class);
    ContentAssetMapper references = mock(ContentAssetMapper.class);
    MybatisDocuments repository =
        new MybatisDocuments(mapper, references, mock(ContentProjectionMapper.class));
    doThrow(new IllegalStateException("snapshot failed"))
        .when(mapper)
        .appendVersion(anyString(), anyString(), anyLong());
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
    when(mapper.appendVersion("alice", changed.id(), 1L)).thenReturn(1);
    repository.appendVersion(changed);

    verify(references).deleteCurrent("alice", changed.id());
    verify(references, never()).insertCurrent(anyString(), anyString(), anyList());
    verify(references, never()).insertVersion(anyString(), anyString(), anyLong(), anyList());
    verify(mapper).appendVersion("alice", changed.id(), 1L);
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
    return AssetView.builder()
        .id(id)
        .fileName("资源")
        .contentType(type)
        .size(3)
        .sha256("a".repeat(64))
        .createdAt(clock.instant())
        .build();
  }

  private void assertError(ErrorCode expected, ThrowingCallable action) {
    assertThatThrownBy(action)
        .isInstanceOfSatisfying(
            BusinessException.class, error -> assertThat(error.getCode()).isEqualTo(expected));
  }
}
