package com.donts.backend.capture.application;

import com.donts.backend.capture.api.CaptureAiEnricher;
import com.donts.backend.capture.application.dto.CaptureAssetView;
import com.donts.backend.capture.application.dto.CaptureCardView;
import com.donts.backend.capture.application.dto.CaptureDetailView;
import com.donts.backend.capture.application.dto.CaptureEnrichmentView;
import com.donts.backend.capture.application.dto.CaptureEntryView;
import com.donts.backend.capture.application.dto.CaptureSnapshotDetailView;
import com.donts.backend.capture.application.dto.CaptureSnapshotSummaryView;
import com.donts.backend.capture.application.dto.CaptureTagView;
import com.donts.backend.capture.domain.enrichment.model.CaptureEnrichment;
import com.donts.backend.capture.domain.enrichment.model.EnrichmentStatus;
import com.donts.backend.capture.domain.model.Capture;
import com.donts.backend.capture.domain.model.CaptureAsset;
import com.donts.backend.capture.domain.model.CaptureEntry;
import com.donts.backend.capture.domain.model.CaptureKind;
import com.donts.backend.capture.domain.model.CaptureTag;
import com.donts.backend.capture.domain.snapshot.model.CaptureSnapshot;
import java.util.List;
import org.springframework.stereotype.Component;

/**
 * 将收集领域聚合与独立快照/AI理解状态组装为对外公开视图 DTO。
 */
@Component
public class CaptureViewAssembler {
  public CaptureCardView toCardView(
      Capture capture,
      CaptureSnapshot snapshot,
      CaptureEnrichment enrichment,
      List<CaptureEntry> entries) {
    List<CaptureEntry> safeEntries = entries == null ? capture.entries() : entries;
    CaptureEntry latest = safeEntries.isEmpty() ? null : safeEntries.getLast();
    CaptureEntryView latestView = latest == null ? null : toEntryView(latest);
    List<CaptureAssetView> assetViews =
        capture.assets().stream().map(CaptureViewAssembler::toAssetView).toList();
    List<CaptureTagView> tagViews =
        capture.tags().stream().map(CaptureViewAssembler::toTagView).toList();
    CaptureSnapshotSummaryView snapshotSummary = toSnapshotSummary(snapshot);
    CaptureEnrichmentView enrichmentView = toEnrichmentView(enrichment, capture.kind());
    String displayTitle = capture.displayTitle(snapshot == null ? null : snapshot.title());
    return CaptureCardView.builder()
        .id(capture.id())
        .kind(capture.kind().getCode())
        .rawText(capture.rawText())
        .sourceUrl(capture.sourceUrl())
        .sourceHostname(capture.sourceHostname())
        .title(capture.title())
        .displayTitle(displayTitle)
        .pinned(capture.pinned())
        .archived(capture.archived())
        .revision(capture.revision())
        .assets(assetViews)
        .tags(tagViews)
        .snapshot(snapshotSummary)
        .enrichment(enrichmentView)
        .entryCount(safeEntries.size())
        .latestEntry(latestView)
        .trashedAt(capture.trashedAt())
        .createdAt(capture.createdAt())
        .updatedAt(capture.updatedAt())
        .build();
  }

  public CaptureDetailView toDetailView(
      Capture capture,
      CaptureSnapshot snapshot,
      CaptureEnrichment enrichment,
      List<CaptureEntry> entries) {
    List<CaptureEntry> safeEntries = entries == null ? capture.entries() : entries;
    List<CaptureAssetView> assetViews =
        capture.assets().stream().map(CaptureViewAssembler::toAssetView).toList();
    List<CaptureTagView> tagViews =
        capture.tags().stream().map(CaptureViewAssembler::toTagView).toList();
    List<CaptureEntryView> entryViews =
        safeEntries.stream().map(CaptureViewAssembler::toEntryView).toList();
    CaptureSnapshotDetailView snapshotDetail = toSnapshotDetail(snapshot);
    CaptureEnrichmentView enrichmentView = toEnrichmentView(enrichment, capture.kind());
    String displayTitle = capture.displayTitle(snapshot == null ? null : snapshot.title());
    return CaptureDetailView.builder()
        .id(capture.id())
        .kind(capture.kind().getCode())
        .rawText(capture.rawText())
        .sourceUrl(capture.sourceUrl())
        .sourceHostname(capture.sourceHostname())
        .title(capture.title())
        .displayTitle(displayTitle)
        .pinned(capture.pinned())
        .archived(capture.archived())
        .revision(capture.revision())
        .assets(assetViews)
        .tags(tagViews)
        .snapshot(snapshotDetail)
        .enrichment(enrichmentView)
        .entryCount(entryViews.size())
        .entries(entryViews)
        .trashedAt(capture.trashedAt())
        .createdAt(capture.createdAt())
        .updatedAt(capture.updatedAt())
        .build();
  }

