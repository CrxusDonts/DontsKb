package com.donts.backend.http.search;

import com.donts.backend.application.search.GlobalSearchService;
import com.donts.backend.application.search.dto.SearchPage;
import com.donts.backend.application.search.dto.SearchQuery;
import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.identity.api.CurrentActor;
import java.time.Instant;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/search")
@RequiredArgsConstructor
public class GlobalSearchController {
  /**
   * 实际执行跨业务搜索、筛选与游标合并。
   */
  private final GlobalSearchService search;

  /**
   * 从会话取得可信账号。
   */
  private final CurrentActor actor;

  @GetMapping
  public ApiResponse<SearchPage> search(
      @RequestParam String q,
      @RequestParam(defaultValue = "all") String scope,
      @RequestParam(required = false) String tag,
      @RequestParam(required = false) String rootDocumentId,
      @RequestParam(required = false) Instant updatedAfter,
      @RequestParam(defaultValue = "20") int limit,
      @RequestParam(required = false) String cursor) {
    return ApiResponse.success(
        search.search(
            actor.requireUserId(),
            new SearchQuery(q, scope, tag, rootDocumentId, updatedAfter, limit, cursor)));
  }
}
