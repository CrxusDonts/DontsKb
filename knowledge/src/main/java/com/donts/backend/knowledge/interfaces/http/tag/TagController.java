package com.donts.backend.knowledge.interfaces.http.tag;

import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.identity.api.CurrentActor;
import com.donts.backend.knowledge.application.tag.TagService;
import com.donts.backend.knowledge.domain.document.model.DocumentSummary;
import com.donts.backend.knowledge.domain.tag.model.Tag;
import com.donts.backend.knowledge.interfaces.http.tag.dto.TagNameRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpHeaders;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/tags")
@RequiredArgsConstructor
public class TagController {
  /**
   * 标签管理与按标签查询的完整用例。
   */
  private final TagService tags;

  /**
   * 可信服务端会话身份，不接受请求指定 ownerId。
   */
  private final CurrentActor actor;

  @GetMapping
  public ApiResponse<List<Tag>> list(@RequestParam(defaultValue = "50") int limit) {
    return ApiResponse.success(tags.list(actor.requireUserId(), limit));
  }

  @GetMapping("/by-name")
  public ApiResponse<Tag> byName(@RequestParam String name) {
    return ApiResponse.success(tags.getByName(actor.requireUserId(), name));
  }

  @GetMapping("/{id}")
  public ApiResponse<Tag> get(@PathVariable String id) {
    return ApiResponse.success(tags.get(actor.requireUserId(), id));
  }

  @PostMapping
  public ApiResponse<Tag> create(
      @RequestBody TagNameRequest request, HttpServletResponse response) {
    String ownerId = actor.requireUserId();
    if (request == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    Tag created = tags.create(ownerId, request.name());
    response.setStatus(HttpServletResponse.SC_CREATED);
    response.setHeader(HttpHeaders.LOCATION, "/api/v1/tags/" + created.id());
    return ApiResponse.success(created);
  }

  @PutMapping("/{id}")
  public ApiResponse<Tag> rename(@PathVariable String id, @RequestBody TagNameRequest request) {
    String ownerId = actor.requireUserId();
    if (request == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return ApiResponse.success(tags.rename(ownerId, id, request.name()));
  }

  @DeleteMapping("/{id}")
  public ApiResponse<Void> delete(@PathVariable String id) {
    tags.delete(actor.requireUserId(), id);
    return ApiResponse.success(null);
  }

  @GetMapping("/{id}/documents")
  public ApiResponse<List<DocumentSummary>> documents(
      @PathVariable String id, @RequestParam(defaultValue = "50") int limit) {
    return ApiResponse.success(tags.listDocuments(actor.requireUserId(), id, limit));
  }
}
