package com.donts.backend.agent.application.task.dto;

import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.agent.domain.task.model.ExecutionLimits;
import java.util.List;
import lombok.Builder;

/**
 * 一次显式预算轮次的不可变策略。
 * @param budgetEpoch budgetEpoch 的值
 * @param initialOptions initialOptions 的值
 * @param limitedFields limitedFields 的值
 * @param limits limits 的值
 * @param modelId modelId 的值
 * @param modelVersion modelVersion 的值
 * @param ownerId ownerId 的值
 * @param taskId taskId 的值
 */
@Builder
public record ExecutionPolicySnapshot(
    String ownerId,
    String taskId,
    int budgetEpoch,
    ExecutionLimits limits,
    String modelId,
    String modelVersion,
    ModelExecutionOptions initialOptions,
    List<String> limitedFields) {
  public ExecutionPolicySnapshot {
    limitedFields = limitedFields == null ? List.of() : List.copyOf(limitedFields);
  }
}
