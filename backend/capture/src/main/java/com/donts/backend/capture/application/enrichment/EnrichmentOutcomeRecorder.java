package com.donts.backend.capture.application.enrichment;

import com.donts.backend.capture.domain.enrichment.model.CaptureEnrichment;
import com.donts.backend.capture.domain.enrichment.model.EnrichmentJob;
import com.donts.backend.capture.domain.enrichment.repository.CaptureEnrichmentRepository;
import com.donts.backend.capture.domain.repository.CaptureRepository;
import java.time.Instant;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * 在单一数据库事务内提交 AI 理解结果并原子替换 origin='ai' 标签链接。
 */
@Component
@RequiredArgsConstructor
public class EnrichmentOutcomeRecorder {
  /**
   * AI 理解任务存储。
   */
  private final CaptureEnrichmentRepository enrichments;

  /**
   * 收集卡片与标签存储。
   */
  private final CaptureRepository captures;

  @Transactional
  public void recordReady(
      EnrichmentJob job, CaptureEnrichment enrichment, List<String> aiTagNames, Instant now) {
    if (enrichments.complete(job, enrichment)) {
      captures.replaceAiTags(job.ownerId(), job.captureId(), aiTagNames, now);
    }
  }
}
