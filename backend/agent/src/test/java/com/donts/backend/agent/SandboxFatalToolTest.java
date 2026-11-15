package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.approval.port.ApprovalStore;
import com.donts.backend.agent.application.codeartifact.*;
import com.donts.backend.agent.application.codeartifact.dto.*;
import com.donts.backend.agent.application.conversation.dto.ConversationSnapshot;
import com.donts.backend.agent.application.memory.port.PersonalMemoryStore;
import com.donts.backend.agent.application.sandbox.*;
import com.donts.backend.agent.application.sandbox.dto.*;
import com.donts.backend.agent.application.sandbox.port.*;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.infrastructure.engine.*;
import com.donts.backend.agent.infrastructure.engine.checkpoint.ApprovalResumption;
import com.donts.backend.agent.infrastructure.engine.completion.CompletionReviewer;
import com.donts.backend.agent.infrastructure.engine.model.*;
import com.donts.backend.agent.infrastructure.engine.sandbox.*;
import com.donts.backend.agent.infrastructure.sandbox.*;
import com.donts.backend.agent.infrastructure.sandbox.workspace.SandboxSkills;
import com.donts.backend.agent.infrastructure.sandbox.workspace.WorkspaceFiles;
import com.donts.backend.common.error.*;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.message.*;
import io.agentscope.core.model.ChatResponse;
import io.agentscope.core.state.*;
import io.agentscope.harness.agent.sandbox.*;
import java.time.*;
import java.util.*;
import java.util.concurrent.atomic.*;
import java.util.function.Supplier;
import org.junit.jupiter.api.Test;
import reactor.core.scheduler.Schedulers;

class SandboxFatalToolTest {
  static java.util.stream.Stream<RuntimeException> fatalErrors() {
    return java.util.stream.Stream.of(
        new SandboxFailure("sandbox_deadline"),
        new BusinessException(ErrorCode.AGENT_BUDGET_EXHAUSTED));
  }

  @org.junit.jupiter.params.ParameterizedTest
  @org.junit.jupiter.params.provider.MethodSource("fatalErrors")
  void actualHarnessMustStopOnAsyncFatalToolsWithoutSavingAFabricatedToolError(
      RuntimeException fatal) throws Exception {
    assertFatalTool(fatal, false);
  }

  @Test
  void actualShellExecuteMustNotConvertUnknownDispatchIntoASavedToolError() throws Exception {
    assertFatalTool(new SandboxFailure("sandbox_command_unknown"), true);
  }

