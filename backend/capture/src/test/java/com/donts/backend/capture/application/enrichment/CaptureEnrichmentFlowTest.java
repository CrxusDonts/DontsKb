package com.donts.backend.capture.application.enrichment;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.asset.api.AssetApi.AssetDownload;
import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.capture.api.CaptureAiEnricher;
import com.donts.backend.capture.api.CaptureAiEnricher.EnrichmentRequest;
import com.donts.backend.capture.api.CaptureAiEnricher.EnrichmentResult;
import com.donts.backend.capture.application.CaptureQueryService;
import com.donts.backend.capture.application.port.CaptureWorkerSignal;
import com.donts.backend.capture.domain.enrichment.model.CaptureEnrichment;
import com.donts.backend.capture.domain.enrichment.model.EnrichmentJob;
import com.donts.backend.capture.domain.enrichment.model.EnrichmentStatus;
import com.donts.backend.capture.domain.enrichment.repository.CaptureEnrichmentRepository;
import com.donts.backend.capture.domain.model.Capture;
import com.donts.backend.capture.domain.model.CaptureAsset;
import com.donts.backend.capture.domain.model.CaptureEntry;
import com.donts.backend.capture.domain.model.CaptureKind;
import com.donts.backend.capture.domain.model.CaptureTag;
import com.donts.backend.capture.domain.model.CaptureTagCount;
import com.donts.backend.capture.domain.model.CaptureWithEntries;
import com.donts.backend.capture.domain.model.TagOrigin;
import com.donts.backend.capture.domain.repository.CaptureRepository;
import com.donts.backend.capture.domain.snapshot.model.CaptureSnapshot;
import com.donts.backend.capture.domain.snapshot.model.SnapshotOrigin;
import com.donts.backend.capture.domain.snapshot.model.SnapshotStatus;
import com.donts.backend.capture.domain.snapshot.repository.CaptureSnapshotRepository;
import com.donts.backend.capture.infrastructure.media.ImageInspector;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.ObjectProvider;

class CaptureEnrichmentFlowTest {
  private static final Instant NOW = Instant.parse("2026-11-21T12:00:00Z");

  @Test
  void marksSkippedWhenSpiProviderAbsent() {
    CaptureRepository captures = mock(CaptureRepository.class);
    CaptureSnapshotRepository snapshots = mock(CaptureSnapshotRepository.class);
    CaptureEnrichmentRepository enrichments = mock(CaptureEnrichmentRepository.class);
    EnrichmentOutcomeRecorder recorder = new EnrichmentOutcomeRecorder(enrichments, captures);
    CaptureQueryService queries = mock(CaptureQueryService.class);
    @SuppressWarnings("unchecked")
    ObjectProvider<CaptureAiEnricher> spiProvider = mock(ObjectProvider.class);
    when(spiProvider.getIfAvailable()).thenReturn(null);
    @SuppressWarnings("unchecked")
    ObjectProvider<AssetApi> assets = mock(ObjectProvider.class);
    CaptureWorkerSignal signal = mock(CaptureWorkerSignal.class);

    CaptureEnrichmentService service =
        new CaptureEnrichmentService(
            captures,
            snapshots,
            enrichments,
            recorder,
            queries,
            spiProvider,
            assets,
            new ImageInspector(),
            signal,
            Clock.fixed(NOW, ZoneOffset.UTC));

    EnrichmentJob job =
        new EnrichmentJob("00000000-0000-4000-8000-000000000001", "owner-1", 1, "lease-1");
    when(enrichments.claim(any(), eq(NOW), any())).thenReturn(Optional.of(job));

    assertThat(service.runOne()).isTrue();
    ArgumentCaptor<CaptureEnrichment> captor = ArgumentCaptor.forClass(CaptureEnrichment.class);
    verify(enrichments).complete(eq(job), captor.capture());
    assertThat(captor.getValue().status()).isEqualTo(EnrichmentStatus.SKIPPED);
  }

