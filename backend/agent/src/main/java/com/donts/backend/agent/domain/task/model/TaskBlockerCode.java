package com.donts.backend.agent.domain.task.model;

import java.util.Optional;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 任务执行受阻时的稳定阻断原因编码。
 */
@Getter
@RequiredArgsConstructor
public enum TaskBlockerCode {
  /**
   * 运行租约过期或工作线程停止导致的执行中断。
   */
  EXECUTION_INTERRUPTED("execution_interrupted", "执行已中断"),

  /**
   * 发起任务绑定的认证会话已被撤销。
   */
  SESSION_REVOKED("session_revoked", "会话已撤销"),

  /**
   * 收到停止指令或租约心跳失活后的受控停止。
   */
  EXECUTION_STOPPED("execution_stopped", "执行已停止"),

  /**
   * 任务正在等待用户审批。
   */
  APPROVAL_REQUIRED("approval_required", "需要人工审批"),

  /**
   * 编辑类任务未通过阅读证据或修改回执校验。
   */
  EDIT_CHECK_FAILED("edit_check_failed", "编辑校验未通过"),

  /**
   * 调研类任务未通过引用或阅读证据校验。
   */
  RESEARCH_CHECK_FAILED("research_check_failed", "调研校验未通过"),

  /**
   * 生成了待用户确认或转正的文档候选。
   */
  DOCUMENT_CANDIDATE_PENDING("document_candidate_pending", "文档候选待处理"),

  /**
   * 模型返回了不完整或被截断的结果。
   */
  MODEL_OUTPUT_INCOMPLETE("model_output_incomplete", "模型输出不完整"),

  /**
   * 模型调用过程中发生未恢复的执行异常。
   */
  MODEL_EXECUTION_FAILED("model_execution_failed", "模型执行失败"),

  /**
   * 任务未通过完成度检查，也无法自动完成。
   */
  COMPLETION_CHECK_FAILED("completion_check_failed", "完成度检查未通过");

  /**
   * 任务阻塞字段与事件载荷沿用的稳定小写编码。
   */
  private final String code;

  /**
   * 阻断原因的中文说明。
   */
  private final String desc;

  /**
   * 按稳定编码查找匹配的阻断原因枚举。
   *
   * @param code 阻断原因编码
   * @return 匹配的阻断原因枚举，未匹配时返回空
   */
  public static Optional<TaskBlockerCode> findByCode(String code) {
    for (TaskBlockerCode value : values()) {
      if (value.code.equals(code)) {
        return Optional.of(value);
      }
    }
    return Optional.empty();
  }
}
