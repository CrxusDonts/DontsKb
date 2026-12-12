package com.donts.backend.capture.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.donts.backend.capture.application.dto.CaptureCreateResult;
import com.donts.backend.capture.application.dto.CaptureDetailView;
import com.donts.backend.capture.application.dto.CaptureListPage;
import com.donts.backend.capture.application.dto.CapturePromoteResult;
import com.donts.backend.capture.application.dto.CaptureStatsView;
import com.donts.backend.capture.domain.model.CaptureCreationInput;
import com.donts.backend.capture.domain.model.CaptureKind;
import com.donts.backend.capture.domain.model.CaptureListQuery;
import com.donts.backend.capture.domain.model.CapturePatch;
import com.donts.backend.capture.domain.model.CaptureViewType;
import com.donts.backend.capture.domain.model.ClientSnapshotDraft;
import com.donts.backend.capture.domain.model.TagOrigin;
import com.donts.backend.capture.domain.snapshot.model.CaptureSnapshot;
import com.donts.backend.capture.domain.snapshot.model.SnapshotOrigin;
import com.donts.backend.capture.domain.snapshot.model.SnapshotStatus;
import com.donts.backend.capture.support.InMemoryCaptureHarness;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.domain.content.editor.model.media.AssetImageNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.BlockquoteNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.HeadingNode;
import com.donts.backend.knowledge.domain.content.model.ContentAssetReference;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.Test;

class CaptureCommandAndQueryFlowTest {
  private static final String OWNER = "00000000-0000-4000-8000-000000000099";

  @Test
  void classifiesKindsDecodesImageDimensionsAndReplaysIdempotently() throws Exception {
    InMemoryCaptureHarness harness = new InMemoryCaptureHarness();

    BufferedImage image = new BufferedImage(320, 180, BufferedImage.TYPE_INT_RGB);
    ByteArrayOutputStream out = new ByteArrayOutputStream();
    ImageIO.write(image, "png", out);
    String imageAssetId = harness.assetApi.seed(OWNER, "shot.png", "image/png", out.toByteArray());

    String opId1 = "00000000-0000-4000-8000-000000000001";
    CaptureCreationInput imageOnlyInput =
        CaptureCreationInput.builder()
            .clientOperationId(opId1)
            .assetIds(List.of(imageAssetId))
            .tags(List.of("设计", "UI"))
            .entry("初版草图记录")
            .build();
    CaptureCreateResult first = harness.commands.create(OWNER, imageOnlyInput);
    // 回执已提交。让测试存储无法再提供原图，重放必须仍返回已有卡片。
    harness.assetApi.discardUnreferenced(OWNER, imageAssetId);
    CaptureCreateResult replay = harness.commands.create(OWNER, imageOnlyInput);

    assertThat(replay).isEqualTo(first);
    assertThat(first.capture().kind()).isEqualTo("image");
    assertThat(first.capture().assets()).hasSize(1);
    assertThat(first.capture().assets().getFirst().width()).isEqualTo(320);
    assertThat(first.capture().assets().getFirst().height()).isEqualTo(180);
    assertThat(first.capture().entries()).hasSize(1);
    assertThat(first.capture().entries().getFirst().body()).isEqualTo("初版草图记录");
    assertThat(first.capture().snapshot()).isNull();
    assertThat(first.capture().enrichment().status()).isEqualTo("pending");
    assertThat(harness.workerSignal.enrichmentSignals.get()).isEqualTo(1);

    // Same operation id with different payload -> OPERATION_CONFLICT
    CaptureCreationInput conflicting =
        CaptureCreationInput.builder()
            .clientOperationId(opId1)
            .rawText("改动后的内容")
            .assetIds(List.of(imageAssetId))
            .build();
    assertThatThrownBy(() -> harness.commands.create(OWNER, conflicting))
        .isInstanceOfSatisfying(
            BusinessException.class,
            err -> assertThat(err.getCode()).isEqualTo(ErrorCode.OPERATION_CONFLICT));
  }

