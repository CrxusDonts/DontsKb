package com.donts.backend.capture.infrastructure.persistence.enrichment;

import com.donts.backend.capture.domain.enrichment.model.CaptureEnrichment;
import com.donts.backend.capture.domain.enrichment.model.EnrichmentJob;
import com.donts.backend.capture.domain.enrichment.model.EnrichmentStatus;
import com.donts.backend.capture.domain.enrichment.repository.CaptureEnrichmentRepository;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;

/**
 * 基于 MyBatis 的收集卡片 AI 理解任务与结果持久化适配器。
 */
@Repository
@RequiredArgsConstructor
public class MybatisCaptureEnrichments implements CaptureEnrichmentRepository {
  /**
   * 底层 AI 理解 Mapper。
   */
  private final CaptureEnrichmentMapper mapper;

  @Override
  public void scheduleInitial(String ownerId, String captureId, Instant now) {
    mapper.scheduleInitial(ownerId, captureId, now);
  }

  @Override
  public boolean scheduleReEnrich(String ownerId, String captureId, Instant now) {
    return mapper.scheduleReEnrich(ownerId, captureId, now) > 0;
  }

  @Override
  public List<CaptureEnrichment> listOwned(String ownerId, List<String> captureIds) {
    if (captureIds == null || captureIds.isEmpty()) {
      return List.of();
    }
    return mapper.listOwned(ownerId, captureIds).stream()
        .map(MybatisCaptureEnrichments::toDomain)
        .toList();
  }

  @Override
  public Optional<CaptureEnrichment> findOwned(String ownerId, String captureId) {
    CaptureEnrichmentRow row = mapper.findOwned(ownerId, captureId);
    return Optional.ofNullable(row).map(MybatisCaptureEnrichments::toDomain);
  }

  @Override
  public Optional<EnrichmentJob> claim(String leaseOwner, Instant now, Instant leaseExpiresAt) {
    CaptureEnrichmentRow row = mapper.claim(leaseOwner, now, leaseExpiresAt);
    if (row == null) {
      return Optional.empty();
    }
    return Optional.of(
        new EnrichmentJob(row.getCaptureId(), row.getOwnerId(), row.getAttempts(), leaseOwner));
  }

  @Override
  public boolean complete(EnrichmentJob job, CaptureEnrichment result) {
    return mapper.complete(toRow(result), job.leaseOwner()) > 0;
  }

  @Override
  public boolean scheduleRetry(
      EnrichmentJob job, String errorCode, Instant nextAttemptAt, Instant now) {
    return mapper.scheduleRetry(
            job.captureId(), job.ownerId(), job.leaseOwner(), errorCode, nextAttemptAt, now)
        > 0;
  }

  @Override
  public boolean releaseLease(EnrichmentJob job, Instant now) {
    return mapper.releaseLease(job.captureId(), job.ownerId(), job.leaseOwner(), now) > 0;
  }

  private static CaptureEnrichmentRow toRow(CaptureEnrichment enrichment) {
    CaptureEnrichmentRow row = new CaptureEnrichmentRow();
    row.setCaptureId(enrichment.captureId());
    row.setOwnerId(enrichment.ownerId());
    row.setStatus(enrichment.status().getCode());
    row.setSummary(enrichment.summary());
    row.setImageCaption(enrichment.imageCaption());
    row.setModelName(enrichment.modelName());
    row.setBasis(enrichment.basis());
    row.setErrorCode(enrichment.errorCode());
    row.setAttempts(enrichment.attempts());
    row.setEnrichedAt(enrichment.enrichedAt());
    row.setUpdatedAt(enrichment.updatedAt());
    return row;
  }

  private static CaptureEnrichment toDomain(CaptureEnrichmentRow row) {
    CaptureEnrichment.CaptureEnrichmentBuilder builder = CaptureEnrichment.builder();
    builder.captureId(row.getCaptureId());
    builder.ownerId(row.getOwnerId());
    builder.status(EnrichmentStatus.fromCode(row.getStatus()));
    builder.summary(row.getSummary());
    builder.imageCaption(row.getImageCaption());
    builder.modelName(row.getModelName());
    builder.basis(row.getBasis());
    builder.errorCode(row.getErrorCode());
    builder.attempts(row.getAttempts());
    builder.enrichedAt(row.getEnrichedAt());
    builder.updatedAt(row.getUpdatedAt());
    return builder.build();
  }
}
