package com.donts.backend.agent.application.approval.dto;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.annotation.JsonInclude.Include;
import org.apache.commons.lang3.StringUtils;

/**
 * 通用系统操作提案中的单条字段级变更预览。
 *
 * @param label 面向用户展示的中文变更项名称
 * @param before 变更前取值，新建或无前置值时为空
 * @param after 变更后取值，移除或清空时为空
 */
@JsonInclude(Include.ALWAYS)
public record SystemActionChange(String label, String before, String after) {
  public SystemActionChange {
    if (StringUtils.isBlank(label)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    label = label.strip();
  }
}
