package com.donts.backend.knowledge.interfaces.http.trash;

import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.common.dto.PageResult;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.identity.api.CurrentActor;
import com.donts.backend.knowledge.application.trash.TrashService;
import com.donts.backend.knowledge.domain.document.model.Document;
import com.donts.backend.knowledge.domain.trash.model.TrashSummary;
import com.donts.backend.knowledge.interfaces.http.trash.dto.TrashRevisionRequest;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequiredArgsConstructor
public class TrashController {
  /**
   * 单篇软删除、回收站列表与恢复的业务流程。
   */
  private final TrashService trash;

  /**
   * 当前可信会话身份，不接受客户端自报账号。
   */
  private final CurrentActor actor;

  @PostMapping("/api/v1/documents/{id}/trash")
  public ApiResponse<Document> trash(
      @PathVariable String id, @RequestBody TrashRevisionRequest request) {
    String ownerId = actor.requireUserId();
    if (request == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return ApiResponse.success(trash.trash(ownerId, id, request.baseRevision()));
  }

  @GetMapping("/api/v1/trash")
  public ApiResponse<PageResult<TrashSummary>> list(
      @RequestParam(defaultValue = "1") int page, @RequestParam(defaultValue = "20") int pageSize) {
    return ApiResponse.success(trash.page(actor.requireUserId(), page, pageSize));
  }

  @PostMapping("/api/v1/trash/{id}/restore")
  public ApiResponse<Document> restore(
      @PathVariable String id, @RequestBody TrashRevisionRequest request) {
    String ownerId = actor.requireUserId();
    if (request == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return ApiResponse.success(trash.restore(ownerId, id, request.baseRevision()));
  }
}
