package com.donts.backend.capture.domain.workflow.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 收集整理确认回执的持久化类别，不依赖枚举名称或顺序号。
 */
@Getter
@RequiredArgsConstructor
public enum WorkflowReceiptKind {
  /**
   * 将收集材料新建或追加到知识页面的确认回执。
   */
  DOCUMENT("document", "文档整理回执"),
  /**
   * 对收集卡片执行批量状态或关联变更的回执。
   */
  BATCH("batch", "批量整理回执");

  /**
   * 持久化区分回执类型使用的稳定小写编码。
   */
  private final String code;

  /**
   * 回执类型的中文含义。
   */
  private final String desc;

  /**
   * 解析存储中的回执类别编码。
   *
   * @param code 回执类别编码
   * @return 对应的回执类别枚举
   */
  public static WorkflowReceiptKind fromCode(String code) {
    for (WorkflowReceiptKind value : values()) {
      if (value.code.equals(code)) {
        return value;
      }
    }
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }
}
