package com.donts.backend.capture.domain.repository;

import com.donts.backend.capture.domain.model.Capture;
import com.donts.backend.capture.domain.model.CaptureCreationReceipt;
import com.donts.backend.capture.domain.model.CaptureQuery;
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

  long countOwned(String ownerId, CaptureQuery query);

  List<Capture> listOwned(String ownerId, CaptureQuery query);
}
