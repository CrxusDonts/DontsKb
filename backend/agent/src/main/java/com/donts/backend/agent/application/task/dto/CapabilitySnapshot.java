package com.donts.backend.agent.application.task.dto;

import com.donts.backend.agent.application.mcp.dto.McpScope;
import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.skill.dto.FrozenSkill;
import com.donts.backend.agent.domain.task.model.TaskKind;
import java.util.List;
import java.util.Set;
import lombok.Builder;

/**
 * 准入时冻结的任务能力，不包含凭据。
 *
 * @param schemaVersion 快照协议版本
 * @param taskId 任务标识
 * @param admissionGoalRevision 准入目标修订，仅用于审计
 * @param kind 任务类型
 * @param toolNames 精确工具名
 * @param askToolNames 须请求批准的工具名
 * @param artifactKinds 可用的作品类型
 * @param mcpScopes 冻结的连接授权范围
 * @param skills 冻结的可用 Agent Skills 清单
 * @param sandboxEnabled 是否具备沙箱能力
 * @param executionInputs 冻结的执行输入
 * @param toolContractVersion 受理时冻结的模型工具契约版本
 */
@Builder(toBuilder = true)
public record CapabilitySnapshot(
    int schemaVersion,
    String taskId,
    long admissionGoalRevision,
    TaskKind kind,
    Set<String> toolNames,
    Set<String> askToolNames,
    Set<String> artifactKinds,
    List<McpScope> mcpScopes,
    List<FrozenSkill> skills,
    boolean sandboxEnabled,
    ExecutionInputs executionInputs,
    Integer toolContractVersion) {
  public CapabilitySnapshot {
    toolNames = Set.copyOf(toolNames);
    askToolNames = Set.copyOf(askToolNames);
    artifactKinds = Set.copyOf(artifactKinds);
    mcpScopes = List.copyOf(mcpScopes);
    skills = skills == null ? List.of() : List.copyOf(skills);
    if (schemaVersion != 1
        || toolContractVersion == null
        || toolContractVersion != 2
        || taskId == null
        || taskId.isBlank()
        || admissionGoalRevision < 1
        || kind == null
        || executionInputs == null
        || !toolNames.containsAll(askToolNames)) {
      throw new IllegalArgumentException("Invalid capability snapshot");
    }
  }
}
