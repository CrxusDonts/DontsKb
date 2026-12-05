package com.donts.backend.agent.application.capability;

import com.donts.backend.agent.application.capability.dto.FrozenMcpScope;
import com.donts.backend.agent.application.capability.port.CapabilityStore;
import com.donts.backend.agent.application.capability.port.TaskCapabilityAdmission;
import com.donts.backend.agent.application.content.artifact.dto.ArtifactKind;
import com.donts.backend.agent.application.conversation.dto.DocumentDraftRequest;
import com.donts.backend.agent.application.mcp.port.McpConnectionStore;
import com.donts.backend.agent.application.memory.dto.MemorySettings;
import com.donts.backend.agent.application.memory.port.PersonalMemoryStore;
import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.sandbox.port.SandboxAvailability;
import com.donts.backend.agent.application.serviceconfig.dto.ToolServiceProvider;
import com.donts.backend.agent.application.serviceconfig.port.ToolServiceConnection;
import com.donts.backend.agent.application.serviceconfig.port.ToolServiceConnections;
import com.donts.backend.agent.application.skill.AgentSkills;
import com.donts.backend.agent.application.skill.dto.FrozenSkill;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.domain.task.model.ApprovalMode;
import com.donts.backend.agent.domain.task.model.OutputRef;
import com.donts.backend.asset.api.AssetUploadApi;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import java.util.HashSet;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Component;

/** 在任务准入事务中按 21 原语工具契约条件挂载并冻结实际可用范围，后续目标修订与恢复继续遵守同一快照。 */
@Component
@RequiredArgsConstructor
public class CapabilityAdmission implements TaskCapabilityAdmission {
  /** 不可变快照与准入连接查询存储。 */
  private final CapabilityStore store;

  /** 沙箱配置可用性查询端口。 */
  private final SandboxAvailability sandbox;

  /** 标准 Agent Skills 服务。 */
  private final AgentSkills skills;

  /** 第三方服务连接冻结端口（E2B、Tavily）。 */
  private final ToolServiceConnections connections;

  /** 永久图表/HTML 资产上传入口。 */
  private final ObjectProvider<AssetUploadApi> uploads;

  /** 个人长期记忆开关查询端口。 */
  private final ObjectProvider<PersonalMemoryStore> personalMemory;

  /** 账号已配置 MCP 连接查询端口。 */
  private final ObjectProvider<McpConnectionStore> mcpConnections;

  @Override
  public void freeze(
      SessionReference session,
      String taskId,
      ExecutionInputs inputs,
      String template,
      List<String> requestedSkillIds,
      List<OutputRef> inputOutputs,
      DocumentDraftRequest documentDraft,
      boolean scheduled,
      ApprovalMode approvalMode) {
    // 1. 冻结当前会话已授权的 MCP 范围、E2B/Tavily 连接与可用技能版本，不包含任何凭据。
    String ownerId = session.ownerId();
    List<FrozenMcpScope> scopes = store.frozenScopes(ownerId, taskId, session.digest());
    Optional<ToolServiceConnection> e2b =
        connections.freeze(ownerId, taskId, ToolServiceProvider.E2B);
    Optional<ToolServiceConnection> search =
        connections.freeze(ownerId, taskId, ToolServiceProvider.TAVILY);
    boolean sandboxEnabled = e2b.isPresent() && sandbox.available(ownerId);
    Set<String> artifactKinds = artifactKinds(e2b.isPresent());
    List<FrozenSkill> frozenSkills = skills.freezeForTask(ownerId, requestedSkillIds);
    boolean memoryEnabled = isMemoryEnabled(ownerId);
    boolean mcpEnabled = !scopes.isEmpty() || hasActiveMcpConnections(ownerId);

    // 2. 基于 21 原语工具目录按真实配置与账号开关裁剪本次允许的工具集合。
    Set<String> names =
        admittedTools(
            search.isPresent(),
            sandboxEnabled,
            !artifactKinds.isEmpty(),
            !frozenSkills.isEmpty(),
            memoryEnabled,
            mcpEnabled,
            scheduled);
    Set<String> asks = AgentToolNames.approvalsFor(names);

    // 3. 写入不可变能力快照，确保恢复与引导期间不隐式扩权。
    CapabilitySnapshot snapshot =
        CapabilitySnapshot.builder()
            .schemaVersion(CapabilitySnapshot.CURRENT_SCHEMA_VERSION)
            .taskId(taskId)
            .admissionGoalRevision(1)
            .toolNames(names)
            .askToolNames(asks)
            .artifactKinds(artifactKinds)
            .mcpScopes(scopes.stream().map(FrozenMcpScope::scope).toList())
            .skills(frozenSkills)
            .sandboxEnabled(sandboxEnabled)
            .executionInputs(inputs)
            .inputOutputs(inputOutputs)
            .documentDraft(documentDraft)
            .approvalMode(approvalMode == null ? ApprovalMode.DEFAULT : approvalMode)
            .build();
    store.insert(ownerId, snapshot);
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
    if (!e2bAvailable || uploads == null || uploads.getIfAvailable() == null) {
      return Set.of();
    }
    return Set.copyOf(ArtifactKind.CODES);
  }

  private boolean isMemoryEnabled(String ownerId) {
    PersonalMemoryStore memoryStore =
        personalMemory == null ? null : personalMemory.getIfAvailable();
    if (memoryStore == null) {
      return false;
    }
    MemorySettings settings = memoryStore.settings(ownerId);
    return settings != null && settings.enabled();
  }

  private boolean hasActiveMcpConnections(String ownerId) {
    McpConnectionStore mcpStore = mcpConnections == null ? null : mcpConnections.getIfAvailable();
    if (mcpStore == null) {
      return false;
    }
    return mcpStore.list(ownerId).stream().anyMatch(conn -> conn.revokedAt() == null);
  }

  private static Set<String> admittedTools(
      boolean searchEnabled,
      boolean sandboxEnabled,
      boolean diagramRenderEnabled,
      boolean skillsEnabled,
      boolean memoryEnabled,
      boolean mcpEnabled,
      boolean scheduled) {
    Set<String> names = new HashSet<>(AgentToolNames.CORE_NAMES);
    if (scheduled) {
      names.remove(AgentToolNames.MANAGE_SCHEDULE);
    }
    if (diagramRenderEnabled) {
      names.addAll(AgentToolNames.DIAGRAM_RENDER_NAMES);
    }
    if (sandboxEnabled) {
      names.addAll(AgentToolNames.SANDBOX_NAMES);
    }
    if (searchEnabled) {
      names.addAll(AgentToolNames.WEB_NAMES);
    }
    if (skillsEnabled) {
      names.add(AgentToolNames.LOAD_SKILL);
    }
    if (memoryEnabled) {
      names.add(AgentToolNames.MEMORY);
    }
    if (mcpEnabled) {
      names.addAll(AgentToolNames.MCP_NAMES);
    }
    return names;
  }
}