  @Test
  void extensionSnapshotSchedulesReadyWhenNoCoverAndPendingWhenCoverNeedsFetch() {
    InMemoryCaptureHarness harness = new InMemoryCaptureHarness();

    ClientSnapshotDraft fullDraft =
        ClientSnapshotDraft.builder()
            .title("扩展正文标题")
            .siteName("Example")
            .author("作者甲")
            .readableMarkdown("这是浏览器扩展直传的干净主文 Markdown。")
            .build();
    CaptureCreationInput extNoCover =
        CaptureCreationInput.builder()
            .clientOperationId("00000000-0000-4000-8000-000000000010")
            .rawText("https://example.com/no-cover")
            .clientSnapshot(fullDraft)
            .build();
    CaptureCreateResult noCoverRes = harness.commands.create(OWNER, extNoCover);
    assertThat(noCoverRes.capture().kind()).isEqualTo("link");
    assertThat(noCoverRes.capture().snapshot().status()).isEqualTo("ready");
    assertThat(noCoverRes.capture().snapshot().origin()).isEqualTo("extension");
    assertThat(noCoverRes.capture().snapshot().readableMarkdown())
        .isEqualTo("这是浏览器扩展直传的干净主文 Markdown。");
    assertThat(harness.workerSignal.snapshotSignals.get()).isZero();
    assertThat(harness.workerSignal.enrichmentSignals.get()).isEqualTo(1);

    ClientSnapshotDraft withCover =
        ClientSnapshotDraft.builder()
            .title("带封面文章")
            .coverImageUrl("https://cdn.example.com/cover.png")
            .readableMarkdown("带封面的扩展正文。")
            .build();
    CaptureCreationInput extWithCover =
        CaptureCreationInput.builder()
            .clientOperationId("00000000-0000-4000-8000-000000000011")
            .sourceUrl("https://example.com/with-cover")
            .rawText("摘录一段文字")
            .clientSnapshot(withCover)
            .build();
    CaptureCreateResult coverRes = harness.commands.create(OWNER, extWithCover);
    assertThat(coverRes.capture().kind()).isEqualTo("quote");
    assertThat(coverRes.capture().snapshot().status()).isEqualTo("pending");
    assertThat(coverRes.capture().snapshot().origin()).isEqualTo("extension");
    assertThat(harness.workerSignal.snapshotSignals.get()).isEqualTo(1);
  }

