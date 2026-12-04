package com.donts.backend.agent.domain.task.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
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

  /** 候选答复包含当前目标修订没有阅读证据的材料引用。 */
  ANSWER_CITATIONS_UNVERIFIED("answer_citations_unverified", "回答引用缺少阅读证据"),

  /**
   * 生成了待用户确认或转正的文档候选。
   */
  DOCUMENT_CANDIDATE_PENDING("document_candidate_pending", "文档候选待处理"),

  /**
   * 模型返回了不完整或被截断的结果。
   */
  MODEL_OUTPUT_INCOMPLETE("model_output_incomplete", "模型输出不完整"),

  /** 提供方明确报告达到了单次模型请求的输出上限。 */
  MODEL_OUTPUT_LIMIT("model_output_limit", "模型已达到单次输出上限"),

  /** 本次模型请求超时，可在当前任务继续。 */
  MODEL_REQUEST_TIMEOUT("model_request_timeout", "模型请求超时"),

  /** 流在提供方确认完成前结束，或模型传输被中断。 */
  MODEL_STREAM_INTERRUPTED("model_stream_interrupted", "模型连接已中断"),

  /**
   * 模型调用过程中发生未恢复的执行异常。
   */
  MODEL_EXECUTION_FAILED("model_execution_failed", "模型执行失败"),

  /**
   * 任务未通过完成度检查，也无法自动完成。
   */
  COMPLETION_CHECK_FAILED("completion_check_failed", "完成度检查未通过"),

  /**
   * 同原因重复尝试且无新增证据，被防空转守卫主动停止。
   */
  NO_PROGRESS_STOPPED("no_progress_stopped", "无进展循环已停止"),

  /**
   * 审批提案在用户决定前已超过有效期。
   */
  PROPOSAL_EXPIRED("proposal_expired", "审批提案已过期"),

  /**
   * 外部写入已派发但远端结果尚未核实，禁止自动重放。
   */
  EXTERNAL_OUTCOME_UNKNOWN("external_outcome_unknown", "外部操作结果待核实"),

  /**
   * 任务已产出部分正式交付成果，但其余必选项未能完成。
   */
  PARTIAL_DELIVERY("partial_delivery", "部分交付完成");

  /**
   * 任务阻塞字段与事件载荷沿用的稳定小写编码。
   */
  private final String code;

  /**
   * 阻断原因的中文说明。
   */
  private final String desc;

  /** 返回该阻断是否由模型响应或传输失败触发。 */
  public static boolean isModelFailure(String code) {
    return MODEL_OUTPUT_INCOMPLETE.code.equals(code)
        || MODEL_OUTPUT_LIMIT.code.equals(code)
        || MODEL_REQUEST_TIMEOUT.code.equals(code)
        || MODEL_STREAM_INTERRUPTED.code.equals(code)
        || MODEL_EXECUTION_FAILED.code.equals(code);
  }

  /**
   * 按稳定编码解析阻断原因枚举；未知编码按非法输入拒绝。
   *
   * @param code 阻断原因编码
   * @return 对应的阻断原因枚举
   */
  public static TaskBlockerCode fromCode(String code) {
    return findByCode(code).orElseThrow(() -> new BusinessException(ErrorCode.INVALID_INPUT));
  }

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
