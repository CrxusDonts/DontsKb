package com.donts.backend.agent.application.task.dto;

import com.donts.backend.agent.application.conversation.dto.DocumentDraftRequest;
import com.donts.backend.agent.application.mcp.dto.McpScope;
import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.skill.dto.FrozenSkill;
import com.donts.backend.agent.domain.task.model.ApprovalMode;
import com.donts.backend.agent.domain.task.model.OutputRef;
import com.donts.backend.agent.domain.task.model.ReadOnlyPolicy;
import java.util.List;
import java.util.Set;
import lombok.Builder;

/**
 * 准入时冻结的任务能力快照，不包含凭据；统一采用 V2 单一工具契约，移除历史 TaskKind 与工具版本分支。
 *
 * @param schemaVersion 快照协议版本（当前固定为 2）
 * @param taskId 任务标识
 * @param admissionGoalRevision 准入目标修订，仅用于审计
 * @param toolNames 精确允许的工具名集合
 * @param askToolNames 须请求用户批准或回复的工具名集合
 * @param artifactKinds 可用的受控作品类型集合
 * @param mcpScopes 冻结的外部连接授权范围
 * @param skills 冻结的可用 Agent Skills 清单
 * @param sandboxEnabled 是否具备沙箱执行能力
 * @param executionInputs 冻结的执行输入与附件清单
 * @param inputOutputs 用户选中的产物版本，供模型在任务开始时读取
 * @param documentDraft 用户明确选定的文章草稿交付，可为空
 * @param approvalMode 准入时冻结的任务审批模式（缺失时默认归并为默认审批）
 */
@Builder(toBuilder = true)
public record CapabilitySnapshot(
    int schemaVersion,
    String taskId,
    long admissionGoalRevision,
    Set<String> toolNames,
    Set<String> askToolNames,
    Set<String> artifactKinds,
    List<McpScope> mcpScopes,
    List<FrozenSkill> skills,
    boolean sandboxEnabled,
    ExecutionInputs executionInputs,
    List<OutputRef> inputOutputs,
    DocumentDraftRequest documentDraft,
    ApprovalMode approvalMode) {
  /**
   * 当前唯一受支持的能力快照协议版本。
   */
  public static final int CURRENT_SCHEMA_VERSION = 2;

  public boolean readOnly() {
    return executionInputs.readOnly();
  }

  public CapabilitySnapshot restrictToReadOnly() {
    return toBuilder()
        .executionInputs(
            new ExecutionInputs(
                executionInputs.inputAssetIds(), executionInputs.timeZone(), true, List.of()))
        .documentDraft(null)
        .build();
  }

  public CapabilitySnapshot {
    if (executionInputs != null && executionInputs.readOnly()) {
      toolNames = ReadOnlyPolicy.restrict(toolNames);
      askToolNames = Set.of();
      sandboxEnabled = false;
      artifactKinds = Set.of();
      mcpScopes = List.of();
      approvalMode = ApprovalMode.DEFAULT;
      if (documentDraft != null) {
        throw new IllegalArgumentException("Read-only task cannot create a document draft");
      }
    }
    toolNames = Set.copyOf(toolNames);
    askToolNames = Set.copyOf(askToolNames);
    artifactKinds = Set.copyOf(artifactKinds);
    mcpScopes = List.copyOf(mcpScopes);
    skills = skills == null ? List.of() : List.copyOf(skills);
    inputOutputs = inputOutputs == null ? List.of() : List.copyOf(inputOutputs);
    approvalMode = approvalMode == null ? ApprovalMode.DEFAULT : approvalMode;
    if (schemaVersion != CURRENT_SCHEMA_VERSION
        || taskId == null
        || taskId.isBlank()
        || admissionGoalRevision < 1
        || executionInputs == null
        || !toolNames.containsAll(askToolNames)) {
      throw new IllegalArgumentException("Invalid capability snapshot");
    }
  }
}
