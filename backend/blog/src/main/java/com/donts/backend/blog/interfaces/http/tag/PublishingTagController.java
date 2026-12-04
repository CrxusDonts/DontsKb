package com.donts.backend.blog.interfaces.http.tag;

import com.donts.backend.blog.application.tag.PublishingTagService;
import com.donts.backend.blog.domain.model.PostRecord;
import com.donts.backend.blog.domain.tag.model.ManagementTag;
import com.donts.backend.blog.domain.tag.model.TagChange;
import com.donts.backend.blog.interfaces.http.tag.dto.ChangeInput;
import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.common.dto.PageResult;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.http.SecurityHttpHeaders;
import com.donts.backend.identity.api.CurrentActor;
import jakarta.servlet.http.HttpServletResponse;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpHeaders;
import org.springframework.web.bind.annotation.*;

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
    response.setHeader(HttpHeaders.CACHE_CONTROL, SecurityHttpHeaders.CACHE_CONTROL_NO_STORE);
    response.setHeader(SecurityHttpHeaders.X_CONTENT_TYPE_OPTIONS, SecurityHttpHeaders.NOSNIFF);
  }

  @GetMapping
  public ApiResponse<PageResult<ManagementTag>> list(
      @RequestParam(defaultValue = "") String q,
      @RequestParam(defaultValue = "1") int page,
      @RequestParam(defaultValue = "50") int pageSize) {
    PageResult<ManagementTag> tags = service.list(actor.requireUserId(), q, page, pageSize);
    return ApiResponse.success(tags);
  }

  @PostMapping("/changes")
  public ApiResponse<List<PostRecord>> change(@RequestBody ChangeInput input) {
    if (input == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String owner = actor.requireUserId();
    TagChange change = new TagChange(input.slug(), input.replacement(), input.posts());
    List<PostRecord> posts = service.change(owner, change);
    return ApiResponse.success(posts);
  }
}