  @Test
  void supportsImmediatePatchTagUpgradeEntriesTimelineTrashRestoreAndDelete() {
    InMemoryCaptureHarness harness = new InMemoryCaptureHarness();

    CaptureCreateResult created =
        harness.commands.create(
            OWNER,
            CaptureCreationInput.builder()
                .clientOperationId("00000000-0000-4000-8000-000000000020")
                .rawText("初步想法正文")
                .build());
    String id = created.id();

    // Immediate partial patch without baseRevision succeeds and bumps revision
    CaptureDetailView pinned =
        harness.commands.patch(OWNER, id, new CapturePatch(true, "更新标题", true, null, null));
    assertThat(pinned.title()).isEqualTo("更新标题");
    assertThat(pinned.pinned()).isTrue();
    assertThat(pinned.revision()).isEqualTo(2L);

    // Optional baseRevision mismatch throws REVISION_CONFLICT
    assertThatThrownBy(
            () -> harness.commands.patch(OWNER, id, new CapturePatch(false, null, false, null, 1L)))
        .isInstanceOfSatisfying(
            BusinessException.class,
            err -> assertThat(err.getCode()).isEqualTo(ErrorCode.REVISION_CONFLICT));

    // AI tag upgraded to user tag on explicit user add, remove works across origins
    harness.captureRepo.replaceAiTags(
        OWNER, id, List.of("ai_only", "shared"), harness.clock.instant());
    CaptureDetailView afterAdd = harness.commands.addTag(OWNER, id, "shared");
    assertThat(afterAdd.tags())
        .anySatisfy(
            tag -> {
              assertThat(tag.name()).isEqualTo("shared");
              assertThat(tag.origin()).isEqualTo(TagOrigin.USER.getCode());
            });
    CaptureDetailView afterRemove = harness.commands.removeTag(OWNER, id, "ai_only");
    assertThat(afterRemove.tags()).extracting("name").containsExactly("shared");

    // Entries timeline CRUD
    CaptureDetailView withEntry = harness.commands.addEntry(OWNER, id, "第一条追记");
    assertThat(withEntry.entryCount()).isEqualTo(1);
    String entryId = withEntry.entries().getFirst().id();
    CaptureDetailView updatedEntry = harness.commands.updateEntry(OWNER, id, entryId, "修改后追记");
    assertThat(updatedEntry.entries().getFirst().body()).isEqualTo("修改后追记");
    CaptureDetailView afterEntryDelete = harness.commands.deleteEntry(OWNER, id, entryId);
    assertThat(afterEntryDelete.entryCount()).isZero();

    // Permanent delete requires trashed status first
    assertThatThrownBy(() -> harness.commands.deletePermanently(OWNER, id))
        .isInstanceOfSatisfying(
            BusinessException.class,
            err -> assertThat(err.getCode()).isEqualTo(ErrorCode.INVALID_INPUT));

    CaptureDetailView trashed = harness.commands.trash(OWNER, id);
    assertThat(trashed.trashedAt()).isNotNull();
    CaptureStatsView trashedStats = harness.queries.stats(OWNER);
    assertThat(trashedStats).isEqualTo(new CaptureStatsView(0, 0, 0, 1));

    CaptureDetailView restored = harness.commands.restore(OWNER, id);
    assertThat(restored.trashedAt()).isNull();
    harness.commands.trash(OWNER, id);
    harness.commands.deletePermanently(OWNER, id);
    assertThatThrownBy(() -> harness.queries.get(OWNER, id))
        .isInstanceOfSatisfying(
            BusinessException.class,
            err -> assertThat(err.getCode()).isEqualTo(ErrorCode.NOT_FOUND));
  }

