package com.donts.backend.agent.application.capability;

import com.donts.backend.agent.application.capability.dto.FrozenMcpScope;
import com.donts.backend.agent.application.capability.port.CapabilityStore;
import com.donts.backend.agent.application.capability.port.TaskCapabilityAdmission;
import com.donts.backend.agent.application.content.artifact.dto.ArtifactKind;
import com.donts.backend.agent.application.mcp.dto.McpGrantScope;
import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.sandbox.port.SandboxAvailability;
import com.donts.backend.agent.application.serviceconfig.dto.ToolServiceProvider;
import com.donts.backend.agent.application.serviceconfig.port.ToolServiceConnection;
import com.donts.backend.agent.application.serviceconfig.port.ToolServiceConnections;
import com.donts.backend.agent.application.skill.AgentSkills;
import com.donts.backend.agent.application.skill.dto.FrozenSkill;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.application.tavily.dto.TavilyOperation;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.domain.task.model.TaskKind;
import com.donts.backend.asset.api.AssetUploadApi;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import java.util.HashSet;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Component;

/** 在任务准入事务中冻结实际可用范围，后续目标修订继续使用同一快照。 */
@Component
@RequiredArgsConstructor
public class CapabilityAdmission implements TaskCapabilityAdmission {
  /** 仅 HTML 结构预览可用的作品类型编码。 */
  private static final String ARTIFACT_HTML = "html";

  /** 不可变快照与准入连接查询存储。 */
  private final CapabilityStore store;

  /** 沙箱配置。 */
  private final SandboxAvailability sandbox;

  /** 标准 Agent Skills 服务。 */
  private final AgentSkills skills;

  /** 图形渲染环境。 */
  private final ToolServiceConnections connections;

  /** 作品准备需要私有附件上传。 */
  private final ObjectProvider<AssetUploadApi> uploads;

  @Override
  public void freeze(
      SessionReference session,
      String taskId,
      TaskKind kind,
      ExecutionInputs inputs,
      String template,
      List<String> requestedSkillIds) {
    if (kind != TaskKind.AGENT) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    List<FrozenMcpScope> scopes = store.frozenScopes(session.ownerId(), taskId, session.digest());
    Optional<ToolServiceConnection> e2b =
        connections.freeze(session.ownerId(), taskId, ToolServiceProvider.E2B);
    Optional<ToolServiceConnection> search =
        connections.freeze(session.ownerId(), taskId, ToolServiceProvider.TAVILY);
    boolean sandboxEnabled = e2b.isPresent() && sandbox.available(session.ownerId());
    Set<String> artifactKinds = artifactKinds(e2b.isPresent());
    List<FrozenSkill> frozenSkills = skills.freezeForTask(session.ownerId(), requestedSkillIds);
    Set<String> names =
        admittedTools(scopes, search.isPresent(), sandboxEnabled, artifactKinds, frozenSkills);
    Set<String> asks = new HashSet<>(AgentToolNames.WRITES);
    asks.retainAll(names);
    CapabilitySnapshot snapshot =
        CapabilitySnapshot.builder()
            .schemaVersion(1)
            .toolContractVersion(2)
            .taskId(taskId)
            .admissionGoalRevision(1)
            .kind(kind)
            .toolNames(names)
            .askToolNames(asks)
            .artifactKinds(artifactKinds)
            .mcpScopes(scopes.stream().map(FrozenMcpScope::scope).toList())
            .skills(frozenSkills)
            .sandboxEnabled(sandboxEnabled)
            .executionInputs(inputs)
            .build();
    store.insert(session.ownerId(), snapshot);
  }

  @Override
  public List<String> pinnedSkillIds(String ownerId, String taskId) {
    return store
        .find(ownerId, taskId)
        .map(
            snapshot ->
                snapshot.skills().stream()
                    .filter(FrozenSkill::pinned)
                    .map(FrozenSkill::id)
                    .sorted()
                    .toList())
        .orElse(List.of());
  }

  private Set<String> artifactKinds(boolean e2bAvailable) {
    if (uploads.getIfAvailable() == null) {
      return Set.of();
    }
    return e2bAvailable ? Set.copyOf(ArtifactKind.CODES) : Set.of(ARTIFACT_HTML);
  }

  private Set<String> admittedTools(
      List<FrozenMcpScope> scopes,
      boolean searchEnabled,
      boolean sandboxEnabled,
      Set<String> artifactKinds,
      List<FrozenSkill> frozenSkills) {
    boolean read =
        scopes.stream().anyMatch(s -> McpGrantScope.READ_ONLY.getCode().equals(s.resourceScope()));
    boolean action =
        scopes.stream()
            .anyMatch(s -> McpGrantScope.PROPOSAL_ONLY.getCode().equals(s.resourceScope()));
    Set<String> names = new HashSet<>(AgentToolNames.CORE_NAMES);
    if (!read) {
      names.removeAll(AgentToolNames.MCP_READ_NAMES);
    }
    if (!action) {
      names.removeAll(AgentToolNames.MCP_ACTION_NAMES);
    }
    if (!searchEnabled) {
      names.removeAll(TavilyOperation.NAMES);
    } else {
      names.addAll(TavilyOperation.NAMES);
    }
    if (sandboxEnabled) {
      names.addAll(AgentToolNames.SANDBOX_NAMES);
    }
    if (!frozenSkills.isEmpty()) {
      names.add(AgentToolNames.LOAD_SKILL_THROUGH_PATH);
    }
    if (artifactKinds.isEmpty()) {
      names.removeAll(AgentToolNames.DOCUMENT_ARTIFACT_BASE_NAMES);
    } else {
      names.add(AgentToolNames.REVISE_DOCUMENT_ARTIFACT);
      names.add(AgentToolNames.DISCARD_DOCUMENT_ARTIFACT);
    }
    names.add(AgentToolNames.REVISE_DOCUMENT_CANDIDATE);
    names.add(AgentToolNames.DISCARD_DOCUMENT_CANDIDATE);
    names.add(AgentToolNames.READ_EXECUTION_RESULT);
    names.add(AgentToolNames.ASK_USER);
    return names;
  }
}
