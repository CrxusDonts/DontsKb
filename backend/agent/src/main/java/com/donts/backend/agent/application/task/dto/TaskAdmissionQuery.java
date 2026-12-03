package com.donts.backend.agent.application.task.dto;

import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import java.util.List;
import lombok.Builder;

/**
 * 任务准入幂等重放查询对象，替换旧版五层重载的 admitted 签名。
 *
 * @param ownerId 可信账号标识
 * @param conversationId 所属会话标识
 * @param operationId 幂等操作标识
 * @param goal 规范化后的原始目标正文
 * @param contextIds 排序去重后的来源标识列表
 * @param executionInputs 执行输入选项
 * @param expectedSelectionRevision 调用方预期的会话模型选择修订，可为空
 * @param expectedApprovalMode 调用方预期的会话审批模式，可为空
 * @param workflowDigest 显式文档工作流摘要，可为空
 * @param skillIds 显式指定的技能标识列表
 * @param parentTaskId 关联的父任务标识，可为空
 * @param reworkOfTaskId 关联的返工原任务标识，可为空
 */
@Builder(toBuilder = true)
public record TaskAdmissionQuery(
    String ownerId,
    String conversationId,
    String operationId,
    String goal,
    List<String> contextIds,
    ExecutionInputs executionInputs,
    Long expectedSelectionRevision,
    String expectedApprovalMode,
    String workflowDigest,
    List<String> skillIds,
    String parentTaskId,
    String reworkOfTaskId) {
  public TaskAdmissionQuery {
    contextIds = contextIds == null ? List.of() : List.copyOf(contextIds);
    executionInputs = executionInputs == null ? ExecutionInputs.empty() : executionInputs;
    skillIds = skillIds == null ? List.of() : List.copyOf(skillIds);
  }
}