  @Test
  void paginatesWithTamperProofCursorsSupportsRandomViewAndPromotesToV4Document() throws Exception {
    InMemoryCaptureHarness harness = new InMemoryCaptureHarness();

    BufferedImage img = new BufferedImage(100, 50, BufferedImage.TYPE_INT_RGB);
    ByteArrayOutputStream png = new ByteArrayOutputStream();
    ImageIO.write(img, "png", png);
    String assetId = harness.assetApi.seed(OWNER, "pic.png", "image/png", png.toByteArray());

    for (int i = 1; i <= 3; i++) {
      harness.clock.advance(Duration.ofSeconds(10));
      harness.commands.create(
          OWNER,
          CaptureCreationInput.builder()
              .clientOperationId(String.format("00000000-0000-4000-8000-00000000010%d", i))
              .rawText("卡片内容 " + i)
              .sourceUrl("https://example.com/item/" + i)
              .title("标题 " + i)
              .entry("追记 " + i)
              .assetIds(i == 3 ? List.of(assetId) : List.of())
              .clientSnapshot(
                  ClientSnapshotDraft.builder()
                      .siteName("Docs")
                      .author("Alice")
                      .readableMarkdown("正文段落 [资产](asset:00000000-0000-4000-8000-000000000001)")
                      .build())
              .build());
    }

    CaptureListPage page1 =
        harness.queries.list(
            OWNER, new CaptureListQuery(CaptureViewType.ALL, CaptureKind.QUOTE, null, "", null, 2));
    assertThat(page1.items()).hasSize(2);
    assertThat(page1.nextCursor()).isNotNull();
    assertThat(page1.items().getFirst().latestEntry().body()).isEqualTo("追记 3");

    CaptureListPage page2 =
        harness.queries.list(
            OWNER,
            new CaptureListQuery(
                CaptureViewType.ALL, CaptureKind.QUOTE, null, "", page1.nextCursor(), 2));
    assertThat(page2.items()).hasSize(1);
    assertThat(page2.nextCursor()).isNull();

    // Cursor bound to ALL/QUOTE cannot be replayed under PINNED
    assertThatThrownBy(
            () ->
                harness.queries.list(
                    OWNER,
                    new CaptureListQuery(
                        CaptureViewType.PINNED,
                        CaptureKind.QUOTE,
                        null,
                        "",
                        page1.nextCursor(),
                        2)))
        .isInstanceOfSatisfying(
            BusinessException.class,
            err -> assertThat(err.getCode()).isEqualTo(ErrorCode.INVALID_INPUT));

    CaptureListPage randomPage =
        harness.queries.list(
            OWNER, new CaptureListQuery(CaptureViewType.RANDOM, null, null, "", null, 2));
    assertThat(randomPage.items()).hasSize(2);
    assertThat(randomPage.nextCursor()).isNull();

    String cardWithAssetId = page1.items().getFirst().id();
    CapturePromoteResult promoted =
        harness.commands.promoteToDocument(
            OWNER, cardWithAssetId, "00000000-0000-4000-8000-000000000900", null, null, null);
    assertThat(promoted.title()).isEqualTo("标题 3");
    assertThat(harness.knowledgeApi.lastCreatedContent.schemaVersion()).isEqualTo(4);
    assertThat(harness.knowledgeApi.lastCreatedContent.editor().children())
        .anySatisfy(node -> assertThat(node).isInstanceOf(BlockquoteNode.class))
        .anySatisfy(node -> assertThat(node).isInstanceOf(AssetImageNode.class))
        .anySatisfy(
            node -> {
              assertThat(node).isInstanceOf(HeadingNode.class);
            });
  }

  @Test
  void promotesUnreliableLinkSnapshotAsABookmarkWithItsDescriptionAndSource() {
    InMemoryCaptureHarness harness = new InMemoryCaptureHarness();
    String sourceUrl = "https://example.com/gallery";
    String markup = "# Gallery\n\n[Shots](https://example.com/shots)\n\n1,243";
    String description = "A reference gallery for interface motion.";
    var link =
        harness.commands.create(
            OWNER,
            CaptureCreationInput.builder()
                .clientOperationId("00000000-0000-4000-8000-000000000910")
                .sourceUrl(sourceUrl)
                .clientSnapshot(
                    ClientSnapshotDraft.builder()
                        .title("Gallery")
                        .description(description)
                        .readableMarkdown(markup)
                        .build())
                .build());

    assertThat(link.capture().snapshot().hasReadableContent()).isFalse();
    assertThat(link.capture().snapshot().readableMarkdown()).isEqualTo(markup);

    var promoted =
        harness.commands.promoteToDocument(
            OWNER, link.id(), "00000000-0000-4000-8000-000000000911", null, null, null);

    assertThat(promoted.title()).isEqualTo("Gallery");
    assertThat(harness.knowledgeApi.lastCreatedContent.editor().children())
        .hasSize(2)
        .anySatisfy(node -> assertThat(node.toString()).contains(sourceUrl))
        .anySatisfy(node -> assertThat(node.toString()).contains(description))
        .noneSatisfy(node -> assertThat(node.toString()).contains("1,243"));
  }

