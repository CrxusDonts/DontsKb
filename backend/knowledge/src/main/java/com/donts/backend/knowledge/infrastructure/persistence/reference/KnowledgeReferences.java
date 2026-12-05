package com.donts.backend.knowledge.infrastructure.persistence.reference;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.api.KnowledgeApi.DocumentReference;
import com.donts.backend.knowledge.domain.reference.repository.DocumentReferenceLookup;
import java.util.LinkedHashSet;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.apache.commons.lang3.StringUtils;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

@Repository
@RequiredArgsConstructor
public class KnowledgeReferences implements DocumentReferenceLookup {
  /**
   * 知识模块内部限定归属的批量摘要查询，不跨模块暴露 SQL。
   */
  private final DocumentReferenceMapper mapper;

  @Override
  public List<DocumentReference> listOwnedDocuments(String ownerId, List<String> ids) {
    List<String> unique = validated(ids, 2500);
    return unique.isEmpty() ? List.of() : mapper.listOwned(ownerId, unique);
  }

  @Override
  @Transactional(propagation = Propagation.MANDATORY)
  public List<DocumentReference> requireActiveDocuments(String ownerId, List<String> ids) {
    List<String> unique = validated(ids, 100);
    if (unique.isEmpty()) {
      return List.of();
    }
    // 固定主键顺序取得共享锁，事务内绑定后其他请求才能将页面移入回收站。
    List<DocumentReference> found = mapper.lockActive(ownerId, unique);
    if (found.size() != unique.size()) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    return List.copyOf(found);
  }

  private List<String> validated(List<String> ids, int maximum) {
    if (ids == null || ids.size() > maximum || ids.stream().anyMatch(StringUtils::isBlank)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return List.copyOf(new LinkedHashSet<>(ids));
  }
}