  @Test
  void executesSpiWithContextImagesAndExistingVocabAndPreservesUserTags() throws Exception {
    CaptureRepository captures = mock(CaptureRepository.class);
    CaptureSnapshotRepository snapshots = mock(CaptureSnapshotRepository.class);
    CaptureEnrichmentRepository enrichments = mock(CaptureEnrichmentRepository.class);
    EnrichmentOutcomeRecorder recorder = new EnrichmentOutcomeRecorder(enrichments, captures);
    CaptureQueryService queries = mock(CaptureQueryService.class);
    CaptureAiEnricher enricher = mock(CaptureAiEnricher.class);
    @SuppressWarnings("unchecked")
    ObjectProvider<CaptureAiEnricher> spiProvider = mock(ObjectProvider.class);
    when(spiProvider.getIfAvailable()).thenReturn(enricher);
    AssetApi assetApi = mock(AssetApi.class);
    @SuppressWarnings("unchecked")
    ObjectProvider<AssetApi> assets = mock(ObjectProvider.class);
    when(assets.getIfAvailable()).thenReturn(assetApi);
    CaptureWorkerSignal signal = mock(CaptureWorkerSignal.class);

    CaptureEnrichmentService service =
        new CaptureEnrichmentService(
            captures,
            snapshots,
            enrichments,
            recorder,
            queries,
            spiProvider,
            assets,
            new ImageInspector(),
            signal,
            Clock.fixed(NOW, ZoneOffset.UTC));

    String captureId = "00000000-0000-4000-8000-000000000001";
    String ownerId = "owner-1";
    String imageAssetId = "00000000-0000-4000-8000-000000000010";
    EnrichmentJob job = new EnrichmentJob(captureId, ownerId, 1, "lease-1");
    when(enrichments.claim(any(), eq(NOW), any())).thenReturn(Optional.of(job));

    Capture capture =
        new Capture(
            captureId,
            ownerId,
            CaptureKind.QUOTE,
            "原文摘录",
            "https://example.com/post",
            "example.com",
            "我的标题",
            false,
            false,
            1L,
            null,
            NOW,
            NOW,
            List.of(new CaptureAsset(imageAssetId, 0, 120, 80)),
            List.of(new CaptureTag("架构", TagOrigin.USER)));
    CaptureWithEntries detail =
        new CaptureWithEntries(
            capture, List.of(new CaptureEntry("e-1", ownerId, captureId, "追记一", NOW, NOW)));
    when(captures.findOwnedWithEntries(ownerId, captureId)).thenReturn(Optional.of(detail));
    when(captures.listTagCounts(ownerId, 50))
        .thenReturn(List.of(new CaptureTagCount("架构", 12), new CaptureTagCount("后端", 5)));

    CaptureSnapshot snapshot =
        CaptureSnapshot.builder()
            .captureId(captureId)
            .ownerId(ownerId)
            .status(SnapshotStatus.READY)
            .origin(SnapshotOrigin.SERVER)
            .title("网页标题")
            .siteName("Example")
            .readableMarkdown("X".repeat(35_000))
            .attempts(1)
            .fetchedAt(NOW)
            .updatedAt(NOW)
            .build();
    when(snapshots.findOwned(ownerId, captureId)).thenReturn(Optional.of(snapshot));

    BufferedImage img = new BufferedImage(120, 80, BufferedImage.TYPE_INT_RGB);
    ByteArrayOutputStream pngOut = new ByteArrayOutputStream();
    ImageIO.write(img, "png", pngOut);
    byte[] png = pngOut.toByteArray();
    AssetView assetView =
        AssetView.builder()
            .id(imageAssetId)
            .fileName("diagram.png")
            .contentType("image/png")
            .size(png.length)
            .sha256("0".repeat(64))
            .createdAt(NOW)
            .build();
    when(assetApi.listOwned(ownerId, List.of(imageAssetId))).thenReturn(List.of(assetView));
    when(assetApi.read(ownerId, imageAssetId)).thenReturn(new AssetDownload(assetView, png));

    when(enricher.enrich(any()))
        .thenReturn(
            EnrichmentResult.ready(
                "总结摘要",
                "一张 120x80 的示意图",
                List.of(
                    "架构", "Java", "java", "设计模式", "tag4", "tag5", "tag6", "tag7", "tag8", "tag9"),
                "gemini-2.5-flash",
                CaptureAiEnricher.SummaryBasis.PAGE_TEXT));
    when(enrichments.complete(eq(job), any())).thenReturn(true);

    assertThat(service.runOne()).isTrue();

    ArgumentCaptor<EnrichmentRequest> requestCaptor =
        ArgumentCaptor.forClass(EnrichmentRequest.class);
    verify(enricher).enrich(requestCaptor.capture());
    EnrichmentRequest req = requestCaptor.getValue();
    assertThat(req.snapshotMarkdown()).hasSize(32_000);
    assertThat(req.entries()).containsExactly("追记一");
    assertThat(req.existingTagNames()).containsExactly("架构", "后端");
    assertThat(req.images()).hasSize(1);
    assertThat(req.images().getFirst().width()).isEqualTo(120);

    @SuppressWarnings("unchecked")
    ArgumentCaptor<List<String>> aiTagsCaptor = ArgumentCaptor.forClass(List.class);
    verify(captures).replaceAiTags(eq(ownerId), eq(captureId), aiTagsCaptor.capture(), eq(NOW));
    assertThat(aiTagsCaptor.getValue()).hasSize(8).contains("架构", "Java", "设计模式");

    ArgumentCaptor<CaptureEnrichment> resultCaptor =
        ArgumentCaptor.forClass(CaptureEnrichment.class);
    verify(enrichments).complete(eq(job), resultCaptor.capture());
    assertThat(resultCaptor.getValue().status()).isEqualTo(EnrichmentStatus.READY);
    assertThat(resultCaptor.getValue().summary()).isEqualTo("总结摘要");
    assertThat(resultCaptor.getValue().modelName()).isEqualTo("gemini-2.5-flash");
  }

