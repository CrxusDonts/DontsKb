package com.donts.backend.capture.domain.preview.repository;

import com.donts.backend.capture.domain.preview.model.CapturePreview;
import com.donts.backend.capture.domain.preview.model.PreviewJob;
import java.time.Instant;
import java.util.List;
import java.util.Optional;

public interface PreviewRepository {
  void schedule(String owner, String captureId, Instant now);

  boolean retry(String owner, String captureId, Instant now);

  List<CapturePreview> listOwned(String owner, List<String> captureIds);

  Optional<PreviewJob> claim(String leaseId, Instant now, Instant leaseUntil);

  boolean complete(PreviewJob job, CapturePreview result);
}
