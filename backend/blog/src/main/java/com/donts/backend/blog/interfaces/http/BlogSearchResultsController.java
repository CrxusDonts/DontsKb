package com.donts.backend.blog.interfaces.http;

import com.donts.backend.blog.application.PublicBlogService;
import com.donts.backend.blog.application.dto.PublicBlogPostSummary;
import com.donts.backend.common.dto.PageResult;
import jakarta.servlet.http.HttpServletResponse;
import java.util.Map;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

/** 旧公开博客搜索地址保留原始分页 JSON，数据仍来自公开读服务。 */
@RestController
@RequiredArgsConstructor
public class BlogSearchResultsController {
  private final PublicBlogService service;

  @GetMapping("/blog/{siteKey}/-/search/results.json")
  public PageResult<PublicBlogPostSummary> search(
      @PathVariable String siteKey,
      @RequestParam(defaultValue = "") String q,
      @RequestParam(defaultValue = "1") String page,
      HttpServletResponse response) {
    response.setHeader(HttpHeaders.CACHE_CONTROL, "no-store");
    String term = q.trim();
    if (term.length() > 100) term = term.substring(0, 100);
    return service.publicSearch(siteKey, term, BlogPageNumber.parse(page), 20);
  }

  @ExceptionHandler(Exception.class)
  public ResponseEntity<Map<String, String>> unavailable() {
    return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
        .header(HttpHeaders.CACHE_CONTROL, "no-store")
        .body(Map.of("message", "暂时无法搜索，请稍后重试。"));
  }
}