  private void assertFatalTool(RuntimeException fatal, boolean shell) throws Exception {
    var fixture = new UnifiedHarnessTest();
    var runs = mock(SandboxRuns.class);
    var code = mock(CodeArtifacts.class);
    when(code.reserve(any(), any(), any(), any())).thenThrow(fatal);
    var sdk = mock(Sandbox.class);
    when(sdk.exec(any(), anyString(), any()))
        .thenAnswer(
            c -> {
              var context = (io.agentscope.core.agent.RuntimeContext) c.getArgument(0);
              if (shell && context != null && context.get(FencedSandbox.COMMAND) != null) {
                throw new java.io.IOException("response lost");
              }
              return new ExecResult(0, "no\n", "", false);
            });
    var commands = mock(SandboxCommands.class);
    when(commands.begin(any(), any(), any(), any(), any()))
        .thenReturn(SandboxCommand.builder().callId("fatal-call").inputHash("hash").build());
    var remote =
        new FencedSandbox(
            sdk,
            fixture.lease,
            SandboxRun.builder()
                .credentialVersion("version")
                .id("sandbox")
                .ownerId("owner")
                .templateId("fixed")
                .deadline(Instant.now().plusSeconds(600))
                .build(),
            runs,
            mock(SandboxFileTransfer.class),
            commands);
    remote = spy(remote);
    doReturn(new byte[1024]).when(remote).checkpoint();
    var session =
        new E2bRunSession(
            remote,
            SandboxRun.builder()
                .credentialVersion("version")
                .id("sandbox")
                .ownerId("owner")
                .build(),
            runs,
            SandboxFixtures.connection());
    var bridge = mock(E2bSessionBridge.class);
    when(bridge.open(fixture.lease)).thenReturn(session);
    var files = mock(WorkspaceFiles.class);
    var skills = mock(SandboxSkills.class);
    when(skills.repository(any(), any()))
        .thenReturn(mock(io.agentscope.core.skill.repository.AgentSkillRepository.class));
    var execution =
        new SandboxExecution(
            bridge,
            files,
            mock(WorkspaceCheckpoints.class),
            new CodeArtifactTools(code, files, Schedulers.immediate()),
            code,
            runs,
            skills,
            mock(SandboxRunArchives.class));
    when(fixture.tasks.fenced(any(), any()))
        .thenAnswer(c -> ((Supplier<?>) c.getArgument(1)).get());
    when(fixture.tasks.snapshot("owner", "conversation"))
        .thenReturn(
            new ConversationSnapshot(
                null, List.of(TaskView.builder().id("task").materials(List.of()).build()), 0));
    var manifest =
        CodeArtifactManifest.builder()
            .title("test")
            .runtime("python")
            .templateId("fixed")
            .entrypoint("main.py")
            .files(
                List.of(
                    new CodeArtifactFile(CodeFileRole.SOURCE, "main.py", "main.py", null, null),
                    new CodeArtifactFile(
                        CodeFileRole.ENVIRONMENT,
                        "requirements.txt",
                        "requirements.txt",
                        null,
                        null)))
            .build();
    var requests = new AtomicInteger();
    var arguments =
        shell
            ? Map.<String, Object>of("command", "printf hello")
            : Map.<String, Object>of(
                "manifest", JsonUtils.fromJson(JsonUtils.toJson(manifest), Map.class));
    var model =
        fixture.model(
            (messages, tools) ->
                requests.incrementAndGet() == 1
                    ? ChatResponse.builder()
                        .content(
                            List.of(
                                ToolUseBlock.builder()
                                    .id("fatal-call")
                                    .name(shell ? "execute" : "prepare_code_artifact")
                                    .content(JsonUtils.toJson(arguments))
                                    .input(arguments)
                                    .build()))
                        .finishReason("tool_calls")
                        .build()
                    : fixture.text());
    var factory = mock(AgentModelFactory.class);
    when(factory.createBound(any())).thenReturn(model);
    var state = spy(new InMemoryAgentStateStore());
    var fabricated = new AtomicBoolean();
    var diagnosis = new AtomicReference<String>("");
    org.mockito.stubbing.Answer<Object> record =
        call -> {
          if (call.getArgument(3) instanceof AgentState value
              && value.getContext().stream()
                  .flatMap(m -> m.getContent().stream())
                  .anyMatch(ToolResultBlock.class::isInstance)) {
            fabricated.set(true);
            diagnosis.set(
                value.getContext().stream()
                    .flatMap(m -> m.getContent().stream())
                    .filter(ToolResultBlock.class::isInstance)
                    .map(ToolResultBlock.class::cast)
                    .flatMap(r -> r.getOutput().stream())
                    .filter(TextBlock.class::isInstance)
                    .map(TextBlock.class::cast)
                    .map(TextBlock::getText)
                    .collect(java.util.stream.Collectors.joining(";")));
          }
          return call.callRealMethod();
        };
    doAnswer(record).when(state).save(any(), any(), any(), any(State.class));
    doAnswer(record).when(state).saveIfVersion(any(), any(), any(), any(State.class), anyLong());
    var memory = mock(PersonalMemoryStore.class);
    when(memory.context("owner")).thenReturn("");
    var knowledge =
        mock(com.donts.backend.agent.infrastructure.engine.research.KnowledgeTools.class);
    var currentCore = CurrentEngineFixtures.core(fixture.lease, false);
    when(knowledge.toolkit(fixture.lease)).thenReturn(currentCore);
    var capture = mock(com.donts.backend.agent.infrastructure.engine.capture.CaptureTools.class);
    when(capture.toolkit(fixture.lease)).thenReturn(new io.agentscope.core.tool.Toolkit());
    var engine =
        new AgentScopeEngine(
            new AgentModelProperties(),
            memory,
            knowledge,
            CurrentEngineFixtures.mcp(fixture.lease),
            CurrentEngineFixtures.action(fixture.lease),
            fixture.edit,
            fixture.candidateTools,
            ArtifactFixtures.tools(),
            capture,
            fixture.tavily,
            new ApprovalResumption(mock(ApprovalStore.class)),
            mock(CompletionReviewer.class),
            state,
            fixture.tasks,
            Schedulers.immediate(),
            factory,
            execution,
            CurrentEngineFixtures.capabilities(fixture.lease, true, false),
            CurrentEngineFixtures.candidate(fixture.lease),
            CurrentEngineFixtures.artifact(fixture.lease));
    CurrentEngineFixtures.model(engine, fixture.lease);
    Throwable error =
        catchThrowable(() -> engine.execute(fixture.lease, ignored -> {}, () -> true));
    if (!shell) {
      assertThat(
              mockingDetails(code).getInvocations().stream()
                  .anyMatch(i -> i.getMethod().getName().equals("reserve")))
          .as(diagnosis.get())
          .isTrue();
    }
    org.junit.jupiter.api.Assertions.assertAll(
        () -> {
          if (shell) {
            assertThat(error)
                .isInstanceOfSatisfying(
                    SandboxFailure.class,
                    e -> assertThat(e.getCode()).isEqualTo("sandbox_command_unknown"));
          } else {
            assertThat(error).isSameAs(fatal);
          }
        },
        () -> assertThat(requests).hasValue(1),
        () -> assertThat(fabricated).isFalse());
  }

