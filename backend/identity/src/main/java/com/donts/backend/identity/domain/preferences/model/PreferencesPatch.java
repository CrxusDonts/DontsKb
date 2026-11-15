package com.donts.backend.identity.domain.preferences.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;

/**
 * 仅表示实际提供的偏好字段；null 在领域中表示本次不修改，HTTP 显式 null 被拒绝。
 *
 * @param theme         新主题，null 表示保留现值
 * @param documentFont  新字体，null 表示保留现值
 * @param documentWidth 新宽度，null 表示保留现值
 */
public record PreferencesPatch(
    Theme theme, DocumentFont documentFont, DocumentWidth documentWidth) {
  public PreferencesPatch {
    if (theme == null && documentFont == null && documentWidth == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }
}
