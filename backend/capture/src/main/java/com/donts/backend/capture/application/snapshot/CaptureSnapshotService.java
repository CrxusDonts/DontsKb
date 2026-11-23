package com.donts.backend.capture.application.snapshot;

import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.capture.application.CaptureQueryService;
import com.donts.backend.capture.application.dto.CaptureDetailView;
import com.donts.backend.capture.application.port.CaptureAssetInspector;
import com.donts.backend.capture.application.port.CaptureWorkerSignal;
import com.donts.backend.capture.application.snapshot.port.CaptureSnapshotWorkerPort;
import com.donts.backend.capture.application.snapshot.port.WebPageExtractor;
import com.donts.backend.capture.application.snapshot.port.WebPageFetcher;
import com.donts.backend.capture.application.snapshot.port.WebPageFetcher.FetchedImage;
import com.donts.backend.capture.application.snapshot.port.WebPageFetcher.FetchedPage;
import com.donts.backend.capture.domain.model.Capture;
import com.donts.backend.capture.domain.model.CaptureValidation;
import com.donts.backend.capture.domain.repository.CaptureRepository;
import com.donts.backend.capture.domain.snapshot.model.CaptureSnapshot;
import com.donts.backend.capture.domain.snapshot.model.ExtractedWebPage;
import com.donts.backend.capture.domain.snapshot.model.ImageMetadata;
import com.donts.backend.capture.domain.snapshot.model.SnapshotError;
import com.donts.backend.capture.domain.snapshot.model.SnapshotFailure;
import com.donts.backend.capture.domain.snapshot.model.SnapshotJob;
import com.donts.backend.capture.domain.snapshot.model.SnapshotOrigin;
import com.donts.backend.capture.domain.snapshot.model.SnapshotStatus;
import com.donts.backend.capture.domain.snapshot.repository.CaptureSnapshotRepository;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.time.Clock;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Optional;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/**
 * 网页正文快照与封面图安全抓取服务。
 *
 * <p>数据库认领和提交在短事务内完成；HTTP 抓取与图片上传绝不占用数据库事务锁。
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class CaptureSnapshotService implements CaptureSnapshotWorkerPort {
  /**
   * 瞬时网络错误的最大自动尝试次数。
   */
  private static final int MAX_ATTEMPTS = 3;

  /**
   * 单次快照抓取任务租约时长（秒）。
   */
  private static final long LEASE_SECONDS = 60L;

  /**
   * 卡片主表仓储。
   */
  private final CaptureRepository captures;

  /**
   * 网页快照任务仓储。
   */
  private final CaptureSnapshotRepository snapshots;

  /**
   * 详情查询服务。
   */
  private final CaptureQueryService queries;

  /**
   * SSRF 防护网页与图片抓取器。
   */
  private final WebPageFetcher fetcher;

  /**
   * HTML 元信息与主文 Markdown 提取器。
   */
  private final WebPageExtractor extractor;

  /**
   * 图片魔数校验与像素尺寸解码器。
   */
  private final CaptureAssetInspector imageInspector;

  /**
   * 可选私有附件上传服务，未启用附件存储时降级跳过封面图落盘。
   */
  private final ObjectProvider<AssetApi> assets;

  /**
   * 后台工作线程协调信号。
   */
  private final CaptureWorkerSignal workerSignal;

  /**
   * 服务端 UTC 时钟。
   */
  private final Clock clock;

  @Transactional
  public CaptureDetailView refreshSnapshot(String ownerId, String captureId) {
    String id = CaptureValidation.id(captureId);
    if (!captures.lockOwner(ownerId)) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    Capture capture =
        captures
            .findOwned(ownerId, id)
            .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    if (capture.trashedAt() != null || capture.sourceUrl() == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    Instant now = clock.instant().truncatedTo(ChronoUnit.MICROS);
    if (!snapshots.scheduleRefresh(ownerId, id, now)) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    afterCommit(workerSignal::signalSnapshot);
    return queries.get(ownerId, id);
  }

  @Override
  public boolean runOne() {
    return runOne(null);
  }

  @Override
  public boolean runOne(Runnable onClaimed) {
    Instant now = clock.instant().truncatedTo(ChronoUnit.MICROS);
    Optional<SnapshotJob> claimed =
        snapshots.claim(UUID.randomUUID().toString(), now, now.plusSeconds(LEASE_SECONDS));
    if (claimed.isEmpty()) {
      return false;
    }
    if (onClaimed != null) {
      onClaimed.run();
    }
    SnapshotJob job = claimed.get();
    String[] uploadedCoverAssetId = new String[1];
    boolean completedCommitted = false;
    try {
      CaptureSnapshot completed = executeJob(job, uploadedCoverAssetId);
      if (Thread.currentThread().isInterrupted()) {
        releaseLeaseOnInterrupt(job);
        return false;
      }
      completedCommitted = snapshots.complete(job, completed);
      if (completedCommitted) {
        workerSignal.signalEnrichment();
      }
    } catch (SnapshotFailure failure) {
      if (isInterrupted(failure)) {
        releaseLeaseOnInterrupt(job);
        return false;
      }
      handleFailure(job, failure.getReason());
    } catch (RuntimeException unexpected) {
      if (isInterrupted(unexpected)) {
        releaseLeaseOnInterrupt(job);
        return false;
      }
      log.warn(
          "收集快照任务执行异常，captureId={}，异常={}", job.captureId(), unexpected.getClass().getSimpleName());
      handleFailure(job, SnapshotError.NETWORK_ERROR);
    } finally {
      if (!completedCommitted && uploadedCoverAssetId[0] != null) {
        discardOrphanCoverAsset(job.ownerId(), uploadedCoverAssetId[0]);
      }
    }
    return true;
  }

  private CaptureSnapshot executeJob(SnapshotJob job, String[] uploadedCoverAssetId) {
    Instant finishedAt = clock.instant().truncatedTo(ChronoUnit.MICROS);
    if (job.origin() == SnapshotOrigin.EXTENSION
        && job.readableMarkdown() != null
        && !job.readableMarkdown().isBlank()) {
      CoverResult cover = fetchAndStoreCover(job.ownerId(), job.coverImageUrl());
      uploadedCoverAssetId[0] = cover.assetId();
      return CaptureSnapshot.builder()
          .captureId(job.captureId())
          .ownerId(job.ownerId())
          .status(SnapshotStatus.READY)
          .origin(SnapshotOrigin.EXTENSION)
          .title(job.title())
          .description(job.description())
          .siteName(job.siteName())
          .author(job.author())
          .coverAssetId(cover.assetId())
          .coverWidth(cover.width())
          .coverHeight(cover.height())
          .coverImageUrl(null)
          .readableMarkdown(job.readableMarkdown())
          .errorCode(null)
          .attempts(job.attempts())
          .fetchedAt(finishedAt)
          .updatedAt(finishedAt)
          .build();
    }

    FetchedPage page = fetcher.fetch(job.ownerId(), job.sourceUrl());
    ExtractedWebPage extracted = extractor.extract(page.bytes(), page.contentType(), page.url());
    String coverUrl =
        extracted.coverImageUrl() != null ? extracted.coverImageUrl() : job.coverImageUrl();
    CoverResult cover = fetchAndStoreCover(job.ownerId(), coverUrl);
    uploadedCoverAssetId[0] = cover.assetId();

    return CaptureSnapshot.builder()
        .captureId(job.captureId())
        .ownerId(job.ownerId())
        .status(SnapshotStatus.READY)
        .origin(SnapshotOrigin.SERVER)
        .title(firstNonBlank(extracted.title(), job.title()))
        .description(firstNonBlank(extracted.description(), job.description()))
        .siteName(firstNonBlank(extracted.siteName(), job.siteName()))
        .author(firstNonBlank(extracted.author(), job.author()))
        .coverAssetId(cover.assetId())
        .coverWidth(cover.width())
        .coverHeight(cover.height())
        .coverImageUrl(null)
        .readableMarkdown(extracted.readableMarkdown())
        .errorCode(null)
        .attempts(job.attempts())
        .fetchedAt(clock.instant().truncatedTo(ChronoUnit.MICROS))
        .updatedAt(clock.instant().truncatedTo(ChronoUnit.MICROS))
        .build();
  }

  private void discardOrphanCoverAsset(String ownerId, String coverAssetId) {
    AssetApi api = assets.getIfAvailable();
    if (api == null) {
      return;
    }
    boolean wasInterrupted = Thread.interrupted();
    try {
      api.discardUnreferenced(ownerId, coverAssetId);
    } catch (RuntimeException cleanupFailed) {
      log.warn(
          "快照未落库补偿清理封面附件失败，assetId={}，异常={}",
          coverAssetId,
          cleanupFailed.getClass().getSimpleName());
    } finally {
      if (wasInterrupted) {
        Thread.currentThread().interrupt();
      }
    }
  }

  private void releaseLeaseOnInterrupt(SnapshotJob job) {
    boolean wasInterrupted = Thread.interrupted();
    try {
      Instant now = clock.instant().truncatedTo(ChronoUnit.MICROS);
      snapshots.releaseLease(job, now);
    } catch (RuntimeException cleanupFailed) {
      log.debug(
          "停机释放快照租约失败，captureId={}，异常={}",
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

  private CoverResult fetchAndStoreCover(String ownerId, String coverUrl) {
    if (coverUrl == null || coverUrl.isBlank()) {
      return CoverResult.EMPTY;
    }
    AssetApi api = assets.getIfAvailable();
    if (api == null) {
      return CoverResult.EMPTY;
    }
    try {
      FetchedImage fetched = fetcher.fetchImage(ownerId, coverUrl);
      byte[] bytes = fetched.bytes();
      Optional<ImageMetadata> metadata = imageInspector.inspect(bytes);
      if (metadata.isEmpty()) {
        return CoverResult.EMPTY;
      }
      ImageMetadata image = metadata.get();
      AssetView uploaded =
          api.upload(ownerId, "capture-cover." + image.extension(), image.mediaType(), bytes);
      return new CoverResult(uploaded.id(), image.width(), image.height());
    } catch (RuntimeException ignored) {
      // 封面图抓取失败或对方防盗链时降级为无封面，不影响主文与元信息成功就绪。
      return CoverResult.EMPTY;
    }
  }

  private void handleFailure(SnapshotJob job, SnapshotError reason) {
    Instant now = clock.instant().truncatedTo(ChronoUnit.MICROS);
    if (reason.isRetryable() && job.attempts() < MAX_ATTEMPTS) {
      Instant nextAttempt = now.plusSeconds((long) job.attempts() * 15L);
      snapshots.scheduleRetry(job, reason.getCode(), nextAttempt, now);
      return;
    }
    CaptureSnapshot failed =
        CaptureSnapshot.builder()
            .captureId(job.captureId())
            .ownerId(job.ownerId())
            .status(SnapshotStatus.FAILED)
            .origin(job.origin())
            .title(job.title())
            .description(job.description())
            .siteName(job.siteName())
            .author(job.author())
            .coverImageUrl(null)
            .readableMarkdown(job.readableMarkdown())
            .errorCode(reason.getCode())
            .attempts(job.attempts())
            .fetchedAt(now)
            .updatedAt(now)
            .build();
    if (snapshots.complete(job, failed)) {
      workerSignal.signalEnrichment();
    }
  }

  private static String firstNonBlank(String primary, String fallback) {
    return primary != null && !primary.isBlank() ? primary : fallback;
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

  /**
   * 封面图下载并落盘后的结果记录。
   *
   * @param assetId 私有附件标识
   * @param width   像素宽度
   * @param height  像素高度
   */
  private record CoverResult(String assetId, Integer width, Integer height) {
    private static final CoverResult EMPTY = new CoverResult(null, null, null);
  }
}