  @org.junit.jupiter.params.ParameterizedTest
  @org.junit.jupiter.params.provider.ValueSource(booleans = {false, true})
  void preDispatchCancellationAndAnUnknownReplayAreAlsoLatched(boolean replay) throws Exception {
    var sdk = mock(Sandbox.class);
    var commands = mock(SandboxCommands.class);
    var lease =
        com.donts.backend.agent.application.task.dto.ExecutionLease.builder()
            .ownerId("owner")
            .build();
    var run =
        SandboxRun.builder()
            .credentialVersion("version")
            .id("sandbox")
            .deadline(Instant.now().plusSeconds(600))
            .build();
    var remote =
        new FencedSandbox(
            sdk, lease, run, mock(SandboxRuns.class), mock(SandboxFileTransfer.class), commands);
    remote.bindCheckpoints(
        mock(com.donts.backend.agent.application.sandbox.WorkspaceCheckpoints.class));
    when(commands.begin(any(), any(), any(), any(), any()))
        .thenThrow(new SandboxFailure("sandbox_command_unknown"));
    var context =
        io.agentscope.core.agent.RuntimeContext.builder()
            .put(FencedSandbox.COMMAND, "original-call")
            .build();
    Throwable original;
    try {
      if (!replay) {
        Thread.currentThread().interrupt();
      }
      original = catchThrowable(() -> remote.exec(context, "must not dispatch", 10));
    } finally {
      Thread.interrupted();
    }
    assertThat(original)
        .isInstanceOf(
            replay ? SandboxFailure.class : java.util.concurrent.CancellationException.class);
    assertThatThrownBy(remote::throwIfFailed).isSameAs(original);
    verify(sdk, never()).exec(any(), any(), any());
  }

  @Test
  void unknownRunAuthorizationKeepsTheOriginalCommandOutcome() {
    var store = mock(SandboxStore.class);
    var tasks = mock(com.donts.backend.agent.application.task.port.TaskStore.class);
    when(tasks.fenced(any(), any())).thenAnswer(c -> ((Supplier<?>) c.getArgument(1)).get());
    var lease =
        com.donts.backend.agent.application.task.dto.ExecutionLease.builder()
            .ownerId("owner")
            .taskId("task")
            .runId("run")
            .fencing(1)
            .goalRevision(1)
            .build();
    var run =
        SandboxRun.builder()
            .credentialVersion("version")
            .id("sandbox")
            .ownerId("owner")
            .taskId("task")
            .agentRunId("run")
            .goalRevision(1)
            .fencing(1)
            .deadline(Instant.now().plusSeconds(600))
            .status("unknown")
            .outcome("sandbox_command_unknown")
            .build();
    when(store.find("owner", "sandbox")).thenReturn(Optional.of(run));
    var runs =
        new SandboxRuns(
            tasks,
            store,
            SandboxFixtures.activeIdentity(),
            mock(SandboxAvailability.class),
            mock(SandboxControl.class),
            Clock.systemUTC());
    assertThatThrownBy(() -> runs.authorize(lease, "sandbox"))
        .isInstanceOfSatisfying(
            SandboxFailure.class,
            failure -> assertThat(failure.getCode()).isEqualTo("sandbox_command_unknown"));
  }
}
