package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.approval.*;
import com.donts.backend.agent.application.approval.dto.*;
import com.donts.backend.agent.application.approval.port.*;
import com.donts.backend.agent.application.content.*;
import com.donts.backend.agent.application.content.dto.*;
import com.donts.backend.agent.application.execution.dto.EngineRunResult;
import com.donts.backend.agent.application.execution.port.ExecutionHistoryStore;
import com.donts.backend.agent.application.material.port.TaskMaterialStore;
import com.donts.backend.agent.application.memory.port.*;
import com.donts.backend.agent.application.task.dto.*;
import com.donts.backend.agent.application.task.port.*;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.domain.task.model.HistoryWindow;
import com.donts.backend.agent.infrastructure.engine.*;
import com.donts.backend.agent.infrastructure.engine.capture.*;
import com.donts.backend.agent.infrastructure.engine.checkpoint.*;
import com.donts.backend.agent.infrastructure.engine.contentedit.*;
import com.donts.backend.agent.infrastructure.engine.mcp.*;
import com.donts.backend.agent.infrastructure.engine.model.*;
import com.donts.backend.agent.infrastructure.engine.observability.AgentTracer;
import com.donts.backend.agent.infrastructure.engine.research.*;
import com.donts.backend.agent.infrastructure.engine.tavily.*;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.*;
import com.donts.backend.knowledge.application.content.*;
import com.donts.backend.knowledge.application.contentdraft.*;
import com.donts.backend.knowledge.application.document.*;
import com.donts.backend.knowledge.application.exchange.markdown.*;
import com.donts.backend.knowledge.infrastructure.content.markdown.*;
import io.agentscope.core.message.*;
import io.agentscope.core.model.*;
import io.agentscope.core.state.InMemoryAgentStateStore;
import io.agentscope.core.tool.*;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Supplier;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.ObjectProvider;
import reactor.core.publisher.Flux;
import reactor.core.scheduler.Schedulers;

class CandidateEngineTest {
  @Test
  void v2ToolLoopUsesReferencesAndRequestsExactApproval() {
    runV2ToolLoop(null);
  }

  @Test
  void systemValidationDenialResumesCheckpointBeforeValidApproval() {
    runV2ToolLoop("stale");
  }

  @Test
  void missingCandidateReferenceIsDeniedBeforeValidApproval() {
    runV2ToolLoop("missing");
  }

  @Test
  void approvalInSameSdkStreamAsSystemCorrectionReturnsTheSpecificProposalBeforeResuming() {
    runV2ToolLoop("mixed");
  }

  @Test
  void confirmedWriteResumesWithFormalReceiptWithoutRepeatingApproval() {
    runV2ToolLoop("receipt");
  }

  @Test
  void cancellationBeforeExecutionCannotCreateCandidateOrApproval() {
    runV2ToolLoop("cancel");
  }

  private static StreamSink noopSink() {
    return new StreamSink() {
      @Override
      public void accept(String text) {}

      @Override
      public void thinking(String text) {}

      @Override
      public void boundary() {}
    };
  }

