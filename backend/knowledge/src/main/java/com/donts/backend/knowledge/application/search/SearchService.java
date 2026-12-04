package com.donts.backend.knowledge.application.search;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.search.SearchQueryText;
import com.donts.backend.common.sql.SqlPatterns;
import com.donts.backend.knowledge.domain.document.model.DocumentSummary;
import com.donts.backend.knowledge.infrastructure.persistence.search.SearchMapper;
import com.donts.backend.knowledge.infrastructure.persistence.search.SearchRow;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

@Service
@RequiredArgsConstructor
public class SearchService {
  /**
   * 执行只读搜索查询。
   */
  private final SearchMapper mapper;

  public List<DocumentSummary> search(String ownerId, String query, int limit) {
    // 1. 校验有界的搜索输入，按码点计数，并拒绝数据库无法保存的字符和控制符。
    if (limit < 1 || limit > 100) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String normalized = SearchQueryText.normalize(query);

    // 2. 将可信账号与转义后的小写包含模式作为查询条件，只映射可公开的摘要；存储失败不能伪装为空结果。
    String pattern = SqlPatterns.containsLike(normalized);
    List<SearchRow> rows = mapper.searchOwned(ownerId, normalized, pattern, limit);
    return rows.stream()
        .map(row -> new DocumentSummary(row.id(), row.title(), row.revision(), row.updatedAt()))
        .toList();
  }
}