  private static CaptureAssetView toAssetView(CaptureAsset asset) {
    return new CaptureAssetView(asset.assetId(), asset.position(), asset.width(), asset.height());
  }

  private static CaptureTagView toTagView(CaptureTag tag) {
    return new CaptureTagView(tag.name(), tag.origin().getCode());
  }

  private static CaptureEntryView toEntryView(CaptureEntry entry) {
    return new CaptureEntryView(entry.id(), entry.body(), entry.createdAt(), entry.updatedAt());
  }

  private static CaptureSnapshotSummaryView toSnapshotSummary(CaptureSnapshot snapshot) {
    if (snapshot == null) {
      return null;
    }
    return CaptureSnapshotSummaryView.builder()
        .status(snapshot.status().getCode())
        .origin(snapshot.origin().getCode())
        .title(snapshot.title())
        .description(snapshot.description())
        .siteName(snapshot.siteName())
        .author(snapshot.author())
        .coverAssetId(snapshot.coverAssetId())
        .coverWidth(snapshot.coverWidth())
        .coverHeight(snapshot.coverHeight())
        .hasReadableContent(snapshot.hasReadableContent())
        .errorCode(snapshot.errorCode())
        .fetchedAt(snapshot.fetchedAt())
        .build();
  }

  private static CaptureSnapshotDetailView toSnapshotDetail(CaptureSnapshot snapshot) {
    if (snapshot == null) {
      return null;
    }
    return CaptureSnapshotDetailView.builder()
        .status(snapshot.status().getCode())
        .origin(snapshot.origin().getCode())
        .title(snapshot.title())
        .description(snapshot.description())
        .siteName(snapshot.siteName())
        .author(snapshot.author())
        .coverAssetId(snapshot.coverAssetId())
        .coverWidth(snapshot.coverWidth())
        .coverHeight(snapshot.coverHeight())
        .readableMarkdown(snapshot.readableMarkdown())
        .hasReadableContent(snapshot.hasReadableContent())
        .errorCode(snapshot.errorCode())
        .fetchedAt(snapshot.fetchedAt())
        .build();
  }

  private static CaptureEnrichmentView toEnrichmentView(
      CaptureEnrichment enrichment, CaptureKind kind) {
    if (enrichment == null) {
      return null;
    }
    if (enrichment.status() != EnrichmentStatus.READY) {
      return CaptureEnrichmentView.builder()
          .status(enrichment.status().getCode())
          .errorCode(enrichment.errorCode())
          .enrichedAt(enrichment.enrichedAt())
          .build();
    }
    if (kind == CaptureKind.LINK && enrichment.basis() == null) {
      return CaptureEnrichmentView.builder()
          .status(EnrichmentStatus.SKIPPED.getCode())
          .errorCode(CaptureAiEnricher.INSUFFICIENT_MATERIAL)
          .build();
    }
    return CaptureEnrichmentView.builder()
        .status(enrichment.status().getCode())
        .summary(enrichment.summary())
        .imageCaption(enrichment.imageCaption())
        .modelName(enrichment.modelName())
        .basis(enrichment.basis())
        .errorCode(enrichment.errorCode())
        .enrichedAt(enrichment.enrichedAt())
        .build();
  }
}
