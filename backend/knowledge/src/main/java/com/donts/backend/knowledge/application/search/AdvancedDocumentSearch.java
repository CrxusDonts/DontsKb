package com.donts.backend.knowledge.application.search;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.api.KnowledgeSearchApi;
import com.donts.backend.knowledge.domain.tag.model.Tag;
import com.donts.backend.knowledge.infrastructure.persistence.search.SearchMapper;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

@Service
@RequiredArgsConstructor
public class AdvancedDocumentSearch implements KnowledgeSearchApi {
  /**
   * 实际执行字面匹配、块定位、标签、子树、时间与游标筛选的查询边界。
   */
  private final SearchMapper mapper;

  @Override
  public List<SearchHit> search(String ownerId, Query query) {
    if (query == null || query.q() == null || query.limit() < 1 || query.limit() > 101) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String q = query.q().strip();
    if (q.isEmpty()
        || q.codePointCount(0, q.length()) > 200
        || q.codePoints().anyMatch(Character::isISOControl)
        || !StandardCharsets.UTF_8.newEncoder().canEncode(q)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String tag = query.tag() == null ? null : Tag.normalizeName(query.tag());
    String root = query.rootDocumentId();
    if (root != null) {
      try {
        if (root.length() != 36 || !UUID.fromString(root).toString().equalsIgnoreCase(root)) {
          throw new IllegalArgumentException("Invalid UUID");
        }
        root = UUID.fromString(root).toString();
      } catch (IllegalArgumentException invalid) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
      if (!mapper.activeOwnedRoot(ownerId, root)) {
        throw new BusinessException(ErrorCode.NOT_FOUND);
      }
    }
    String pattern = SearchMapper.containsPattern(q);
    return mapper.detailed(
        ownerId, q, pattern, tag, root, query.updatedAfter(), query.after(), query.limit());
  }
}
