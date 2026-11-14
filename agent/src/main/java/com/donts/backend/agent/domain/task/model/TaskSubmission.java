package com.donts.backend.agent.domain.task.model;

import com.donts.backend.agent.domain.task.service.TaskPolicy;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import lombok.AccessLevel;
import lombok.Getter;
import lombok.RequiredArgsConstructor;
import lombok.experimental.Accessors;

/**
 * 经规范化、可参与任务幂等比较的完整提交输入。
 */
@Getter
@Accessors(fluent = true)
@RequiredArgsConstructor(access = AccessLevel.PRIVATE)
public final class TaskSubmission {
  /**
   * 来自收集条目的冻结材料来源标识前缀。
   */
  public static final String CAPTURE_PREFIX = "capture:";

  /**
   * 规范化的 UUID 操作标识，用于请求幂等。
   */
  private final String operationId;

  /**
   * 已去除首尾空白并通过任务预算的目标。
   */
  private final String goal;

  /**
   * 已校验的任务类型，缺省为通用助手，对外继续使用其稳定编码。
   */
  private final TaskKind kind;

  /**
   * 不可变、去重排序的来源标识，收集条目使用 capture: 前缀，最多五个。
   */
  private final List<String> contextIds;

  public static TaskSubmission normalize(
      String operationId,
      String goal,
      String kind,
      List<String> documentIds,
      List<String> captureIds) {
    // 1. 按原有输入顺序校验目标与任务类型；未提供类型时采用通用助手。
    String normalizedGoal = TaskPolicy.goal(goal);
    TaskKind mode = kind == null ? TaskKind.AGENT : TaskKind.fromCode(kind);
    if (mode != TaskKind.AGENT) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }

    // 2. 规范化来源身份后合并、去重和排序，使幂等比较不受传入顺序影响。
    List<String> documents =
        documentIds == null
            ? List.of()
            : documentIds.stream().map(TaskSubmission::operation).distinct().sorted().toList();
    List<String> sources = new ArrayList<>(documents);
    if (captureIds != null) {
      for (String capture : captureIds) {
        sources.add(CAPTURE_PREFIX + operation(capture));
      }
    }
    List<String> contexts = sources.stream().distinct().sorted().toList();
    if (contexts.size() > 5) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return new TaskSubmission(operation(operationId), normalizedGoal, mode, contexts);
  }

  private static String operation(String id) {
    try {
      return UUID.fromString(id).toString();
    } catch (RuntimeException error) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }
}
