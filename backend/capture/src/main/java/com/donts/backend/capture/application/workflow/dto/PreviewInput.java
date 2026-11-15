package com.donts.backend.capture.application.workflow.dto;

import com.donts.backend.capture.domain.model.CaptureInput;
import com.donts.backend.capture.domain.workflow.model.CapturePreviewMode;
import com.donts.backend.capture.domain.workflow.model.CaptureSelection;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.List;
import lombok.Builder;

/**
 * 已校验的整理意图；确认只能引用其服务器冻结结果。
 *
 * @param clientOperationId  本次预览与确认共用的幂等标识
 * @param mode               新建或追加
 * @param items              保留用户排序的材料及修订
 * @param title              新建标题，追加时必须为空
 * @param parentId           新建父页面，追加时必须为空
 * @param position           新建同级位置，null 表示追加；追加模式必须为空
 * @param targetDocumentId   追加目标，新建时必须为空
 * @param targetBaseRevision 追加目标已读修订，新建时必须为空
 */
@Builder
public record PreviewInput(
    String clientOperationId,
    CapturePreviewMode mode,
    List<CaptureSelection> items,
    String title,
    String parentId,
    Integer position,
    String targetDocumentId,
    Long targetBaseRevision) {
  public PreviewInput {
    clientOperationId = CaptureInput.id(clientOperationId);
    items = CaptureSelection.validated(items);
    if (mode == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (mode == CapturePreviewMode.CREATE) {
      title = CaptureInput.optionalText(title, 200);
      if (title == null
          || targetDocumentId != null
          || targetBaseRevision != null
          || (position != null && (position < 0 || position > 10_000))) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
      parentId = parentId == null ? null : CaptureInput.id(parentId);
    } else {
      if (title != null
          || parentId != null
          || position != null
          || targetBaseRevision == null
          || targetBaseRevision < 1) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
      targetDocumentId = CaptureInput.id(targetDocumentId);
    }
  }
}
