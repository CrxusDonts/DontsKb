package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.application.sandbox.dto.SandboxFailure;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.infrastructure.engine.sandbox.SandboxToolBindings;
import io.agentscope.core.message.*;
import io.agentscope.core.tool.*;
import java.util.*;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import reactor.core.publisher.Mono;

class WorkspaceMutationCheckpointTest {
  @ParameterizedTest
  @ValueSource(strings = {"write_file", "edit_file"})
  void writeAndEditSkipPerMutationHookBecauseCheckpointRunsAtTurnEnd(String name) {
    var workspace = new AtomicReference<>("old");
    var toolkit = tools(workspace);
    List<String> hooks = new ArrayList<>();
    SandboxToolBindings.bind(toolkit, call -> hooks.add(workspace.get()));
    toolkit.getTool(name).callAsync(call(name)).block();
    assertThat(workspace).hasValue("new");
    assertThat(hooks).isEmpty();
  }

  @ParameterizedTest
  @ValueSource(strings = {"write_file", "edit_file"})
  void fatalStateAfterWriteStillPreventsReturningSuccessfulResult(String name) {
    var workspace = new AtomicReference<>("old");
    var toolkit = tools(workspace);
    SandboxToolBindings.bind(
        toolkit,
        ignored -> {},
        ignored -> {},
        () -> {
          throw new SandboxFailure("workspace_checkpoint_failed");
        });
    assertThatThrownBy(() -> toolkit.getTool(name).callAsync(call(name)).block())
        .isInstanceOf(SandboxFailure.class);
    assertThat(workspace).hasValue("new");
  }

  private Toolkit tools(AtomicReference<String> workspace) {
    var toolkit = new Toolkit();
    for (String name : AgentToolNames.SANDBOX_FILESYSTEM_NAMES) {
      var definition =
          ToolBase.builder().name(name).description(name).inputSchema(Map.of("type", "object"));
      toolkit.registerTool(
          new ToolBase(definition) {
            public Mono<ToolResultBlock> callAsync(ToolCallParam call) {
              return Mono.fromCallable(
                  () -> {
                    workspace.set("new");
                    return ToolResultBlock.text("written");
                  });
            }
          });
    }
    return toolkit;
  }

  private ToolCallParam call(String name) {
    var tool =
        ToolUseBlock.builder().id("write1").name(name).input(Map.of("path", "main.py")).build();
    return ToolCallParam.builder()
        .toolUseBlock(tool)
        .input(tool.getInput())
        .runtimeContext(io.agentscope.core.agent.RuntimeContext.empty())
        .build();
  }
}
