package com.donts.backend.agent.infrastructure.persistence.content;

import com.donts.backend.agent.application.content.dto.ModelReference;
import com.donts.backend.agent.application.content.port.ModelReferenceStore;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;

@Repository
@RequiredArgsConstructor
public class MybatisModelReferenceStore implements ModelReferenceStore {
  /** 协作依赖 mapper。 */
  private final ModelReferenceMapper mapper;

  @Override
  public ModelReference insert(ModelReference reference) {
    mapper.insert(reference);
    return mapper.findExact(reference);
  }

  @Override
  public Optional<ModelReference> find(String ref) {
    return Optional.ofNullable(mapper.find(ref));
  }
}
