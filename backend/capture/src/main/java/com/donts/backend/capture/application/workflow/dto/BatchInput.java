package com.donts.backend.capture.application.workflow.dto;

import com.donts.backend.capture.domain.model.CaptureInput;
import com.donts.backend.capture.domain.workflow.model.CaptureBatchAction;
import com.donts.backend.capture.domain.workflow.model.CaptureSelection;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.HashSet;
import java.util.List;

/**
 * 一次全成或全败的卡片操作。
 *
 * @param clientOperationId 本次批处理的幂等标识
 * @param items             保留用户顺序的卡片与修订
 * @param action            生命周期动作或添加页面关联
 * @param documentIds       仅 link 必填，1..50 个唯一活动目标
 */
public record BatchInput(
    String clientOperationId,
    List<CaptureSelection> items,
    CaptureBatchAction action,
    List<String> documentIds) {
  public BatchInput {
    clientOperationId = CaptureInput.id(clientOperationId);
    items = CaptureSelection.validated(items);
    if (action == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (action == CaptureBatchAction.LINK) {
      if (documentIds == null || documentIds.isEmpty() || documentIds.size() > 50) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
      documentIds = documentIds.stream().map(CaptureInput::id).sorted().toList();
      if (new HashSet<>(documentIds).size() != documentIds.size()) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
    } else if (documentIds != null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }
}
