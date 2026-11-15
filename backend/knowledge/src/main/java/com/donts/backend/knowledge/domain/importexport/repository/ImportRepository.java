package com.donts.backend.knowledge.domain.importexport.repository;

import com.donts.backend.knowledge.domain.importexport.model.ImportOperation;
import java.util.Optional;

public interface ImportRepository {
  boolean lockOwner(String owner);

  Optional<ImportOperation> find(String owner, String operationId);

  void insert(String owner, ImportOperation operation);

  void update(String owner, ImportOperation operation);
}
