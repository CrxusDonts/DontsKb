package com.donts.backend.agent.application.execution.dto;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.Optional;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 执行时间线条目的运行状态枚举。
 */
@Getter
@RequiredArgsConstructor
public enum ExecutionItemStatus {
  /**
   * 工具已派发且仍在运行。
   */
  RUNNING("running", "执行中"),

  /** 产品提案等待用户确认；不是未知外部写入。 */
  WAITING_CONFIRMATION("waiting_confirmation", "待确认"),

  /**
   * 执行完成并已产生常规结果。
   */
  COMPLETED("completed", "已完成"),

  /**
   * 工具返回参数或格式问题提示，等待模型修正重试。
   */
  NEEDS_CORRECTION("needs_correction", "需修正参数"),

  /**
   * 工具调用或执行过程返回明确错误。
   */
  FAILED("failed", "执行失败"),

  /**
   * 工具调用被拦截或拒绝执行。
   */
  REJECTED("rejected", "已拒绝"),

  /**
   * 执行过程中被主动停止或中断。
   */
  INTERRUPTED("interrupted", "已中断"),

  /**
   * 租约失效或异常终止导致最终结果未知。
   */
  UNKNOWN("unknown", "结果未知"),

  /**
   * 未触发继续工具调用的模型回答候选。
   */
  FINAL_CANDIDATE("final_candidate", "最终回答候选");

  /**
   * 持久化与公开时间线沿用的稳定小写状态码。
   */
  private final String code;

  /**
   * 状态的中文说明。
   */
  private final String desc;

  /**
   * 按稳定编码解析执行条目状态，未匹配时抛出业务异常。
   *
   * @param code 条目状态编码
   * @return 解析后的条目状态枚举
   */
  public static ExecutionItemStatus fromCode(String code) {
    return findByCode(code).orElseThrow(() -> new BusinessException(ErrorCode.INVALID_INPUT));
  }

  /**
   * 按稳定编码查找匹配的执行条目状态枚举。
   *
   * @param code 条目状态编码
   * @return 匹配的状态枚举，未匹配时返回空
   */
  public static Optional<ExecutionItemStatus> findByCode(String code) {
    for (ExecutionItemStatus value : values()) {
      if (value.code.equals(code)) {
        return Optional.of(value);
      }
    }
    return Optional.empty();
  }
}
