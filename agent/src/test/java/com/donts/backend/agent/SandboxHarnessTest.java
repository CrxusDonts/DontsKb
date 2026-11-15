package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.domain.task.model.TaskKind;
import com.donts.backend.agent.infrastructure.engine.*;
import com.donts.backend.agent.infrastructure.sandbox.FencedSandbox;
import io.agentscope.core.message.*;
import io.agentscope.core.middleware.ActingInput;
import io.agentscope.core.model.Model;
import io.agentscope.core.state.InMemoryAgentStateStore;
import io.agentscope.core.tool.*;
import io.agentscope.harness.agent.artifact.ArtifactDeliveryResult;
import java.util.*;
import org.junit.jupiter.api.Test;
import reactor.core.publisher.*;
import reactor.core.scheduler.Schedulers;

class SandboxHarnessTest {
  @Test
  void agentMayChooseRemoteToolsWithoutAClientPermissionSwitch() {
    var tasks = mock(TaskStore.class);
    when(tasks.remaining(any()))
        .thenReturn(
            new com.donts.backend.agent.application.task.dto.ExecutionBudgetRemaining(
                600_000, 128));
    var lease =
        ExecutionLease.builder()
            .kind(TaskKind.AGENT)
            .policy(
                com.donts.backend.agent.application.task.dto.ExecutionPolicySnapshot.builder()
                    .ownerId("owner")
                    .taskId("task")
                    .budgetEpoch(1)
                    .limits(com.donts.backend.agent.domain.task.model.ExecutionLimits.defaults())
                    .modelId("model")
                    .modelVersion("v1")
                    .initialOptions(
                        com.donts.backend.agent.application.model.dto.ModelExecutionOptions
                            .defaults())
                    .build())
            .build();
    for (String name :
        List.of("execute", "write_file", "deliver_artifact", "prepare_code_artifact")) {
      var call = ToolUseBlock.builder().id(name).name(name).input(Map.of()).build();
      var input = new ActingInput(List.of(call));
      var plain =
          new TaskExecutionMiddleware(
              tasks,
              lease,
              () -> true,
              Schedulers.immediate(),
              org.mockito.Mockito.mock(
                  com.donts.backend.agent.application.memory.port.PersonalMemoryStore.class));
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
              tasks,
              lease,
              () -> true,
              Schedulers.immediate(),
              org.mockito.Mockito.mock(
                  com.donts.backend.agent.application.memory.port.PersonalMemoryStore.class));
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
    var toolkit = new Toolkit();
    for (String name : AgentToolCatalog.CORE_NAMES) {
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
    var execution =
        new TaskExecutionMiddleware(
            mock(TaskStore.class),
            ExecutionLease.builder()
                .kind(TaskKind.AGENT)
                .policy(
                    com.donts.backend.agent.application.task.dto.ExecutionPolicySnapshot.builder()
                        .ownerId("owner")
                        .taskId("task")
                        .budgetEpoch(1)
                        .limits(
                            com.donts.backend.agent.domain.task.model.ExecutionLimits.defaults())
                        .modelId("model")
                        .modelVersion("v1")
                        .initialOptions(
                            com.donts.backend.agent.application.model.dto.ModelExecutionOptions
                                .defaults())
                        .build())
                .build(),
            () -> true,
            Schedulers.immediate(),
            org.mockito.Mockito.mock(
                com.donts.backend.agent.application.memory.port.PersonalMemoryStore.class));
    try (var harness =
        HarnessFactory.sandboxAgent(
            mock(Model.class),
            new InMemoryAgentStateStore(),
            toolkit,
            execution,
            mock(FencedSandbox.class),
            (context, request) -> ArtifactDeliveryResult.fail("not prepared"))) {
      assertThat(harness.getToolkit().getToolNames())
          .contains(
              "execute",
              "read_file",
              "write_file",
              "edit_file",
              "glob_files",
              "grep_files",
              "list_files",
              "deliver_artifact")
          .doesNotContain(
              "web_fetch", "web_search", "skill_manage", "spawn_subagent", "wait_async_results");
    }
  }

  @Test
  void mutationRunsProductCheckpointHookBeforeOfficialTool() {
    var toolkit = new Toolkit();
    for (String name : AgentToolCatalog.CORE_NAMES) {
      var definition =
          ToolBase.builder()
              .name(name)
              .description(name)
              .inputSchema(Map.of("type", "object", "properties", Map.of()));
      toolkit.registerTool(
          new ToolBase(definition) {
            public Mono<ToolResultBlock> callAsync(ToolCallParam c) {
              return Mono.empty();
            }
          });
    }
    var execution =
        new TaskExecutionMiddleware(
            mock(TaskStore.class),
            ExecutionLease.builder()
                .kind(TaskKind.AGENT)
                .policy(
                    com.donts.backend.agent.application.task.dto.ExecutionPolicySnapshot.builder()
                        .ownerId("owner")
                        .taskId("task")
                        .budgetEpoch(1)
                        .limits(
                            com.donts.backend.agent.domain.task.model.ExecutionLimits.defaults())
                        .modelId("model")
                        .modelVersion("v1")
                        .initialOptions(
                            com.donts.backend.agent.application.model.dto.ModelExecutionOptions
                                .defaults())
                        .build())
                .build(),
            () -> true,
            Schedulers.immediate(),
            org.mockito.Mockito.mock(
                com.donts.backend.agent.application.memory.port.PersonalMemoryStore.class));
    var called = new java.util.concurrent.atomic.AtomicInteger();
    try (var harness =
        HarnessFactory.sandboxAgent(
            mock(Model.class),
            new InMemoryAgentStateStore(),
            toolkit,
            execution,
            mock(FencedSandbox.class),
            (c, r) -> ArtifactDeliveryResult.fail("not prepared"),
            c -> {
              called.incrementAndGet();
              throw new IllegalStateException("checkpoint-before-execute");
            })) {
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
