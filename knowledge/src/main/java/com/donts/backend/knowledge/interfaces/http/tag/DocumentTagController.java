package com.donts.backend.knowledge.interfaces.http.tag;

import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.identity.api.CurrentActor;
import com.donts.backend.knowledge.application.tag.TagService;
import com.donts.backend.knowledge.domain.tag.model.Tag;
import com.donts.backend.knowledge.interfaces.http.tag.dto.ReplaceDocumentTagsRequest;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/documents/{documentId}/tags")
@RequiredArgsConstructor
public class DocumentTagController {
  /**
   * 活动文档的完整标签集合用例。
   */
  private final TagService tags;

  /**
   * 可信身份入口，归属不来自请求正文。
   */
  private final CurrentActor actor;

  @GetMapping
  public ApiResponse<List<Tag>> list(@PathVariable String documentId) {
    return ApiResponse.success(tags.listDocumentTags(actor.requireUserId(), documentId));
  }

  @PutMapping
  public ApiResponse<List<Tag>> replace(
      @PathVariable String documentId, @RequestBody ReplaceDocumentTagsRequest request) {
    String ownerId = actor.requireUserId();
    if (request == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return ApiResponse.success(tags.replaceDocumentTags(ownerId, documentId, request.tagIds()));
  }
}
