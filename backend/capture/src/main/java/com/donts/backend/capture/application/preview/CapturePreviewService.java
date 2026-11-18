package com.donts.backend.capture.application.preview;

import com.donts.backend.capture.application.preview.port.CapturePreviewWorkerPort;
import com.donts.backend.capture.application.preview.port.WebMetadataParser;
import com.donts.backend.capture.application.preview.port.WebPageFetcher;
import com.donts.backend.capture.application.preview.port.WebPageFetcher.FetchedPage;
import com.donts.backend.capture.domain.model.Capture;
import com.donts.backend.capture.domain.model.CaptureInput;
import com.donts.backend.capture.domain.preview.model.CapturePreview;
import com.donts.backend.capture.domain.preview.model.PreviewFailure;
import com.donts.backend.capture.domain.preview.model.PreviewJob;
import com.donts.backend.capture.domain.preview.model.WebMetadata;
import com.donts.backend.capture.domain.preview.repository.PreviewRepository;
import com.donts.backend.capture.domain.repository.CaptureRepository;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
public class CapturePreviewService implements CapturePreviewWorkerPort {
  /**
   * 活动归属卡片与可信原始来源。
   */
  private final CaptureRepository captures;

  /**
   * 独立元数据任务与租约存储。
   */
  private final PreviewRepository previews;

  /**
   * 具备DNS钉住和全程deadline的公共网页适配。
   */
  private final WebPageFetcher fetcher;

  /**
   * 仅纯字节解析，禁止远程图片或脚本执行。
   */
  private final WebMetadataParser parser;

  /**
   * 实际完成时刻。
   */
  private final Clock clock;

  public CapturePreview get(String owner, String id) {
    requireSource(owner, id);
    return previews.listOwned(owner, List.of(id)).stream()
        .findFirst()
        .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
  }

  @Transactional
  public CapturePreview retry(String owner, String id) {
    if (!captures.lockOwner(owner)) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    requireSource(owner, id);
    previews.schedule(owner, id, clock.instant());
    if (!previews.retry(owner, id, clock.instant())) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    return get(owner, id);
  }

  @Override
  public boolean runOne() {
    Instant now = clock.instant();
    Optional<PreviewJob> claimed =
        previews.claim(UUID.randomUUID().toString(), now, now.plusSeconds(30));
    if (claimed.isEmpty()) {
      return false;
    }
    PreviewJob job = claimed.get();
    CapturePreview result;
    // 任务认领事务已提交，DNS/HTTP不持有卡片或账号数据库锁。
    try {
      FetchedPage response = fetcher.fetch(job.sourceUrl());
      WebMetadata metadata = parser.parse(response.bytes(), response.contentType(), response.url());
      result = CapturePreview.ready(job.captureId(), metadata, clock.instant());
    } catch (PreviewFailure failure) {
      result = CapturePreview.unavailable(job.captureId(), failure.getReason(), clock.instant());
    }
    // 租约和活动状态再次判断；被回收或由另一任务认领后，不覆盖其结果。
    previews.complete(job, result);
    return true;
  }

  private Capture requireSource(String owner, String id) {
    Capture capture =
        captures
            .findOwned(owner, CaptureInput.id(id))
            .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    if (capture.trashedAt() != null || capture.sourceUrl() == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    return capture;
  }
}
