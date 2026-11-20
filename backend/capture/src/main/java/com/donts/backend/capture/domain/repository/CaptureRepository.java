package com.donts.backend.capture.domain.repository;

import com.donts.backend.capture.domain.model.Capture;
import com.donts.backend.capture.domain.model.CaptureCreationReceipt;
import com.donts.backend.capture.domain.model.CaptureQuery;
import com.donts.backend.capture.domain.model.CaptureTagCount;
import com.donts.backend.capture.domain.model.DuplicateCaptureSummary;
import java.time.Instant;
import java.util.List;
import java.util.Optional;

public interface CaptureRepository {
  boolean lockOwner(String ownerId);

  Optional<CaptureCreationReceipt> findCreation(String ownerId, String operationId);

  void recordCreation(String ownerId, String operationId, String requestHash, Capture original);

  void insert(Capture capture);

  Optional<Capture> findOwned(String ownerId, String captureId);

  boolean update(Capture capture, long baseRevision);

  void replaceDocumentLinks(String ownerId, String captureId, List<String> documentIds);

  List<String> replaceTags(String ownerId, String captureId, List<String> tags, Instant now);

  List<CaptureTagCount> listTagCounts(String ownerId, int limit);

  List<DuplicateCaptureSummary> listDuplicateCapturesByUrl(
      String ownerId, String sourceUrl, String excludeCaptureId, int limit);

  long countOwned(String ownerId, CaptureQuery query);

  List<Capture> listOwned(String ownerId, CaptureQuery query);
}
