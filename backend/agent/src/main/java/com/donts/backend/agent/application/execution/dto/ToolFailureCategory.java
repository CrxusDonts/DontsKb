package com.donts.backend.agent.application.execution.dto;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 工具失败的结构化分类，驱动防空转守卫、模型纠错提示与时间线投影，无需消费方猜测错误文本。
 */
@Getter
@RequiredArgsConstructor
public enum ToolFailureCategory {
  /**
   * 入参缺失、越界或模式解码失败。
   */
  INVALID_ARGUMENTS("invalid_arguments", "参数无效"),

  /**
   * 目标引用、文档、材料或文件不存在。
   */
  NOT_FOUND("not_found", "对象不存在"),

  /**
   * 账号归属、会话范围或冻结能力快照不允许本次访问。
   */
  PERMISSION_DENIED("permission_denied", "权限不足"),

  /**
   * 目标文档、产物或提案版本已变更，需重读最新版本后再继续。
   */
  STALE_VERSION("stale_version", "版本已过期"),

  /**
   * 外部服务或内部保护触发限流。
   */
  RATE_LIMITED("rate_limited", "触发限流"),

  /**
   * 任务工具调用次数或活跃时间预算耗尽。
   */
  BUDGET_EXHAUSTED("budget_exhausted", "预算已用尽"),

  /**
   * 网络、对象存储或外部依赖发生可重试的临时故障。
   */
  TRANSIENT_IO("transient_io", "临时网络或存储故障"),

  /**
   * 远端沙箱启动、命令执行或文件系统返回非零或异常。
   */
  SANDBOX_ERROR("sandbox_error", "沙箱运行错误"),

  /**
   * 相同原因重复失败且无新增证据，已由防空转守卫中止。
   */
  NO_PROGRESS("no_progress", "无进展循环停止"),

  /**
   * 其他未分类内部执行失败。
   */
  INTERNAL_ERROR("internal_error", "内部执行失败");

  /**
   * 稳定小写错误分类编码。
   */
  private final String code;

  /**
   * 中文说明。
   */
  private final String desc;

  /**
   * 按稳定编码解析工具失败分类；未知编码按非法输入拒绝。
   *
   * @param code 失败分类编码
   * @return 对应的工具失败分类枚举
   */
  public static ToolFailureCategory fromCode(String code) {
    for (ToolFailureCategory category : values()) {
      if (category.code.equals(code)) {
        return category;
      }
    }
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }
}
