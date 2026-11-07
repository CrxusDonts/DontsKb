package com.donts.backend.knowledge.infrastructure.persistence.reference;

import com.donts.backend.knowledge.domain.reference.model.Backlink;
import com.donts.backend.knowledge.domain.reference.repository.ReferenceRepository;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;

@Repository
@RequiredArgsConstructor
public class MybatisReferences implements ReferenceRepository {
  /**
   * 当前关系投影读取，SQL验证双端归属及活动状态。
   */
  private final ContentProjectionMapper mapper;

  @Override
  public List<Backlink> backlinks(String ownerId, String documentId, int limit) {
    return mapper.backlinks(ownerId, documentId, limit);
  }
}