  @Test
  void promotionAllowsAnUnavailableCoverButRequiresEverySelectedAttachment() {
    InMemoryCaptureHarness harness = new InMemoryCaptureHarness();
    String assetId = harness.assetApi.seed(OWNER, "notes.txt", "text/plain", new byte[] {42});
    CaptureCreationInput input =
        CaptureCreationInput.builder()
            .clientOperationId(UUID.randomUUID().toString())
            .sourceUrl("https://example.com/notes")
            .assetIds(List.of(assetId))
            .build();
    String captureId = harness.commands.create(OWNER, input).id();
    CaptureSnapshot snapshot =
        CaptureSnapshot.builder()
            .ownerId(OWNER)
            .captureId(captureId)
            .status(SnapshotStatus.READY)
            .origin(SnapshotOrigin.SERVER)
            .coverAssetId(UUID.randomUUID().toString())
            .updatedAt(harness.clock.instant())
            .build();
    harness.snapshotRepo.upsertInitial(snapshot);

    harness.commands.promoteToDocument(
        OWNER, captureId, UUID.randomUUID().toString(), null, null, null);
    assertThat(harness.knowledgeApi.lastCreatedContent.assetReferences())
        .extracting(ContentAssetReference::assetId)
        .containsExactly(assetId);

    harness.assetApi.discardUnreferenced(OWNER, assetId);
    assertThatThrownBy(
            () ->
                harness.commands.promoteToDocument(
                    OWNER, captureId, UUID.randomUUID().toString(), null, null, null))
        .isInstanceOfSatisfying(
            BusinessException.class,
            err -> assertThat(err.getCode()).isEqualTo(ErrorCode.NOT_FOUND));
  }

