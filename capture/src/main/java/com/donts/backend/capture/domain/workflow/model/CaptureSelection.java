package com.donts.backend.capture.domain.workflow.model;

import com.donts.backend.capture.domain.model.CaptureInput;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * 用户按材料顺序选择的一张卡片及其已读修订。
 *
 * @param id           卡片完整 UUID
 * @param baseRevision 必须匹配的当前修订
 */
public record CaptureSelection(String id, long baseRevision) {
  public CaptureSelection {
    id = CaptureInput.id(id);
    if (baseRevision < 1) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  public static List<CaptureSelection> validated(List<CaptureSelection> items) {
    if (items == null || items.isEmpty() || items.size() > 50) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    Set<String> ids = new HashSet<>();
    for (CaptureSelection item : items) {
      if (item == null || !ids.add(item.id())) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
    }
    return List.copyOf(items);
  }
}
