package com.donts.backend.capture.infrastructure.persistence.snapshot;

import com.donts.backend.capture.domain.snapshot.model.CaptureSnapshot;
import com.donts.backend.capture.domain.snapshot.model.SnapshotJob;
import com.donts.backend.capture.domain.snapshot.model.SnapshotOrigin;
import com.donts.backend.capture.domain.snapshot.model.SnapshotStatus;
import com.donts.backend.capture.domain.snapshot.repository.CaptureSnapshotRepository;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;

/**
 * 基于 MyBatis 的网页正文快照与封面图任务持久化适配器。
 */
@Repository
@RequiredArgsConstructor
public class MybatisCaptureSnapshots implements CaptureSnapshotRepository {
  /**
   * 底层快照 Mapper。
   */
  private final CaptureSnapshotMapper mapper;

  @Override
  public void upsertInitial(CaptureSnapshot snapshot) {
    mapper.upsertInitial(toRow(snapshot));
  }

  @Override
  public boolean scheduleRefresh(String ownerId, String captureId, Instant now) {
    return mapper.scheduleRefresh(ownerId, captureId, now) > 0;
  }

  @Override
  public List<CaptureSnapshot> listOwned(String ownerId, List<String> captureIds) {
    if (captureIds == null || captureIds.isEmpty()) {
      return List.of();
    }
    return mapper.listOwned(ownerId, captureIds).stream()
        .map(MybatisCaptureSnapshots::toDomain)
        .toList();
  }

  @Override
  public Optional<CaptureSnapshot> findOwned(String ownerId, String captureId) {
    CaptureSnapshotRow row = mapper.findOwned(ownerId, captureId);
    return Optional.ofNullable(row).map(MybatisCaptureSnapshots::toDomain);
  }

  @Override
  public Optional<SnapshotJob> claim(String leaseOwner, Instant now, Instant leaseExpiresAt) {
    CaptureSnapshotRow row = mapper.claim(leaseOwner, now, leaseExpiresAt);
    if (row == null) {
      return Optional.empty();
    }
    SnapshotJob.SnapshotJobBuilder builder = SnapshotJob.builder();
    builder.captureId(row.getCaptureId());
    builder.ownerId(row.getOwnerId());
    builder.sourceUrl(row.getSourceUrl());
    builder.origin(SnapshotOrigin.fromCode(row.getOrigin()));
    builder.title(row.getTitle());
    builder.description(row.getDescription());
    builder.siteName(row.getSiteName());
    builder.author(row.getAuthor());
    builder.coverImageUrl(row.getCoverImageUrl());
    builder.readableMarkdown(row.getReadableMarkdown());
    builder.attempts(row.getAttempts());
    builder.leaseOwner(leaseOwner);
    SnapshotJob job = builder.build();
    return Optional.of(job);
  }

  @Override
  public boolean complete(SnapshotJob job, CaptureSnapshot result) {
    return mapper.complete(toRow(result), job.leaseOwner()) > 0;
  }

  @Override
  public boolean scheduleRetry(
      SnapshotJob job, String errorCode, Instant nextAttemptAt, Instant now) {
    return mapper.scheduleRetry(
            job.captureId(), job.ownerId(), job.leaseOwner(), errorCode, nextAttemptAt, now)
        > 0;
  }

  @Override
  public boolean releaseLease(SnapshotJob job, Instant now) {
    return mapper.releaseLease(job.captureId(), job.ownerId(), job.leaseOwner(), now) > 0;
  }

  private static CaptureSnapshotRow toRow(CaptureSnapshot snapshot) {
    CaptureSnapshotRow row = new CaptureSnapshotRow();
    row.setCaptureId(snapshot.captureId());
    row.setOwnerId(snapshot.ownerId());
    row.setStatus(snapshot.status().getCode());
    row.setOrigin(snapshot.origin().getCode());
    row.setTitle(snapshot.title());
    row.setDescription(snapshot.description());
    row.setSiteName(snapshot.siteName());
    row.setAuthor(snapshot.author());
    row.setCoverAssetId(snapshot.coverAssetId());
    row.setCoverWidth(snapshot.coverWidth());
    row.setCoverHeight(snapshot.coverHeight());
    row.setCoverImageUrl(snapshot.coverImageUrl());
    row.setReadableMarkdown(snapshot.readableMarkdown());
    row.setErrorCode(snapshot.errorCode());
    row.setAttempts(snapshot.attempts());
    row.setFetchedAt(snapshot.fetchedAt());
    row.setUpdatedAt(snapshot.updatedAt());
    return row;
  }

  private static CaptureSnapshot toDomain(CaptureSnapshotRow row) {
    CaptureSnapshot.CaptureSnapshotBuilder builder = CaptureSnapshot.builder();
    builder.captureId(row.getCaptureId());
    builder.ownerId(row.getOwnerId());
    builder.status(SnapshotStatus.fromCode(row.getStatus()));
    builder.origin(SnapshotOrigin.fromCode(row.getOrigin()));
    builder.title(row.getTitle());
    builder.description(row.getDescription());
    builder.siteName(row.getSiteName());
    builder.author(row.getAuthor());
    builder.coverAssetId(row.getCoverAssetId());
    builder.coverWidth(row.getCoverWidth());
    builder.coverHeight(row.getCoverHeight());
    builder.coverImageUrl(row.getCoverImageUrl());
    builder.readableMarkdown(row.getReadableMarkdown());
    builder.errorCode(row.getErrorCode());
    builder.attempts(row.getAttempts());
    builder.fetchedAt(row.getFetchedAt());
    builder.updatedAt(row.getUpdatedAt());
    return builder.build();
  }
}
