package com.donts.backend.knowledge.interfaces.http.reference;

import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.identity.api.CurrentActor;
import com.donts.backend.knowledge.application.reference.ReferenceService;
import com.donts.backend.knowledge.domain.reference.model.Backlink;
import com.donts.backend.knowledge.domain.reference.model.DocumentLink;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/documents/{id}")
@RequiredArgsConstructor
public class ReferenceController {
  /**
   * 当前正文关系的归属读取入口。
   */
  private final ReferenceService references;

  /**
   * 当前会话身份，不能由请求自报归属。
   */
  private final CurrentActor actor;

  @GetMapping("/backlinks")
  public ApiResponse<List<Backlink>> backlinks(
      @PathVariable String id, @RequestParam(defaultValue = "100") int limit) {
    return ApiResponse.success(references.backlinks(actor.requireUserId(), id, limit));
  }

  @GetMapping("/outbound-links")
  public ApiResponse<List<DocumentLink>> outbound(@PathVariable String id) {
    return ApiResponse.success(references.outbound(actor.requireUserId(), id));
  }
}
