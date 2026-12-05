package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.execution.port.ExecutionHistoryStore;
import com.donts.backend.agent.application.memory.port.PersonalMemoryStore;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.application.task.dto.ExecutionBudgetRemaining;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskBudgetStore;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.infrastructure.engine.*;
import com.donts.backend.agent.infrastructure.sandbox.FencedSandbox;
import io.agentscope.core.message.*;
import io.agentscope.core.middleware.ActingInput;
import io.agentscope.core.model.Model;
import io.agentscope.core.state.InMemoryAgentStateStore;
import io.agentscope.core.tool.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import reactor.core.publisher.*;
import reactor.core.scheduler.Schedulers;

class SandboxHarnessTest {
  private static RunLease lease() {
    return RunLease.builder().ownerId("owner").taskId("task").runId("run").goalRevision(1).build();
  }

  private static Toolkit preSandboxToolkit(CapabilitySnapshot snapshot) {
    var toolkit = new Toolkit();
    Set<String> preNames = new HashSet<>(snapshot.toolNames());
    preNames.removeAll(AgentToolNames.SANDBOX_FILESYSTEM_NAMES);
    for (String name : preNames) {
      var definition =
          ToolBase.builder()
              .name(name)
              .description(name)
              .inputSchema(Map.of("type", "object", "properties", Map.of()));
      toolkit.registerTool(
          new ToolBase(definition) {
            @Override
            public Mono<ToolResultBlock> callAsync(ToolCallParam call) {
              return Mono.empty();
            }
          });
    }
    return toolkit;
  }

  @Test
  void agentMayChooseRemoteToolsWithoutAClientPermissionSwitch() {
    var budgets = mock(TaskBudgetStore.class);
    when(budgets.remaining(any())).thenReturn(new ExecutionBudgetRemaining(600_000, 128));
    var lease = lease();
    var policy = CurrentEngineFixtures.policy(lease);
    var snapshot = PromptFixtures.snapshot(Set.of(), true, true, false);
    for (String name :
        List.of("execute", "write_file", "publish_workspace_output", "load_skill_through_path")) {
      var call = ToolUseBlock.builder().id(name).name(name).input(Map.of()).build();
      var input = new ActingInput(List.of(call));
      var plain =
          new TaskExecutionMiddleware(
              budgets,
              mock(ExecutionHistoryStore.class),
              lease,
              policy,
              snapshot,
              () -> true,
              Schedulers.immediate(),
              mock(PersonalMemoryStore.class),
              Set.of(),
              null);
      assertThatCode(
              () ->
                  plain
                      .onActing(
                          null,
                          io.agentscope.core.agent.RuntimeContext.empty(),
                          input,
                          ignored -> Flux.empty())
                      .blockLast())
          .doesNotThrowAnyException();
      var enabled =
          new TaskExecutionMiddleware(
              budgets,
              mock(ExecutionHistoryStore.class),
              lease,
              policy,
              snapshot,
              () -> true,
              Schedulers.immediate(),
              mock(PersonalMemoryStore.class),
              Set.of(),
              null);
      assertThatCode(
              () ->
                  enabled
                      .onActing(
                          null,
                          io.agentscope.core.agent.RuntimeContext.empty(),
                          input,
                          ignored -> Flux.empty())
                      .blockLast())
          .doesNotThrowAnyException();
    }
  }

  @Test
  void harnessOnlyAddsRemoteFilesystemToolsAndKeepsBusinessWritesAtAsk() {
    var lease = lease();
    var snapshot = CurrentEngineFixtures.snapshot(lease, true, false);
    var toolkit = preSandboxToolkit(snapshot);
    var budgets = mock(TaskBudgetStore.class);
    when(budgets.remaining(any())).thenReturn(new ExecutionBudgetRemaining(600_000, 128));
    var execution =
        new TaskExecutionMiddleware(
            budgets,
            mock(ExecutionHistoryStore.class),
            lease,
            CurrentEngineFixtures.policy(lease),
            snapshot,
            () -> true,
            Schedulers.immediate(),
            mock(PersonalMemoryStore.class),
            Set.of(),
            null);
    try (var harness =
        HarnessFactory.sandboxAgent(
            mock(Model.class),
            new InMemoryAgentStateStore(),
            toolkit,
            execution,
            mock(FencedSandbox.class),
            ignored -> {},
            List.of(),
            snapshot)) {
      assertThat(harness.getToolkit().getToolNames())
          .contains(
              "execute",
              "read_file",
              "write_file",
              "edit_file",
              "glob_files",
              "grep_files",
              "list_files")
          .doesNotContain(
              "deliver_artifact",
              "web_fetch",
              "web_search",
              "skill_manage",
              "spawn_subagent",
              "wait_async_results");
    }
  }

  @Test
  void mutationRunsProductCheckpointHookBeforeOfficialTool() {
    var lease = lease();
    var snapshot = CurrentEngineFixtures.snapshot(lease, true, false);
    var toolkit = preSandboxToolkit(snapshot);
    var budgets = mock(TaskBudgetStore.class);
    when(budgets.remaining(any())).thenReturn(new ExecutionBudgetRemaining(600_000, 128));
    var execution =
        new TaskExecutionMiddleware(
            budgets,
            mock(ExecutionHistoryStore.class),
            lease,
            CurrentEngineFixtures.policy(lease),
            snapshot,
            () -> true,
            Schedulers.immediate(),
            mock(PersonalMemoryStore.class),
            Set.of(),
            null);
    var called = new java.util.concurrent.atomic.AtomicInteger();
    try (var harness =
        HarnessFactory.sandboxAgent(
            mock(Model.class),
            new InMemoryAgentStateStore(),
            toolkit,
            execution,
            mock(FencedSandbox.class),
            c -> {
              called.incrementAndGet();
              throw new IllegalStateException("checkpoint-before-execute");
            },
            List.of(),
            snapshot)) {
      var tool =
          ToolUseBlock.builder()
              .id("command1")
              .name("execute")
              .input(Map.of("command", "true"))
              .build();
      var param =
          ToolCallParam.builder()
              .toolUseBlock(tool)
              .input(tool.getInput())
              .runtimeContext(io.agentscope.core.agent.RuntimeContext.empty())
              .build();
      try {
        harness.getToolkit().getTool("execute").callAsync(param).block();
      } catch (Exception expected) {
      }
      assertThat(called.get()).isEqualTo(1);
    }
  }
}
