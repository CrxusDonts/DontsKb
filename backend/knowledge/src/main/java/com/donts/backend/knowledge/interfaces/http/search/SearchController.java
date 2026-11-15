package com.donts.backend.knowledge.interfaces.http.search;

import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.identity.api.CurrentActor;
import com.donts.backend.knowledge.application.search.SearchService;
import com.donts.backend.knowledge.domain.document.model.DocumentSummary;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/documents/search")
@RequiredArgsConstructor
public class SearchController {
  /**
   * 文档标题和正文投影的有界搜索用例。
   */
  private final SearchService search;

  /**
   * 服务端会话提供的可信账号，不接受客户端指定搜索归属。
   */
  private final CurrentActor actor;

  @GetMapping
  public ApiResponse<List<DocumentSummary>> search(
      @RequestParam(required = false) String q, @RequestParam(defaultValue = "50") int limit) {
    return ApiResponse.success(search.search(actor.requireUserId(), q, limit));
  }
}
