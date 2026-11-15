package com.donts.backend.agent.application.task.dto;

import com.donts.backend.agent.application.content.dto.CandidateSettlement;
import com.donts.backend.agent.domain.task.model.TaskBlockerCode;

/**
 * 一次执行的解释和目标达成情况；未达成的解释不作为成功回执。
 * @param answer 模型最终解释，可为空
 * @param goalSatisfied 是否已通过当前已知收口条件
 * @param blocker 未达成原因，可为空
 */
public record AgentExecutionOutcome(String answer, boolean goalSatisfied, String blocker) {
  public static AgentExecutionOutcome fromSettlement(
      String answer, CandidateSettlement settlement) {
    if ("clear".equals(settlement.status())) {
      return answer == null || answer.isBlank()
          ? new AgentExecutionOutcome(
              answer, false, TaskBlockerCode.MODEL_OUTPUT_INCOMPLETE.getCode())
          : new AgentExecutionOutcome(answer, true, null);
    }
    String explanation = answer == null || answer.isBlank() ? settlement.reason() : answer;
    return new AgentExecutionOutcome(
        explanation, false, TaskBlockerCode.DOCUMENT_CANDIDATE_PENDING.getCode());
  }
}
