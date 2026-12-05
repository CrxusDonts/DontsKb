package com.donts.backend.agent;

import com.donts.backend.agent.application.capability.TaskToolCatalog;
import com.donts.backend.agent.application.mcp.dto.McpScope;
import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.skill.dto.FrozenSkill;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.application.tavily.dto.TavilyOperation;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import io.agentscope.core.tool.Toolkit;
import java.util.*;

/** 当前有效快照与正式业务工具夹具，不读取外部配置。 */
public final class PromptFixtures {
  private PromptFixtures() {}

  public static CapabilitySnapshot snapshot(
      Set<String> kinds, boolean sandbox, boolean skills, boolean external) {
    Set<String> names = new HashSet<>(TaskToolCatalog.NON_SANDBOX_TOOLS);
    names.removeAll(AgentToolNames.MEMORY_NAMES);
    names.remove(AgentToolNames.REQUEST_MCP_ACCESS);
    names.remove(AgentToolNames.DELEGATE_TASKS);
    names.remove(AgentToolNames.MANAGE_SCHEDULE);
    if (kinds.isEmpty()) {
      names.removeAll(
          Set.of(
              "prepare_document_artifact",
              "inspect_document_artifact",
              "revise_document_artifact",
              "discard_document_artifact"));
    }
    if (!external) {
      names.removeAll(TavilyOperation.NAMES);
      names.removeAll(
          Set.of(
              "list_connection_tools",
              "query_connection",
              "list_connection_actions",
              "prepare_connection_action"));
    }
    if (!skills) {
      names.remove(AgentToolNames.LOAD_SKILL);
    }
    if (sandbox) {
      names.addAll(AgentToolNames.SANDBOX_NAMES);
    }
    Set<String> asks = new HashSet<>(names);
    asks.retainAll(AgentToolNames.WRITES);
    FrozenSkill skill =
        FrozenSkill.builder()
            .id("skill")
            .name("fixture")
            .description("fixture skill")
            .builtin(false)
            .revision(1L)
            .hasFiles(false)
            .pinned(false)
            .build();
    return CapabilitySnapshot.builder()
        .schemaVersion(CapabilitySnapshot.CURRENT_SCHEMA_VERSION)
        .taskId("task")
        .admissionGoalRevision(1)
        .toolNames(names)
        .askToolNames(asks)
        .artifactKinds(kinds)
        .mcpScopes(external ? List.of(org.mockito.Mockito.mock(McpScope.class)) : List.of())
        .skills(skills ? List.of(skill) : List.of())
        .sandboxEnabled(sandbox)
        .executionInputs(ExecutionInputs.empty())
        .build();
  }

  static Toolkit businessToolkit(CapabilitySnapshot snapshot, UnifiedHarnessTest fixture) {
    Toolkit toolkit = fixture.toolkit();
    if (!snapshot.artifactKinds().isEmpty()) {
      for (String name :
          Set.of(
              "prepare_document_artifact",
              "inspect_document_artifact",
              "revise_document_artifact",
              "discard_document_artifact")) {
        toolkit.removeTool(name);
      }
      Toolkit artifacts =
          fixture
              .currentArtifactTools()
              .toolkit(fixture.lease, () -> true, snapshot.artifactKinds());
      for (String name : artifacts.getToolNames()) {
        toolkit.registerAgentTool(artifacts.getTool(name));
      }
    }
    if (snapshot.toolNames().contains(AgentToolNames.LOAD_SKILL)) {
      toolkit.registerTool(
          new io.agentscope.core.tool.SchemaOnlyTool(
              AgentToolNames.LOAD_SKILL,
              "fixture skill loader",
              Map.of("type", "object", "properties", Map.of())));
    }
    for (String name : Set.copyOf(toolkit.getToolNames())) {
      if (!snapshot.toolNames().contains(name)) {
        toolkit.removeTool(name);
      }
    }
    return toolkit;
  }
}