  private void runV2ToolLoop(String invalidMode) {
    TaskFence fence = mock(TaskFence.class);
    TaskBudgetStore budgets = mock(TaskBudgetStore.class);
    TaskStreamStore streams = mock(TaskStreamStore.class);
    ExecutionHistoryStore history = mock(ExecutionHistoryStore.class);
    TaskMaterialStore materialStore = mock(TaskMaterialStore.class);
    when(fence.fenced(any(), any())).thenAnswer(i -> ((Supplier<?>) i.getArgument(1)).get());
    when(materialStore.materialViews(any())).thenReturn(List.of());
    KnowledgeApi knowledge = mock(KnowledgeApi.class);
    when(knowledge.renderMarkdown(any()))
        .thenReturn(new KnowledgeApi.MarkdownText("两栏", List.of()));
    ApprovalService approvals = mock(ApprovalService.class);
    when(approvals.freezeCreate(any(), any(), any()))
        .thenReturn(ProposalSummary.builder().id("proposal").status("pending").build());
    var store = new DocumentCandidateTest.MemoryStore();
    var drafts =
        new ContentDrafts(
            new MarkdownExchangeService(
                new CommonMarkMarkdownCodec(),
                mock(DocumentService.class),
                mock(ObjectProvider.class)),
            new DocumentAssetValidator(mock(ObjectProvider.class)));
    var candidates =
        new DocumentCandidates(
            store,
            drafts,
            knowledge,
            mock(KnowledgeEditApi.class),
            approvals,
            mock(com.donts.backend.agent.application.content.artifact.DocumentArtifacts.class),
            fence,
            mock(com.donts.backend.agent.application.capability.port.CapabilityStore.class));
    var readTools =
        new DocumentReadTools(candidates, knowledge, fence, Schedulers.immediate(), null);
    var rows = new java.util.HashMap<String, ModelReference>();
    var refStore =
        new com.donts.backend.agent.application.content.port.ModelReferenceStore() {
          public ModelReference insert(ModelReference reference) {
            rows.put(reference.ref(), reference);
            return reference;
          }

          public java.util.Optional<ModelReference> find(String ref) {
            return java.util.Optional.ofNullable(rows.get(ref));
          }
        };
    var references = new ModelReferences(refStore, fence);
    var compiler =
        new com.donts.backend.agent.application.content.artifact.ModelArtifactReferences(
            references,
            mock(com.donts.backend.agent.application.content.artifact.DocumentArtifacts.class));
    var candidateTools =
        new CandidateToolFixtures(
            readTools,
            candidates,
            references,
            fence,
            Schedulers.immediate(),
            compiler,
            mock(com.donts.backend.agent.application.task.CorrectionProgress.class),
            ModelToolCallFixtures.memory());
    var artifactTools = mock(ArtifactTools.class);
    when(artifactTools.toolkit(any(), any(), anySet())).thenReturn(new Toolkit());
    RunLease lease =
        RunLease.builder()
            .ownerId("owner")
            .taskId("task")
            .runId("run")
            .conversationId("conversation")
            .sessionDigest("digest")
            .fencing(1)
            .goalRevision(1)
            .build();
    AtomicInteger rounds = new AtomicInteger();
    String[] refs = new String[2];
    Model model =
        new Model() {
          public String getModelName() {
            return "deterministic-v2";
          }

          public Flux<ChatResponse> stream(
              List<Msg> context, List<ToolSchema> schema, GenerateOptions options) {
            return Flux.defer(
                () -> {
                  int round = rounds.incrementAndGet();
                  if (round == 1) {
                    String systemPrompt =
                        context.stream()
                            .filter(message -> message.getRole() == MsgRole.SYSTEM)
                            .map(Msg::getTextContent)
                            .reduce("", (a, b) -> a + b);
                    assertThat(systemPrompt)
                        .contains(
                            "candidateRef", "verification.complete", "apply_document_candidate")
                        .doesNotContain("candidateId", "expectedVersion");
                    return CandidateHarnessTest.response(
                        "first-v2",
                        "prepare_document_create",
                        CandidateHarnessTest.input(70, 50, null, null));
                  }
                  String result =
                      context.stream()
                          .flatMap(m -> m.getContent().stream())
                          .filter(ToolResultBlock.class::isInstance)
                          .map(ToolResultBlock.class::cast)
                          .flatMap(b -> b.getOutput().stream())
                          .filter(TextBlock.class::isInstance)
                          .map(TextBlock.class::cast)
                          .map(TextBlock::getText)
                          .reduce((a, b) -> b)
                          .orElseThrow();
                  if (round == 4 && "receipt".equals(invalidMode)) {
                    assertThat(JsonUtils.fromJson(result, Map.class).get("status"))
                        .isEqualTo("applied");
                    assertThat(result)
                        .contains("document-receipt", "operation-receipt", "hash-receipt");
                    return Flux.just(
                        ChatResponse.builder()
                            .content(List.of(TextBlock.builder().text("已保存文章").build()))
                            .finishReason("stop")
                            .build());
                  }
                  if (round == 4) {
                    assertThat(result).contains("system_validation");
                    return CandidateHarnessTest.response(
                        "inspect-v2",
                        "inspect_document_candidate",
                        Map.of("candidateRef", refs[1], "view", "native"));
                  }
                  if (round == 5) {
                    assertThat(result).contains("左", "右");
                    return CandidateHarnessTest.response(
                        "ask-v2", "apply_document_candidate", Map.of("candidateRef", refs[1]));
                  }
                  Map<?, ?> parsed = JsonUtils.fromJson(result, Map.class);
                  String ref = (String) parsed.get("candidateRef");
                  assertThat(ref).isNotBlank();
                  if (round == 2) {
                    refs[0] = ref;
                    Map<String, Object> input =
                        new LinkedHashMap<>(CandidateHarnessTest.input(60, 40, null, null));
                    input.put("candidateRef", ref);
                    return CandidateHarnessTest.response(
                        "revise-v2", "revise_document_candidate", input);
                  }
                  assertThat(round).isEqualTo(3);
                  refs[1] = ref;
                  if ("mixed".equals(invalidMode)) {
                    Map<String, Object> staleInput = Map.of("candidateRef", refs[0]);
                    Map<String, Object> readyInput = Map.of("candidateRef", ref);
                    ToolUseBlock stale =
                        ToolUseBlock.builder()
                            .id("invalid-ask")
                            .name("apply_document_candidate")
                            .input(staleInput)
                            .content(JsonUtils.toJson(staleInput))
                            .build();
                    ToolUseBlock ready =
                        ToolUseBlock.builder()
                            .id("ask-v2")
                            .name("apply_document_candidate")
                            .input(readyInput)
                            .content(JsonUtils.toJson(readyInput))
                            .build();
                    return Flux.just(
                        ChatResponse.builder()
                            .content(List.of(stale, ready))
                            .finishReason("tool_calls")
                            .build());
                  }
                  String requested =
                      invalidMode == null || invalidMode.equals("receipt")
                          ? ref
                          : invalidMode.equals("missing") ? UUID.randomUUID().toString() : refs[0];
                  return CandidateHarnessTest.response(
                      invalidMode == null || invalidMode.equals("receipt")
                          ? "ask-v2"
                          : "invalid-ask",
                      "apply_document_candidate",
                      Map.of("candidateRef", requested));
                });
          }
        };
    AgentModelFactory factory = mock(AgentModelFactory.class);
    when(factory.createBound(any(), any())).thenReturn(model);
    PersonalMemoryStore memory = mock(PersonalMemoryStore.class);
    var names = new HashSet<>(AgentToolNames.CORE_NAMES);
    names.removeAll(
        Set.of(
            "prepare_document_artifact",
            "inspect_document_artifact",
            McpTools.LIST,
            McpTools.QUERY,
            McpActionTools.LIST,
            McpActionTools.PREPARE));
    names.add("revise_document_candidate");
    names.add("discard_document_candidate");
    names.add("read_execution_result");
    var asks = new HashSet<>(names);
    asks.retainAll(AgentToolNames.WRITES);
    var snapshot =
        CapabilitySnapshot.builder()
            .schemaVersion(CapabilitySnapshot.CURRENT_SCHEMA_VERSION)
            .taskId("task")
            .admissionGoalRevision(1)
            .toolNames(names)
            .askToolNames(asks)
            .artifactKinds(Set.of())
            .mcpScopes(List.of())
            .skills(List.of())
            .sandboxEnabled(false)
            .executionInputs(
                com.donts.backend.agent.application.sandbox.dto.ExecutionInputs.empty())
            .build();
    RunInput runInput =
        RunInput.builder()
            .lease(lease)
            .goal("写两栏")
            .modelId("fixture-profile")
            .modelVersion("fixture-version")
            .history(HistoryWindow.freeze(List.of()))
            .previousOutput("")
            .policy(
                ExecutionPolicySnapshot.builder()
                    .ownerId("owner")
                    .taskId("task")
                    .budgetEpoch(1)
                    .limits(com.donts.backend.agent.domain.task.model.ExecutionLimits.defaults())
                    .modelId("m")
                    .modelVersion("v")
                    .initialOptions(
                        com.donts.backend.agent.application.model.dto.ModelExecutionOptions
                            .defaults())
                    .build())
            .capabilities(snapshot)
            .build();
    KnowledgeTools reads = mock(KnowledgeTools.class);
    Toolkit core = new Toolkit();
    for (String name : names)
      if (!DocumentTool.NAMES.contains(name)
          && !Set.of(
                  "revise_document_candidate",
                  "discard_document_candidate",
                  "read_execution_result")
              .contains(name))
        core.registerTool(
            new SchemaOnlyTool(
                name, "unrelated", Map.of("type", "object", "properties", Map.of())));
    when(reads.toolkit(any())).thenReturn(core);
    McpTools mcp = mock(McpTools.class);
    when(mcp.toolkit(any())).thenReturn(new Toolkit());
    McpActionTools actions = mock(McpActionTools.class);
    when(actions.toolkit(any())).thenReturn(new Toolkit());
    CaptureTools captures = mock(CaptureTools.class);
    when(captures.toolkit(any())).thenReturn(new Toolkit());
    TavilyTools tavily = mock(TavilyTools.class);
    when(tavily.toolkit(any(), any())).thenReturn(new Toolkit());
    var approvalStore = mock(ApprovalStore.class);
    var stateStore = new InMemoryAgentStateStore();
    when(budgets.remaining(any())).thenReturn(new ExecutionBudgetRemaining(600000, 128));
    var selections = mock(com.donts.backend.agent.application.model.TaskModelSelections.class);
    when(selections.beginRequest(any(), anyString(), anyBoolean()))
        .thenAnswer(
            invocation ->
                com.donts.backend.agent.application.model.dto.ModelRequestBinding.builder()
                    .ownerId("owner")
                    .requestId(invocation.getArgument(1))
                    .model(
                        new com.donts.backend.agent.application.model.dto.ModelView(
                            "m", "model", "v", true, "responses"))
                    .options(
                        com.donts.backend.agent.application.model.dto.ModelExecutionOptions
                            .defaults())
                    .remaining(new ExecutionBudgetRemaining(600000, 128))
                    .dispatchAllowed(true)
                    .build());
    var dispatcher = candidateTools.dispatcher(budgets, history, approvalStore);
    var engine =
        new AgentScopeEngine(
            memory,
            reads,
            mcp,
            actions,
            readTools,
            candidates,
            artifactTools,
            captures,
            tavily,
            new ApprovalResumption(approvalStore),
            stateStore,
            fence,
            budgets,
            streams,
            history,
            materialStore,
            Schedulers.immediate(),
            factory,
            mock(com.donts.backend.agent.infrastructure.engine.sandbox.SandboxExecution.class),
            selections,
            new com.donts.backend.agent.infrastructure.execution.task.AgentModelGate(),
            null,
            new com.donts.backend.agent.infrastructure.engine.context.ResultReadTool(
                mock(com.donts.backend.agent.application.material.ExecutionResults.class),
                Schedulers.immediate()),
            null,
            null,
            dispatcher,
            new AgentScopeToolBridge(dispatcher, Schedulers.immediate()),
            mock(com.donts.backend.agent.infrastructure.engine.context.OutputInputMessages.class),
            null,
            null,
            null,
            AgentTracer.noop());
    if ("cancel".equals(invalidMode)) {
      assertThatThrownBy(
              () ->
                  engine.execute(
                      runInput, noopSink(), () -> false, CurrentEngineFixtures.completeDelivery()))
          .isInstanceOf(java.util.concurrent.CancellationException.class);
      assertThat(rounds).hasValue(0);
      assertThat(store.data).isEmpty();
      verify(approvals, never()).freezeCreate(any(), any(), any());
      verify(approvals, never()).confirm(any(), any(), any(), any());
      return;
    }
    EngineRunResult paused =
        engine.execute(runInput, noopSink(), () -> true, CurrentEngineFixtures.completeDelivery());
    assertThat(paused).isInstanceOf(EngineRunResult.PausedForDecision.class);
    if ("mixed".equals(invalidMode)) {
      assertThat(((EngineRunResult.PausedForDecision) paused).proposalId()).isEqualTo("proposal");
    }
    boolean needsAnotherRound = "missing".equals(invalidMode) || "stale".equals(invalidMode);
    assertThat(rounds).hasValue(needsAnotherRound ? 5 : 3);
    if ("receipt".equals(invalidMode)) {
      var receipt =
          OperationReceipt.builder()
              .action("create")
              .targetId("document-receipt")
              .operationId("operation-receipt")
              .revision(1)
              .resultHash("hash-receipt")
              .changedBlockIds(List.of())
              .build();
      when(approvalStore.resolutions(lease))
          .thenReturn(List.of(new ProposalResolution("ask-v2", 1, "applied", receipt)));
      EngineRunResult outcome =
          engine.execute(
              runInput, noopSink(), () -> true, CurrentEngineFixtures.completeDelivery());
      assertThat(outcome).isInstanceOf(EngineRunResult.Completed.class);
      assertThat(((EngineRunResult.Completed) outcome).candidateAnswer()).isEqualTo("已保存文章");
      assertThat(rounds).hasValue(4);
    } else if (invalidMode != null) {
      assertThat(store.decisions).containsKey("invalid-ask");
    }
    verify(approvals, times(1)).freezeCreate(any(), any(), any());
    verify(approvals, never()).confirm(any(), any(), any(), any());
    var inputHash = ArgumentCaptor.forClass(String.class);
    verify(budgets)
        .reserveTool(
            eq(lease),
            eq("apply_document_candidate"),
            eq("ask-v2"),
            inputHash.capture(),
            eq(true),
            eq(false));
    verify(budgets, times("receipt".equals(invalidMode) ? 1 : 0))
        .reserveTool(
            eq(lease),
            eq("apply_document_candidate"),
            eq("ask-v2"),
            eq(inputHash.getValue()),
            eq(true),
            eq(true));
    verify(mcp, times("receipt".equals(invalidMode) ? 2 : 1)).toolkit(lease);
    verify(actions, times("receipt".equals(invalidMode) ? 2 : 1)).toolkit(lease);
    assertThat(store.data.values())
        .singleElement()
        .satisfies(c -> assertThat(c.state()).isEqualTo(CandidateState.SUBMITTED));
  }
}