  @Test
  void reEnrichSchedulesOrThrowsConflictOnActiveLease() {
    CaptureRepository captures = mock(CaptureRepository.class);
    CaptureSnapshotRepository snapshots = mock(CaptureSnapshotRepository.class);
    CaptureEnrichmentRepository enrichments = mock(CaptureEnrichmentRepository.class);
    CaptureQueryService queries = mock(CaptureQueryService.class);
    @SuppressWarnings("unchecked")
    ObjectProvider<CaptureAiEnricher> spiProvider = mock(ObjectProvider.class);
    @SuppressWarnings("unchecked")
    ObjectProvider<AssetApi> assets = mock(ObjectProvider.class);
    CaptureWorkerSignal signal = mock(CaptureWorkerSignal.class);

    CaptureEnrichmentService service =
        new CaptureEnrichmentService(
            captures,
            snapshots,
            enrichments,
            new EnrichmentOutcomeRecorder(enrichments, captures),
            queries,
            spiProvider,
            assets,
            new ImageInspector(),
            signal,
            Clock.fixed(NOW, ZoneOffset.UTC));

    String id = "00000000-0000-4000-8000-000000000009";
    when(captures.lockOwner("owner-1")).thenReturn(true);
    when(captures.findOwned("owner-1", id))
        .thenReturn(
            Optional.of(
                new Capture(
                    id,
                    "owner-1",
                    CaptureKind.NOTE,
                    "笔记",
                    null,
                    null,
                    null,
                    false,
                    false,
                    1L,
                    null,
                    NOW,
                    NOW,
                    List.of(),
                    List.of())));
    when(enrichments.scheduleReEnrich("owner-1", id, NOW)).thenReturn(false);

    assertThatThrownBy(() -> service.reEnrich("owner-1", id))
        .isInstanceOfSatisfying(
            BusinessException.class,
            err -> assertThat(err.getCode()).isEqualTo(ErrorCode.OPERATION_CONFLICT));
    verify(signal, never()).signalEnrichmentAfterCommit();

    when(enrichments.scheduleReEnrich("owner-1", id, NOW)).thenReturn(true);
    service.reEnrich("owner-1", id);
    verify(signal).signalEnrichmentAfterCommit();
  }

  @Test
  void releasesLeaseWithoutConsumingRetryQuotaWhenInterruptedDuringShutdown() {
    CaptureRepository captures = mock(CaptureRepository.class);
    CaptureSnapshotRepository snapshots = mock(CaptureSnapshotRepository.class);
    CaptureEnrichmentRepository enrichments = mock(CaptureEnrichmentRepository.class);
    CaptureQueryService queries = mock(CaptureQueryService.class);
    CaptureAiEnricher enricher = mock(CaptureAiEnricher.class);
    @SuppressWarnings("unchecked")
    ObjectProvider<CaptureAiEnricher> spiProvider = mock(ObjectProvider.class);
    when(spiProvider.getIfAvailable()).thenReturn(enricher);
    @SuppressWarnings("unchecked")
    ObjectProvider<AssetApi> assets = mock(ObjectProvider.class);
    CaptureWorkerSignal signal = mock(CaptureWorkerSignal.class);

    CaptureEnrichmentService service =
        new CaptureEnrichmentService(
            captures,
            snapshots,
            enrichments,
            new EnrichmentOutcomeRecorder(enrichments, captures),
            queries,
            spiProvider,
            assets,
            new ImageInspector(),
            signal,
            Clock.fixed(NOW, ZoneOffset.UTC));

    String captureId = "00000000-0000-4000-8000-000000000010";
    EnrichmentJob job = new EnrichmentJob(captureId, "owner-1", 1, "worker-interrupt");
    when(enrichments.claim(any(), eq(NOW), any())).thenReturn(Optional.of(job));
    Capture capture =
        new Capture(
            captureId,
            "owner-1",
            CaptureKind.NOTE,
            "测试中断退回租约",
            null,
            null,
            null,
            false,
            false,
            1L,
            null,
            NOW,
            NOW,
            List.of(),
            List.of());
    when(captures.findOwnedWithEntries("owner-1", captureId))
        .thenReturn(Optional.of(new CaptureWithEntries(capture, List.of())));
    when(snapshots.findOwned("owner-1", captureId)).thenReturn(Optional.empty());
    when(captures.listTagCounts(eq("owner-1"), anyInt())).thenReturn(List.of());
    when(enricher.enrich(any()))
        .thenAnswer(
            inv -> {
              Thread.currentThread().interrupt();
              throw new IllegalStateException(new InterruptedException("shutdown"));
            });

    try {
      assertThat(service.runOne()).isFalse();
      assertThat(Thread.currentThread().isInterrupted()).isTrue();
    } finally {
      Thread.interrupted();
    }

    verify(enrichments).releaseLease(job, NOW);
    verify(enrichments, never()).scheduleRetry(any(), any(), any(), any());
    verify(enrichments, never()).complete(any(), any());
  }
}
