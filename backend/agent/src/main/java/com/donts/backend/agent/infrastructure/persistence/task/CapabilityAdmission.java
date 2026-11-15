package com.donts.backend.agent.infrastructure.persistence.task;

import com.donts.backend.agent.application.capability.port.CapabilityStore;
import com.donts.backend.agent.application.codeskill.dto.CodeSkillView;
import com.donts.backend.agent.application.codeskill.port.CodeSkillStore;
import com.donts.backend.agent.application.content.artifact.dto.ArtifactKind;
import com.donts.backend.agent.application.mcp.dto.McpGrantScope;
import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.sandbox.port.SandboxAvailability;
import com.donts.backend.agent.application.serviceconfig.dto.ToolServiceProvider;
import com.donts.backend.agent.application.serviceconfig.port.ToolServiceConnection;
import com.donts.backend.agent.application.serviceconfig.port.ToolServiceConnections;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.domain.task.model.TaskKind;
import com.donts.backend.agent.infrastructure.engine.AgentToolCatalog;
import com.donts.backend.agent.infrastructure.engine.mcp.McpActionTools;
import com.donts.backend.agent.infrastructure.engine.mcp.McpTools;
import com.donts.backend.asset.api.AssetUploadApi;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import java.util.HashSet;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Component;

/** 在任务准入事务中冻结实际可用范围，后续目标修订继续使用同一快照。 */
@Component
@RequiredArgsConstructor
public class CapabilityAdmission {
  /** 准入的已冻结连接查询。 */
  private final CapabilityMapper mapper;

  /** 不可变快照存储。 */
  private final CapabilityStore store;

  /** 沙箱配置。 */
  private final SandboxAvailability sandbox;

  /** 已发布个人技能。 */
  private final CodeSkillStore skills;

  /** 图形渲染环境。 */
  private final ToolServiceConnections connections;

  /** 作品准备需要私有附件上传。 */
  private final ObjectProvider<AssetUploadApi> uploads;

  public void freeze(
      SessionReference session,
      String taskId,
      TaskKind kind,
      ExecutionInputs inputs,
      String template) {
    if (kind != TaskKind.AGENT) {
      throw new com.donts.backend.common.error.BusinessException(
          com.donts.backend.common.error.ErrorCode.INVALID_INPUT);
    }
    List<AdmissionMcpScope> scopes =
        mapper.frozenScopes(session.ownerId(), taskId, session.digest());
    boolean read =
        scopes.stream().anyMatch(s -> McpGrantScope.READ_ONLY.getCode().equals(s.resourceScope()));
    boolean action =
        scopes.stream()
            .anyMatch(s -> McpGrantScope.PROPOSAL_ONLY.getCode().equals(s.resourceScope()));
    Optional<ToolServiceConnection> e2b =
        connections.freeze(session.ownerId(), taskId, ToolServiceProvider.E2B);
    Optional<ToolServiceConnection> search =
        connections.freeze(session.ownerId(), taskId, ToolServiceProvider.TAVILY);
    boolean sandboxEnabled =
        kind == TaskKind.AGENT && e2b.isPresent() && sandbox.available(session.ownerId());
    Set<String> names = new HashSet<>();
    names.addAll(AgentToolCatalog.CORE_NAMES);
    if (!read) {
      names.removeAll(Set.of(McpTools.LIST, McpTools.QUERY));
    }
    if (!action) {
      names.removeAll(Set.of(McpActionTools.LIST, McpActionTools.PREPARE));
    }
    if (!search.isPresent()) {
      names.removeAll(com.donts.backend.agent.application.tavily.dto.TavilyOperation.NAMES);
    }
    if (kind == TaskKind.AGENT && search.isPresent()) {
      names.addAll(com.donts.backend.agent.application.tavily.dto.TavilyOperation.NAMES);
    }
    if (sandboxEnabled) {
      names.addAll(AgentToolCatalog.SANDBOX_NAMES);
    }
    Set<String> asks = new HashSet<>(AgentToolCatalog.WRITES);
    asks.retainAll(names);
    Set<String> artifactKinds =
        kind == TaskKind.AGENT && uploads.getIfAvailable() != null
            ? (e2b.isPresent() ? Set.copyOf(ArtifactKind.CODES) : Set.of("html"))
            : Set.of();
    if (artifactKinds.isEmpty()) {
      names.removeAll(Set.of("prepare_document_artifact", "inspect_document_artifact"));
    } else {
      names.add("revise_document_artifact");
      names.add("discard_document_artifact");
    }
    names.add("revise_document_candidate");
    names.add("discard_document_candidate");
    names.add(com.donts.backend.agent.infrastructure.engine.context.ResultReadTool.NAME);
    List<CodeSkillView> frozenSkills =
        sandboxEnabled
            ? skills.active(session.ownerId()).stream()
                .filter(s -> Objects.equals(template, s.templateId()))
                .toList()
            : List.of();
    if (sandboxEnabled && frozenSkills.isEmpty()) {
      names.remove("load_skill_through_path");
    }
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
            .mcpScopes(scopes.stream().map(AdmissionMcpScope::scope).toList())
            .skills(frozenSkills)
            .sandboxEnabled(sandboxEnabled)
            .executionInputs(inputs)
            .build();
    store.insert(session.ownerId(), snapshot);
  }
}
