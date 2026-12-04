package com.donts.backend.agent.domain.task.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 派生子任务结构化失败或取消原因编码，与公开 OpenAPI 枚举保持一致。
 */
@Getter
@RequiredArgsConstructor
public enum DelegatedErrorCode {
  /**
   * 子任务执行超过动态时间预算上限。
   */
  TIMEOUT("timeout", "执行超时"),
  /**
   * 子任务达到最大迭代轮次仍未产出最终结论。
   */
  MAX_ITERATIONS("max_iterations", "达到最大迭代轮次"),
  /**
   * 父任务当前预算周期的模型或工具额度已耗尽。
   */
  BUDGET_EXHAUSTED("budget_exhausted", "任务预算耗尽"),
  /**
   * 等待进程内模型并发准入许可超时或队列已满。
   */
  MODEL_GATE_TIMEOUT("model_gate_timeout", "模型并发等待超时"),
  /**
   * 模型请求失败、返回异常状态或超出上下文窗口。
   */
  MODEL_ERROR("model_error", "模型请求异常"),
  /**
   * 子任务正常结束但未产出有效正文。
   */
  EMPTY_RESULT("empty_result", "未产出有效结果"),
  /**
   * 用户在界面主动停止了该子任务。
   */
  CANCELLED_BY_USER("cancelled_by_user", "已手动停止"),
  /**
   * 父任务被停止、重置或租约失效导致子任务同步取消。
   */
  PARENT_CANCELLED("parent_cancelled", "父任务已停止"),
  /**
   * 子任务执行遇到未预期的内部异常。
   */
  INTERNAL_ERROR("internal_error", "内部执行异常");

  /**
   * 稳定的协议与持久化错误码，不得随意变更。
   */
  private final String code;

  /**
   * 错误码的中文短标题，用于步骤标题与阅读展示。
   */
  private final String desc;

  /**
   * 按稳定协议编码解析错误码枚举，未知编码时按非法输入拒绝。
   *
   * @param code 协议错误码
   * @return 对应枚举值
   */
  public static DelegatedErrorCode fromCode(String code) {
    for (DelegatedErrorCode value : values()) {
      if (value.code.equals(code)) {
        return value;
      }
    }
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }
}
