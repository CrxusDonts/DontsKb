package com.donts.backend.agent.domain.task.service;

import com.donts.backend.agent.domain.task.model.TaskBlockerCode;
import com.donts.backend.agent.domain.task.model.TaskStatus;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.nio.charset.StandardCharsets;
import java.util.Set;

/**
 * 通用任务输入、问答完成条件及增量同步游标规则。
 */
public final class TaskPolicy {
  /** 需要修正工作流前提并重新发起的阻塞编码。 */
  private static final Set<String> WORKFLOW_RESTART_REQUIRED =
      Set.of("revision_conflict", "tavily_not_configured", "proposal_rejected");

  private TaskPolicy() {}

  /** 原地恢复需要任务受阻、外部结果已核实且原工作流前提仍有效。 */
  public static boolean canResume(
      String status,
      String blocker,
      boolean workflowBacked,
      boolean hasInFlightExternalAction,
      boolean hasUnknownDelivery) {
    return TaskStatus.BLOCKED.getCode().equals(status)
        && !hasInFlightExternalAction
        && !hasUnknownDelivery
        && !TaskBlockerCode.EXTERNAL_OUTCOME_UNKNOWN.getCode().equals(blocker)
        && (!workflowBacked || blocker == null || !WORKFLOW_RESTART_REQUIRED.contains(blocker));
  }

  public static String goal(String value) {
    // 1. 限制输入规模并拒绝空目标，再逐个检查非法代理字符与空字符。
    if (value == null || value.isBlank() || value.length() > 18000) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    for (int i = 0; i < value.length(); i++) {
      char c = value.charAt(i);
      if (Character.isHighSurrogate(c)) {
        if (++i >= value.length() || !Character.isLowSurrogate(value.charAt(i))) {
          throw new BusinessException(ErrorCode.INVALID_INPUT);
        }
      } else if (Character.isLowSurrogate(c) || c == 0) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
    }
    // 2. 仅在完整输入通过校验后规范化空白，保留原有预算语义。
    return value.strip();
  }

  public static boolean answerComplete(
      long goalRevision,
      long resultRevision,
      String answer,
      boolean interrupted,
      boolean failedSteps) {
    return goalRevision == resultRevision
        && answer != null
        && !answer.isBlank()
        && answer.getBytes(StandardCharsets.UTF_8).length <= 65536
        && !interrupted
        && !failedSteps;
  }

  public static boolean needsSnapshot(long after, long firstRetained, long last) {
    if (after < 0) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return after > last || after < firstRetained - 1;
  }
}
