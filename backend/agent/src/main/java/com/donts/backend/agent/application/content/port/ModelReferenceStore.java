package com.donts.backend.agent.application.content.port;

import com.donts.backend.agent.application.content.dto.ModelReference;
import java.util.Optional;

/** 调用方在 fenced 事务中读写精确版本引用。 */
public interface ModelReferenceStore {
  ModelReference insert(ModelReference reference);

  Optional<ModelReference> find(String ref);
}
