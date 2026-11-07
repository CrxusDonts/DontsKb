package com.donts.backend.publishing.interfaces.http.tag;

import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.common.dto.PageResult;
import com.donts.backend.identity.api.CurrentActor;
import com.donts.backend.publishing.application.tag.PublishingTagService;
import com.donts.backend.publishing.domain.model.PostRecord;
import com.donts.backend.publishing.domain.tag.model.ManagementTag;
import com.donts.backend.publishing.domain.tag.model.TagChange;
import com.donts.backend.publishing.interfaces.http.tag.dto.ChangeInput;
import jakarta.servlet.http.HttpServletResponse;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpHeaders;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.ModelAttribute;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/publishing/tags")
@RequiredArgsConstructor
public class PublishingTagController {
  /**
   * 完整目录与原子批量CAS用例。
   */
  private final PublishingTagService service;

  /**
   * 服务端可信账号。
   */
  private final CurrentActor actor;

  @ModelAttribute
  public void headers(HttpServletResponse response) {
    response.setHeader(HttpHeaders.CACHE_CONTROL, "no-store");
    response.setHeader("X-Content-Type-Options", "nosniff");
  }

  @GetMapping
  public ApiResponse<PageResult<ManagementTag>> list(
      @RequestParam(defaultValue = "") String q,
      @RequestParam(defaultValue = "1") int page,
      @RequestParam(defaultValue = "50") int pageSize) {
    return ApiResponse.success(service.list(actor.requireUserId(), q, page, pageSize));
  }

  @PostMapping("/changes")
  public ApiResponse<List<PostRecord>> change(@RequestBody ChangeInput input) {
    return ApiResponse.success(
        service.change(
            actor.requireUserId(),
            new TagChange(input.slug(), input.replacement(), input.posts())));
  }
}
