package com.donts.backend.capture.infrastructure.persistence.preview;

import com.donts.backend.capture.domain.preview.model.CapturePreview;
import com.donts.backend.capture.domain.preview.model.PreviewJob;
import com.donts.backend.capture.domain.preview.model.WebMetadata;
import com.donts.backend.capture.domain.preview.repository.PreviewRepository;
import com.donts.backend.capture.infrastructure.persistence.preview.CapturePreviewMapper.Row;
import com.donts.backend.common.json.JsonUtils;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

@Repository
@RequiredArgsConstructor
public class MybatisPreviews implements PreviewRepository {
  /**
   * 归属过滤和租约条件在SQL中再次执行。
   */
  private final CapturePreviewMapper mapper;

  @Override
  public void schedule(String owner, String id, Instant now) {
    mapper.schedule(owner, id, now);
  }

  @Override
  public boolean retry(String owner, String id, Instant now) {
    return mapper.retry(owner, id, now) == 1;
  }

  @Override
  public List<CapturePreview> listOwned(String owner, List<String> ids) {
    if (ids.isEmpty()) {
      return List.of();
    }
    List<Row> rows = mapper.listOwned(owner, ids);
    return rows.stream()
        .map(
            row -> {
              WebMetadata metadata =
                  row.metadata() == null
                      ? null
                      : JsonUtils.fromJson(row.metadata(), WebMetadata.class);
              return new CapturePreview(
                  row.captureId(), row.status(), metadata, row.errorCode(), row.checkedAt());
            })
        .toList();
  }

  @Override
  @Transactional
  public Optional<PreviewJob> claim(String lease, Instant now, Instant until) {
    return Optional.ofNullable(mapper.claim(lease, now, until));
  }

  @Override
  public boolean complete(PreviewJob job, CapturePreview result) {
    String ownerId = job.ownerId();
    String captureId = job.captureId();
    String leaseId = job.leaseId();
    String status = result.status();
    String metadata = result.metadata() == null ? null : JsonUtils.toJson(result.metadata());
    return mapper.complete(
            ownerId, captureId, leaseId, status, metadata, result.errorCode(), result.checkedAt())
        == 1;
  }
}
