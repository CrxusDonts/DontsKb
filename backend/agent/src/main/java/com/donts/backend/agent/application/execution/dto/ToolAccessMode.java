package com.donts.backend.agent.application.execution.dto;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 工具调用的副作用与权限边界类别，用于指导调度器重试、审批、预算与恢复策略。
 */
@Getter
@RequiredArgsConstructor
public enum ToolAccessMode {
  /**
   * 幂等只读查询，可在受控限额内重试或改用其他读取方式。
   */
  READ_ONLY("read_only", "只读查询"),

  /**
   * 仅作用于受控沙箱工作区的变更，受租约与检查点保护。
   */
  SANDBOX_MUTATION("sandbox_mutation", "工作区写入"),

  /** 准备、修订或放弃本任务的草稿。 */
  DRAFT_MUTATION("draft_mutation", "候选写入"),

  /** 在原会话中保存、改期或停止用户指定的计划。 */
  SCHEDULE_MUTATION("schedule_mutation", "定时任务变更"),

  /** 仅记录或更改经本轮用户原话验证的个人偏好。 */
  MEMORY_MUTATION("memory_mutation", "个人偏好写入"),

  /**
   * 作用于知识库、收集箱或外部连接的正式写入，须命中授权或生成审批提案。
   */
  APPROVAL_REQUIRED("approval_required", "需审批写入"),

  /**
   * 面向用户的结构化澄清或确认交互。
   */
  USER_INTERACTION("user_interaction", "用户交互");

  /**
   * 稳定小写编码。
   */
  private final String code;

  /**
   * 中文说明。
   */
  private final String desc;

  /**
   * 按稳定编码解析工具访问模式；未知编码按非法输入拒绝。
   *
   * @param code 模式编码
   * @return 对应的工具访问模式枚举
   */
  public static ToolAccessMode fromCode(String code) {
    for (ToolAccessMode mode : values()) {
      if (mode.code.equals(code)) {
        return mode;
      }
    }
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }
}
