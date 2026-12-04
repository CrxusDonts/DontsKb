package com.donts.backend.knowledge.interfaces.http.contentedit;

import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.identity.api.CurrentActor;
import com.donts.backend.knowledge.api.edit.CommitContentEdit;
import com.donts.backend.knowledge.api.edit.ContentEditPlan;
import com.donts.backend.knowledge.api.edit.ContentEditPreview;
import com.donts.backend.knowledge.application.contentedit.ContentEditService;
import com.donts.backend.knowledge.domain.document.model.ContentEditResult;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/documents/{id}/edits")
@RequiredArgsConstructor
public class ContentEditController {
  /**
   * 同一原生编辑计划的无写预览与事务提交。
   */
  private final ContentEditService edits;

  /**
   * 从会话取得可信账号，不接受模型或客户端指定身份。
   */
  private final CurrentActor actor;

  @PostMapping("/preview")
  public ApiResponse<ContentEditPreview> preview(
      @PathVariable String id, @RequestBody ContentEditPlan plan) {
    if (plan == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return ApiResponse.success(edits.preview(actor.requireUserId(), id, plan));
  }

  @PostMapping("/commit")
  public ApiResponse<ContentEditResult> commit(
      @PathVariable String id, @RequestBody CommitContentEdit request) {
    if (request == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return ApiResponse.success(edits.commit(actor.requireUserId(), id, request));
  }
}
