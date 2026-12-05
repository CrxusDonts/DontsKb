package com.donts.backend.agent;

import com.donts.backend.agent.application.capability.TaskToolCatalog;
import com.donts.backend.agent.application.mcp.dto.McpScope;
import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.skill.dto.FrozenSkill;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.application.tavily.dto.TavilyOperation;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.tool.ToolBase;
import io.agentscope.core.tool.ToolCallParam;
import io.agentscope.core.tool.Toolkit;
import java.util.*;
import reactor.core.publisher.Mono;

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
      names.remove(AgentToolNames.RENDER_DIAGRAM);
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
    if (!snapshot.artifactKinds().isEmpty()
        && !toolkit.getToolNames().contains(AgentToolNames.RENDER_DIAGRAM)) {
      Toolkit diagram =
          fixture.diagramRenderTool.toolkit(fixture.lease, () -> true, null, () -> true);
      for (String name : diagram.getToolNames()) {
        toolkit.registerAgentTool(diagram.getTool(name));
      }
    }
    if (snapshot.toolNames().contains(AgentToolNames.LOAD_SKILL)) {
      ToolBase.Builder def =
          ToolBase.builder()
              .name(AgentToolNames.LOAD_SKILL)
              .description("fixture skill loader")
              .inputSchema(Map.of("type", "object", "properties", Map.of()));
      toolkit.registerTool(
          new ToolBase(def) {
            @Override
            public Mono<ToolResultBlock> callAsync(ToolCallParam param) {
              return Mono.just(ToolResultBlock.text("{}"));
            }
          });
    }
    for (String name : Set.copyOf(toolkit.getToolNames())) {
      if (!snapshot.toolNames().contains(name)) {
        toolkit.removeTool(name);
      }
    }
    return toolkit;
  }
}
