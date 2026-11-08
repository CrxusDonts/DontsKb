package com.donts.backend.capture.interfaces.http.workflow;

import com.donts.backend.capture.application.workflow.CaptureWorkflowService;
import com.donts.backend.capture.application.workflow.dto.*;
import com.donts.backend.capture.domain.workflow.model.CaptureBatchAction;
import com.donts.backend.capture.domain.workflow.model.CapturePreviewMode;
import com.donts.backend.capture.domain.workflow.model.CaptureSelection;
import com.donts.backend.capture.interfaces.http.workflow.dto.BatchRequest;
import com.donts.backend.capture.interfaces.http.workflow.dto.ConfirmationRequest;
import com.donts.backend.capture.interfaces.http.workflow.dto.PreviewRequest;
import com.donts.backend.capture.interfaces.http.workflow.dto.SelectionRequest;
import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.identity.api.CurrentActor;
import java.util.List;
import java.util.Objects;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/captures")
@RequiredArgsConstructor
public class CaptureWorkflowController {
  /**
   * 冻结预览、显式确认与整批操作用例。
   */
  private final CaptureWorkflowService workflows;

  /**
   * 当前会话的可信账号，不接受操作参数自报 owner。
   */
  private final CurrentActor actor;

  @PostMapping("/document-previews")
  public ApiResponse<PreviewResponse> preview(@RequestBody PreviewRequest request) {
    String ownerId = actor.requireUserId();
    if (request == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    CapturePreviewMode mode = CapturePreviewMode.fromCode(request.getMode());
    if (mode == CapturePreviewMode.APPEND
        && (request.provided("title")
            || request.provided("parentId")
            || request.provided("position"))) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (mode == CapturePreviewMode.CREATE
        && (request.provided("targetDocumentId") || request.provided("targetBaseRevision"))) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    PreviewInput input =
        PreviewInput.builder()
            .clientOperationId(request.getClientOperationId())
            .mode(mode)
            .items(selections(request.getItems()))
            .title(request.getTitle())
            .parentId(request.getParentId())
            .position(request.getPosition())
            .targetDocumentId(request.getTargetDocumentId())
            .targetBaseRevision(request.getTargetBaseRevision())
            .build();
    PreviewResponse preview = workflows.preview(ownerId, input);
    return ApiResponse.success(preview);
  }

  @GetMapping("/document-previews/{id}")
  public ApiResponse<PreviewResponse> getPreview(@PathVariable String id) {
    PreviewResponse preview = workflows.getPreview(actor.requireUserId(), id);
    return ApiResponse.success(preview);
  }

  @PostMapping("/document-previews/{id}/confirm")
  public ApiResponse<ConfirmationReceipt> confirm(
      @PathVariable String id, @RequestBody ConfirmationRequest request) {
    String ownerId = actor.requireUserId();
    if (request == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    ConfirmationReceipt receipt = workflows.confirm(ownerId, id, request.digest());
    return ApiResponse.success(receipt);
  }

  @PostMapping("/batch")
  public ApiResponse<BatchReceipt> batch(@RequestBody BatchRequest request) {
    String ownerId = actor.requireUserId();
    if (request == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    CaptureBatchAction action = CaptureBatchAction.fromCode(request.getAction());
    if (action != CaptureBatchAction.LINK && request.documentIdsProvided()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    BatchInput input =
        new BatchInput(
            request.getClientOperationId(),
            selections(request.getItems()),
            action,
            request.getDocumentIds());
    BatchReceipt receipt = workflows.batch(ownerId, input);
    return ApiResponse.success(receipt);
  }

  private List<CaptureSelection> selections(List<SelectionRequest> requests) {
    if (requests == null
        || requests.isEmpty()
        || requests.size() > 50
        || requests.stream().anyMatch(Objects::isNull)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return requests.stream()
        .map(item -> new CaptureSelection(item.id(), item.baseRevision()))
        .toList();
  }
}
