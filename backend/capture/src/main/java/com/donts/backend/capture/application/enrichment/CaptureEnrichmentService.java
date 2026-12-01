package com.donts.backend.capture.application.enrichment;

import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.asset.api.AssetApi.AssetDownload;
import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.capture.api.CaptureAiEnricher;
import com.donts.backend.capture.api.CaptureAiEnricher.EnrichmentOutcome;
import com.donts.backend.capture.api.CaptureAiEnricher.EnrichmentRequest;
import com.donts.backend.capture.api.CaptureAiEnricher.EnrichmentResult;
import com.donts.backend.capture.api.CaptureAiEnricher.ImageSample;
import com.donts.backend.capture.application.CaptureQueryService;
import com.donts.backend.capture.application.dto.CaptureDetailView;
import com.donts.backend.capture.application.enrichment.port.CaptureEnrichmentWorkerPort;
import com.donts.backend.capture.application.port.CaptureAssetInspector;
import com.donts.backend.capture.application.port.CaptureWorkerSignal;
import com.donts.backend.capture.domain.enrichment.model.CaptureEnrichment;
import com.donts.backend.capture.domain.enrichment.model.EnrichmentJob;
import com.donts.backend.capture.domain.enrichment.model.EnrichmentStatus;
import com.donts.backend.capture.domain.enrichment.repository.CaptureEnrichmentRepository;
import com.donts.backend.capture.domain.model.Capture;
import com.donts.backend.capture.domain.model.CaptureAsset;
import com.donts.backend.capture.domain.model.CaptureEntry;
import com.donts.backend.capture.domain.model.CaptureTagCount;
import com.donts.backend.capture.domain.model.CaptureValidation;
import com.donts.backend.capture.domain.repository.CaptureRepository;
import com.donts.backend.capture.domain.snapshot.model.CaptureSnapshot;
import com.donts.backend.capture.domain.snapshot.model.ImageMetadata;
import com.donts.backend.capture.domain.snapshot.repository.CaptureSnapshotRepository;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.domain.content.editor.model.EditorMediaTypes;
import java.time.Clock;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/**
 * 收集卡片后台 AI 理解编排服务：通过可选 {@link CaptureAiEnricher} SPI 执行摘要、多模态图片说明与自动标签生成。
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class CaptureEnrichmentService implements CaptureEnrichmentWorkerPort {
  /**
   * 瞬时理解失败最大尝试次数。
   */
  private static final int MAX_ATTEMPTS = 3;

  /**
   * 租约持有时间（秒），高于单次 AI 理解共享总 deadline（70 秒）以留足安全裕量。
   */
  private static final long LEASE_SECONDS = 120L;

  /**
   * 传给 AI 理解的最大网页正文字符数预算。
   */
  private static final int MAX_ENRICHMENT_MARKDOWN_CHARS = 32_000;

  /**
   * 单张送审图片样本最大字节数（3 MiB）。
   */
  private static final int MAX_SAMPLE_IMAGE_BYTES = 3 * 1024 * 1024;

  /**
   * 单次理解最多附带的图片样本数。
   */
  private static final int MAX_SAMPLE_IMAGES = 4;

  /**
   * 传给 AI 的高频已有标签词表上限。
   */
  private static final int MAX_EXISTING_TAG_VOCAB = 50;

  /**
   * 单张卡片最多采纳的 AI 标签数量。
   */
  private static final int MAX_AI_TAGS = 8;

  /**
   * 摘要或图片说明最大码点数。
   */
  private static final int MAX_TEXT_OUTPUT_CODE_POINTS = 2000;

  /**
   * 卡片主表与标签仓储。
   */
  private final CaptureRepository captures;

  /**
   * 网页快照仓储。
   */
  private final CaptureSnapshotRepository snapshots;

  /**
   * AI 理解任务仓储。
   */
  private final CaptureEnrichmentRepository enrichments;

  /**
   * 结果与 AI 标签事务提交器。
   */
  private final EnrichmentOutcomeRecorder outcomeRecorder;

  /**
   * 详情查询服务。
   */
  private final CaptureQueryService queries;

  /**
   * 可选 SPI 扩展点（Wave 2 由 agent-enricher 提供实现）。
   */
  private final ObjectProvider<CaptureAiEnricher> enricherProvider;

  /**
   * 可选私有附件读取入口（多模态样本读取）。
   */
  private final ObjectProvider<AssetApi> assets;

  /**
   * 图片尺寸与格式校验器。
   */
  private final CaptureAssetInspector imageInspector;

  /**
   * 工作线程唤醒信号。
   */
  private final CaptureWorkerSignal workerSignal;

  /**
   * 服务端 UTC 时钟。
   */
  private final Clock clock;

  @Transactional
  public CaptureDetailView reEnrich(String ownerId, String captureId) {
    String id = CaptureValidation.id(captureId);
    if (!captures.lockOwner(ownerId)) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    Capture capture =
        captures
            .findOwned(ownerId, id)
            .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    capture.requireNotTrashed();
    Instant now = clock.instant().truncatedTo(ChronoUnit.MICROS);
    if (!enrichments.scheduleReEnrich(ownerId, id, now)) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    afterCommit(workerSignal::signalEnrichment);
    return queries.get(ownerId, id);
  }

  @Override
  public boolean runOne() {
    return runOne(null);
  }

  @Override
  public boolean runOne(Runnable onClaimed) {
    Instant now = clock.instant().truncatedTo(ChronoUnit.MICROS);
    Optional<EnrichmentJob> claimed =
        enrichments.claim(UUID.randomUUID().toString(), now, now.plusSeconds(LEASE_SECONDS));
    if (claimed.isEmpty()) {
      return false;
    }
    if (onClaimed != null) {
      onClaimed.run();
    }
    EnrichmentJob job = claimed.get();
    try {
      CaptureAiEnricher enricher = enricherProvider.getIfAvailable();
      if (enricher == null) {
        markSkipped(job, null);
        return true;
      }

      Optional<Capture> loaded = captures.findOwned(job.ownerId(), job.captureId());
      if (loaded.isEmpty() || loaded.get().trashedAt() != null) {
        markSkipped(job, null);
        return true;
      }
      Capture capture = loaded.get();
      CaptureSnapshot snapshot = snapshots.findOwned(job.ownerId(), job.captureId()).orElse(null);
      List<CaptureEntry> entries =
          captures.listEntriesByCaptureIds(job.ownerId(), List.of(job.captureId()));
      List<String> existingTagNames =
          captures.listTagCounts(job.ownerId(), MAX_EXISTING_TAG_VOCAB).stream()
              .map(CaptureTagCount::name)
              .toList();
      List<ImageSample> imageSamples = collectImageSamples(job.ownerId(), capture, snapshot);

      EnrichmentRequest request =
          buildRequest(capture, snapshot, entries, existingTagNames, imageSamples);
      EnrichmentResult result = enricher.enrich(request);
      if (Thread.currentThread().isInterrupted()) {
        releaseLeaseOnInterrupt(job);
        return false;
      }
      applyOutcome(job, result);
    } catch (RuntimeException failure) {
      if (isInterrupted(failure)) {
        releaseLeaseOnInterrupt(job);
        return false;
      }
      log.warn(
          "收集卡片 AI 理解异常，captureId={}，异常={}", job.captureId(), failure.getClass().getSimpleName());
      handleFailure(job, "enrichment_error");
    }
    return true;
  }

  private void releaseLeaseOnInterrupt(EnrichmentJob job) {
    boolean wasInterrupted = Thread.interrupted();
    try {
      Instant now = clock.instant().truncatedTo(ChronoUnit.MICROS);
      enrichments.releaseLease(job, now);
    } catch (RuntimeException cleanupFailed) {
      log.debug(
          "停机释放 AI 理解租约失败，captureId={}，异常={}",
          job.captureId(),
          cleanupFailed.getClass().getSimpleName());
    } finally {
      if (wasInterrupted) {
        Thread.currentThread().interrupt();
      }
    }
  }

  private static boolean isInterrupted(Throwable error) {
    if (Thread.currentThread().isInterrupted()) {
      return true;
    }
    Throwable cursor = error;
    while (cursor != null) {
      if (cursor instanceof InterruptedException
          || cursor instanceof java.nio.channels.ClosedByInterruptException) {
        return true;
      }
      cursor = cursor.getCause();
    }
    return false;
  }

  private void applyOutcome(EnrichmentJob job, EnrichmentResult result) {
    if (result == null || result.outcome() == EnrichmentOutcome.SKIPPED) {
      markSkipped(job, result == null ? null : result.errorCode());
      return;
    }
    if (result.outcome() == EnrichmentOutcome.FAILED) {
      handleFailure(job, sanitizeErrorCode(result.errorCode()));
      return;
    }
    Instant now = clock.instant().truncatedTo(ChronoUnit.MICROS);
    CaptureEnrichment ready =
        CaptureEnrichment.builder()
            .captureId(job.captureId())
            .ownerId(job.ownerId())
            .status(EnrichmentStatus.READY)
            .summary(sanitizeOutput(result.summary(), MAX_TEXT_OUTPUT_CODE_POINTS))
            .imageCaption(sanitizeOutput(result.imageCaption(), MAX_TEXT_OUTPUT_CODE_POINTS))
            .modelName(sanitizeOutput(result.modelName(), 200))
            .basis(result.basis().getCode())
            .errorCode(null)
            .attempts(job.attempts())
            .enrichedAt(now)
            .updatedAt(now)
            .build();
    List<String> normalizedAiTags = sanitizeAiTags(result.tags());
    outcomeRecorder.recordReady(job, ready, normalizedAiTags, now);
  }

  private void markSkipped(EnrichmentJob job, String reason) {
    Instant now = clock.instant().truncatedTo(ChronoUnit.MICROS);
    CaptureEnrichment skipped =
        CaptureEnrichment.builder()
            .captureId(job.captureId())
            .ownerId(job.ownerId())
            .status(EnrichmentStatus.SKIPPED)
            .errorCode(reason)
            .attempts(job.attempts())
            .enrichedAt(now)
            .updatedAt(now)
            .build();
    enrichments.complete(job, skipped);
  }

  private void handleFailure(EnrichmentJob job, String errorCode) {
    Instant now = clock.instant().truncatedTo(ChronoUnit.MICROS);
    if (job.attempts() < MAX_ATTEMPTS) {
      enrichments.scheduleRetry(job, errorCode, now.plusSeconds((long) job.attempts() * 15L), now);
      return;
    }
    CaptureEnrichment failed =
        CaptureEnrichment.builder()
            .captureId(job.captureId())
            .ownerId(job.ownerId())
            .status(EnrichmentStatus.FAILED)
            .errorCode(errorCode)
            .attempts(job.attempts())
            .enrichedAt(now)
            .updatedAt(now)
            .build();
    enrichments.complete(job, failed);
  }

  private EnrichmentRequest buildRequest(
      Capture capture,
      CaptureSnapshot snapshot,
      List<CaptureEntry> entries,
      List<String> existingTagNames,
      List<ImageSample> imageSamples) {
    String boundedMarkdown = null;
    if (snapshot != null && snapshot.hasReadableContent()) {
      boundedMarkdown =
          snapshot.readableMarkdown().length() > MAX_ENRICHMENT_MARKDOWN_CHARS
              ? snapshot.readableMarkdown().substring(0, MAX_ENRICHMENT_MARKDOWN_CHARS)
              : snapshot.readableMarkdown();
    }
    List<String> entryTexts = entries.stream().map(CaptureEntry::body).toList();
    return EnrichmentRequest.builder()
        .ownerId(capture.ownerId())
        .captureId(capture.id())
        .kind(capture.kind().getCode())
        .rawText(capture.rawText())
        .sourceUrl(capture.sourceUrl())
        .title(capture.title())
        .snapshotTitle(snapshot == null ? null : snapshot.title())
        .snapshotSiteName(snapshot == null ? null : snapshot.siteName())
        .snapshotDescription(snapshot == null ? null : snapshot.description())
        .snapshotMarkdown(boundedMarkdown)
        .entries(entryTexts)
        .existingTagNames(existingTagNames)
        .images(imageSamples)
        .build();
  }

  private List<ImageSample> collectImageSamples(
      String ownerId, Capture capture, CaptureSnapshot snapshot) {
    AssetApi api = assets.getIfAvailable();
    if (api == null) {
      return List.of();
    }
    Set<String> candidateAssetIds = new LinkedHashSet<>();
    for (CaptureAsset asset : capture.assets()) {
      candidateAssetIds.add(asset.assetId());
    }
    if (snapshot != null && snapshot.coverAssetId() != null) {
      candidateAssetIds.add(snapshot.coverAssetId());
    }
    if (candidateAssetIds.isEmpty()) {
      return List.of();
    }
    Map<String, AssetView> views = new LinkedHashMap<>();
    for (AssetView view : api.listOwned(ownerId, List.copyOf(candidateAssetIds))) {
      views.put(view.id(), view);
    }
    List<ImageSample> samples = new ArrayList<>();
    for (String assetId : candidateAssetIds) {
      if (samples.size() >= MAX_SAMPLE_IMAGES) {
        break;
      }
      AssetView view = views.get(assetId);
      if (view == null
          || view.size() <= 0
          || view.size() > MAX_SAMPLE_IMAGE_BYTES
          || !EditorMediaTypes.SUPPORTED_IMAGE_MIME_TYPES.contains(view.contentType())) {
        continue;
      }
      try {
        AssetDownload download = api.read(ownerId, assetId);
        byte[] bytes = download.bytes();
        if (bytes.length == 0 || bytes.length > MAX_SAMPLE_IMAGE_BYTES) {
          continue;
        }
        Optional<ImageMetadata> inspected = imageInspector.inspect(bytes);
        if (inspected.isPresent()) {
          ImageMetadata meta = inspected.get();
          samples.add(new ImageSample(meta.mediaType(), bytes, meta.width(), meta.height()));
        }
      } catch (RuntimeException ignored) {
        // 单张样本读取失败不阻塞整张卡片的理解。
      }
    }
    return List.copyOf(samples);
  }

  private static List<String> sanitizeAiTags(List<String> rawTags) {
    if (rawTags == null || rawTags.isEmpty()) {
      return List.of();
    }
    Map<String, String> deduped = new LinkedHashMap<>();
    for (String raw : rawTags) {
      if (raw == null) {
        continue;
      }
      String candidate = raw.strip();
      while (candidate.startsWith("#")) {
        candidate = candidate.substring(1).strip();
      }
      candidate = candidate.replaceAll("\\s+", "-");
      if (candidate.isEmpty()) {
        continue;
      }
      try {
        String normalized = CaptureValidation.normalizeTag(candidate);
        deduped.putIfAbsent(normalized.toLowerCase(Locale.ROOT), normalized);
        if (deduped.size() >= MAX_AI_TAGS) {
          break;
        }
      } catch (BusinessException ignored) {
        // 模型偶尔返回超长或含非法控制符的候选标签时直接跳过，避免整条理解失败。
      }
    }
    return List.copyOf(deduped.values());
  }

  private static String sanitizeOutput(String value, int maxCodePoints) {
    if (value == null) {
      return null;
    }
    StringBuilder clean = new StringBuilder();
    value
        .codePoints()
        .forEach(
            cp -> {
              if (cp == 0 || (cp >= Character.MIN_SURROGATE && cp <= Character.MAX_SURROGATE)) {
                return;
              }
              clean.appendCodePoint(cp);
            });
    String stripped = clean.toString().strip();
    if (stripped.isEmpty()) {
      return null;
    }
    return CaptureValidation.truncateCodePoints(stripped, maxCodePoints);
  }

  private static String sanitizeErrorCode(String errorCode) {
    if (errorCode == null || errorCode.isBlank()) {
      return "enrichment_failed";
    }
    String trimmed = errorCode.strip();
    return trimmed.length() <= 64 ? trimmed : trimmed.substring(0, 64);
  }

  private static void afterCommit(Runnable callback) {
    if (TransactionSynchronizationManager.isSynchronizationActive()) {
      TransactionSynchronizationManager.registerSynchronization(
          new TransactionSynchronization() {
            @Override
            public void afterCommit() {
              callback.run();
            }
          });
    } else {
      callback.run();
    }
  }
}