  @Test
  void createReadsAssetsBeforeLockAndSignalsOnlyAfterCommit() {
    com.donts.backend.capture.domain.repository.CaptureRepository captures =
        org.mockito.Mockito.mock(
            com.donts.backend.capture.domain.repository.CaptureRepository.class);
    com.donts.backend.capture.domain.snapshot.repository.CaptureSnapshotRepository snapshots =
        org.mockito.Mockito.mock(
            com.donts.backend.capture.domain.snapshot.repository.CaptureSnapshotRepository.class);
    com.donts.backend.capture.domain.enrichment.repository.CaptureEnrichmentRepository enrichments =
        org.mockito.Mockito.mock(
            com.donts.backend.capture.domain.enrichment.repository.CaptureEnrichmentRepository
                .class);
    CaptureQueryService queries = org.mockito.Mockito.mock(CaptureQueryService.class);
    CaptureDocumentPromoter promoter = org.mockito.Mockito.mock(CaptureDocumentPromoter.class);
    @SuppressWarnings("unchecked")
    org.springframework.beans.factory.ObjectProvider<com.donts.backend.asset.api.AssetApi>
        assetProvider =
            org.mockito.Mockito.mock(org.springframework.beans.factory.ObjectProvider.class);
    com.donts.backend.asset.api.AssetApi assetApi =
        org.mockito.Mockito.mock(com.donts.backend.asset.api.AssetApi.class);
    com.donts.backend.capture.application.port.CaptureAssetInspector inspector =
        org.mockito.Mockito.mock(
            com.donts.backend.capture.application.port.CaptureAssetInspector.class);
    var signal = new InMemoryCaptureHarness.RecordingSignal();

    @SuppressWarnings("unchecked")
    org.springframework.beans.factory.ObjectProvider<
            org.springframework.transaction.PlatformTransactionManager>
        txProvider =
            org.mockito.Mockito.mock(org.springframework.beans.factory.ObjectProvider.class);
    org.springframework.transaction.PlatformTransactionManager txManager =
        new org.springframework.transaction.support.AbstractPlatformTransactionManager() {
          @Override
          protected Object doGetTransaction() {
            return new Object();
          }

          @Override
          protected void doBegin(
              Object transaction,
              org.springframework.transaction.TransactionDefinition definition) {}

          @Override
          protected void doCommit(
              org.springframework.transaction.support.DefaultTransactionStatus status) {
            assertThat(signal.enrichmentSignals.get()).isZero();
          }

          @Override
          protected void doRollback(
              org.springframework.transaction.support.DefaultTransactionStatus status) {}
        };
    org.mockito.Mockito.when(txProvider.getIfAvailable()).thenReturn(txManager);
    org.mockito.Mockito.when(assetProvider.getIfAvailable()).thenReturn(assetApi);

    Instant now = java.time.Instant.parse("2026-11-21T00:00:00Z");
    String assetId = "00000000-0000-4000-8000-000000000777";
    com.donts.backend.asset.api.AssetApi.AssetView view =
        com.donts.backend.asset.api.AssetApi.AssetView.builder()
            .id(assetId)
            .fileName("photo.png")
            .contentType("image/png")
            .size(3)
            .sha256("a".repeat(64))
            .createdAt(now)
            .build();
    org.mockito.Mockito.when(assetApi.requireOwned(OWNER, List.of(assetId)))
        .thenReturn(Map.of(assetId, view));
    java.util.concurrent.atomic.AtomicBoolean readInsideTx =
        new java.util.concurrent.atomic.AtomicBoolean(true);
    org.mockito.Mockito.when(assetApi.read(OWNER, assetId))
        .thenAnswer(
            inv -> {
              readInsideTx.set(
                  org.springframework.transaction.support.TransactionSynchronizationManager
                      .isActualTransactionActive());
              return new com.donts.backend.asset.api.AssetApi.AssetDownload(
                  view, new byte[] {1, 2, 3});
            });
    org.mockito.Mockito.when(inspector.inspect(new byte[] {1, 2, 3}))
        .thenReturn(
            Optional.of(
                new com.donts.backend.capture.domain.snapshot.model.ImageMetadata(
                    "png", "image/png", 100, 80)));

    String opId = "00000000-0000-4000-8000-000000000778";
    org.mockito.Mockito.when(captures.lockOwner(OWNER)).thenReturn(true);
    org.mockito.Mockito.when(captures.findCreation(OWNER, opId)).thenReturn(Optional.empty());
    org.mockito.Mockito.when(
            queries.get(
                org.mockito.ArgumentMatchers.eq(OWNER), org.mockito.ArgumentMatchers.anyString()))
        .thenAnswer(
            inv ->
                com.donts.backend.capture.application.dto.CaptureDetailView.builder()
                    .id(inv.getArgument(1))
                    .kind(CaptureKind.IMAGE.getCode())
                    .rawText("img")
                    .pinned(false)
                    .archived(false)
                    .revision(1L)
                    .createdAt(now)
                    .updatedAt(now)
                    .assets(List.of())
                    .tags(List.of())
                    .entries(List.of())
                    .build());

    CaptureCommandService service =
        new CaptureCommandService(
            captures,
            snapshots,
            enrichments,
            queries,
            promoter,
            assetProvider,
            inspector,
            signal,
            java.time.Clock.fixed(now, java.time.ZoneOffset.UTC),
            txProvider);
    CaptureCreationInput input =
        CaptureCreationInput.builder()
            .clientOperationId(opId)
            .rawText("img")
            .assetIds(List.of(assetId))
            .build();

    service.create(OWNER, input);

    assertThat(readInsideTx.get()).isFalse();
    assertThat(signal.enrichmentSignals.get()).isOne();
    org.mockito.InOrder order = org.mockito.Mockito.inOrder(assetApi, captures);
    order.verify(assetApi).requireOwned(OWNER, List.of(assetId));
    order.verify(assetApi).read(OWNER, assetId);
    order.verify(captures).lockOwner(OWNER);

    org.mockito.Mockito.doThrow(new IllegalStateException("abort capture"))
        .when(queries)
        .get(org.mockito.ArgumentMatchers.eq(OWNER), org.mockito.ArgumentMatchers.anyString());
    assertThatThrownBy(() -> service.create(OWNER, input))
        .isInstanceOf(IllegalStateException.class);
    assertThat(signal.enrichmentSignals.get()).isOne();
  }
}
