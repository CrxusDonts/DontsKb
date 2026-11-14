package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.codeartifact.CodeArtifacts;
import com.donts.backend.agent.application.memory.port.PersonalMemoryStore;
import com.donts.backend.agent.application.sandbox.*;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailure;
import com.donts.backend.agent.infrastructure.engine.*;
import com.donts.backend.agent.infrastructure.engine.checkpoint.ApprovalResumption;
import com.donts.backend.agent.infrastructure.engine.completion.CompletionReviewer;
import com.donts.backend.agent.infrastructure.engine.model.*;
import com.donts.backend.agent.infrastructure.engine.sandbox.*;
import com.donts.backend.agent.infrastructure.sandbox.*;
import com.donts.backend.agent.infrastructure.sandbox.workspace.SandboxSkills;
import com.donts.backend.agent.infrastructure.sandbox.workspace.WorkspaceFiles;
import io.agentscope.core.message.*;
import io.agentscope.core.model.ChatResponse;
import io.agentscope.core.state.InMemoryAgentStateStore;
import java.util.*;
import java.util.function.Supplier;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import reactor.core.scheduler.Schedulers;

class SandboxEngineAdmissionTest {
  @ParameterizedTest
  @ValueSource(booleans = {false, true})
  void remoteEnvironmentIsRequestedOnlyWhenTheModelUsesExecutionTools(boolean execute) {
    var fixture = new UnifiedHarnessTest();
    var bridge = mock(E2bSessionBridge.class);
    when(bridge.open(fixture.lease)).thenThrow(new SandboxFailure("sandbox_unavailable"));
    var skills = mock(SandboxSkills.class);
    when(skills.repository(eq(fixture.lease), any()))
        .thenReturn(mock(io.agentscope.core.skill.repository.AgentSkillRepository.class));
    var code = mock(CodeArtifacts.class);
    var files = mock(WorkspaceFiles.class);
    when(files.inputs(fixture.lease))
        .thenReturn(
            new com.donts.backend.agent.application.sandbox.dto.ExecutionInputs(
                List.of(),
                new com.donts.backend.agent.application.codeartifact.dto.CodeArtifactRef(
                    "00000000-0000-4000-8000-000000000001", 3)));
    var sandbox =
        new SandboxExecution(
            bridge,
            files,
            mock(WorkspaceCheckpoints.class),
            new CodeArtifactTools(code, files, Schedulers.immediate()),
            code,
            mock(SandboxRuns.class),
            skills,
            mock(SandboxRunArchives.class));
    var models = mock(AgentModelFactory.class);
    when(models.create(fixture.lease))
        .thenReturn(
            fixture.model(
                (messages, tools) -> {
                  assertThat(com.donts.backend.common.json.JsonUtils.toJson(messages))
                      .contains("00000000-0000-4000-8000-000000000001")
                      .contains("已选择的执行材料");
                  for (var message : messages) {
                    if (message.getRole() == MsgRole.TOOL) {
                      throw new AssertionError(
                          "Unexpected continuation after execution failure: "
                              + com.donts.backend.common.json.JsonUtils.toJson(message));
                    }
                  }
                  assertThat(tools)
                      .extracting(tool -> tool.getName())
                      .contains("execute", "write_file");
                  return ChatResponse.builder()
                      .content(
                          List.of(
                              execute
                                  ? ToolUseBlock.builder()
                                      .id("run")
                                      .name("execute")
                                      .content("{\"command\":\"true\"}")
                                      .input(Map.of("command", "true"))
                                      .build()
                                  : TextBlock.builder().text("直接回答").build()))
                      .finishReason(execute ? "tool_calls" : "stop")
                      .build();
                }));
    when(fixture.tasks.fenced(any(), any()))
        .thenAnswer(c -> ((Supplier<?>) c.getArgument(1)).get());
    var memory = mock(PersonalMemoryStore.class);
    when(memory.context("owner")).thenReturn("");
    var engine =
        new AgentScopeEngine(
            new AgentModelProperties(),
            memory,
            fixture.knowledge,
            fixture.mcp,
            fixture.action,
            fixture.edit,
            fixture.candidateTools,
            ArtifactFixtures.tools(),
            fixture.capture,
            fixture.tavily,
            new ApprovalResumption(
                mock(com.donts.backend.agent.application.approval.port.ApprovalStore.class)),
            mock(CompletionReviewer.class),
            new InMemoryAgentStateStore(),
            fixture.tasks,
            Schedulers.immediate(),
            models,
            sandbox);
    if (execute) {
      assertThatThrownBy(() -> engine.execute(fixture.lease, ignored -> {}, () -> true))
          .isInstanceOf(SandboxFailure.class)
          .hasMessage("sandbox_unavailable");
      verify(bridge).open(fixture.lease);
    } else {
      assertThat(engine.execute(fixture.lease, ignored -> {}, () -> true)).isEqualTo("直接回答");
      verifyNoInteractions(bridge);
    }
  }
}
