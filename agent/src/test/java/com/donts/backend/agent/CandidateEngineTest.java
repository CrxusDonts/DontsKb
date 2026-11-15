package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.approval.*;
import com.donts.backend.agent.application.approval.dto.*;
import com.donts.backend.agent.application.approval.port.*;
import com.donts.backend.agent.application.content.*;
import com.donts.backend.agent.application.content.dto.*;
import com.donts.backend.agent.application.conversation.dto.*;
import com.donts.backend.agent.application.memory.port.*;
import com.donts.backend.agent.application.task.dto.*;
import com.donts.backend.agent.application.task.port.*;
import com.donts.backend.agent.domain.task.model.HistoryWindow;
import com.donts.backend.agent.domain.task.model.TaskKind;
import com.donts.backend.agent.infrastructure.engine.*;
import com.donts.backend.agent.infrastructure.engine.capture.*;
import com.donts.backend.agent.infrastructure.engine.checkpoint.*;
import com.donts.backend.agent.infrastructure.engine.completion.*;
import com.donts.backend.agent.infrastructure.engine.contentedit.*;
import com.donts.backend.agent.infrastructure.engine.mcp.*;
import com.donts.backend.agent.infrastructure.engine.model.*;
import com.donts.backend.agent.infrastructure.engine.research.*;
import com.donts.backend.agent.infrastructure.engine.tavily.*;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.*;
import com.donts.backend.knowledge.application.content.*;
import com.donts.backend.knowledge.application.contentdraft.*;
import com.donts.backend.knowledge.application.document.*;
import com.donts.backend.knowledge.application.exchange.*;
import com.donts.backend.knowledge.infrastructure.content.markdown.*;
import io.agentscope.core.message.*;
import io.agentscope.core.model.*;
import io.agentscope.core.state.InMemoryAgentStateStore;
import io.agentscope.core.tool.*;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Supplier;
import org.junit.jupiter.api.Test;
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
  void confirmedWriteResumesWithFormalReceiptWithoutRepeatingApproval() {
    runV2ToolLoop("receipt");
  }

  @Test
  void cancellationBeforeExecutionCannotCreateCandidateOrApproval() {
    runV2ToolLoop("cancel");
  }

  private void runV2ToolLoop(String invalidMode) {
    TaskStore tasks = mock(TaskStore.class);
    when(tasks.fenced(any(), any())).thenAnswer(i -> ((Supplier<?>) i.getArgument(1)).get());
    TaskView task = TaskView.builder().id("task").kind("agent").materials(List.of()).build();
    when(tasks.snapshot("owner", "conversation"))
        .thenReturn(new ConversationSnapshot(null, List.of(task), 0));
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
            tasks);
    var legacy = new CandidateTools(candidates, knowledge, tasks, Schedulers.immediate());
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
    var references = new ModelReferences(refStore, tasks);
    var compiler =
        new com.donts.backend.agent.application.content.artifact.ModelArtifactReferences(
            references,
            mock(com.donts.backend.agent.application.content.artifact.DocumentArtifacts.class));
    var v2 =
        new CandidateToolsV2(
            legacy,
            candidates,
            references,
            tasks,
            Schedulers.immediate(),
            compiler,
            mock(com.donts.backend.agent.application.task.CorrectionProgress.class),
            ModelToolCallFixtures.memory());
    var artifactV2 = mock(ArtifactToolsV2.class);
    when(artifactV2.toolkit(any(), any(), anySet())).thenReturn(new Toolkit());
    AgentModelProperties properties = new AgentModelProperties();
    ExecutionLease lease =
        ExecutionLease.builder()
            .ownerId("owner")
            .taskId("task")
            .runId("run")
            .conversationId("conversation")
            .sessionDigest("digest")
            .fencing(1)
            .goal("写两栏")
            .goalRevision(1)
            .modelId("fixture-profile")
            .modelVersion("fixture-version")
            .history(HistoryWindow.freeze(List.of()))
            .kind(TaskKind.AGENT)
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
                        .contains("candidateRef", "artifactRef", "verification.complete")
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
    when(factory.createBound(any())).thenReturn(model);
    PersonalMemoryStore memory = mock(PersonalMemoryStore.class);
    when(memory.context("owner")).thenReturn("");
    var names = new HashSet<>(AgentToolCatalog.CORE_NAMES);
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
    asks.retainAll(AgentToolCatalog.WRITES);
    var snapshot =
        CapabilitySnapshot.builder()
            .schemaVersion(1)
            .toolContractVersion(2)
            .taskId("task")
            .admissionGoalRevision(1)
            .kind(TaskKind.AGENT)
            .toolNames(names)
            .askToolNames(asks)
            .artifactKinds(Set.of())
            .mcpScopes(List.of())
            .skills(List.of())
            .sandboxEnabled(false)
            .executionInputs(
                com.donts.backend.agent.application.sandbox.dto.ExecutionInputs.empty())
            .build();
    var caps = mock(com.donts.backend.agent.application.capability.port.CapabilityStore.class);
    when(caps.find("owner", "task")).thenReturn(Optional.of(snapshot));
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
    when(mcp.toolkitV2(any())).thenReturn(new Toolkit());
    McpActionTools actions = mock(McpActionTools.class);
    when(actions.toolkitV2(any())).thenReturn(new Toolkit());
    CaptureTools captures = mock(CaptureTools.class);
    when(captures.toolkit(any())).thenReturn(new Toolkit());
    TavilyTools tavily = mock(TavilyTools.class);
    when(tavily.toolkit(any(), any())).thenReturn(new Toolkit());
    var approvalStore = mock(ApprovalStore.class);
    var stateStore = new InMemoryAgentStateStore();
    var engine =
        new AgentScopeEngine(
            properties,
            memory,
            reads,
            mcp,
            actions,
            mock(EditTools.class),
            legacy,
            ArtifactFixtures.tools(),
            captures,
            tavily,
            new ApprovalResumption(approvalStore),
            mock(CompletionReviewer.class),
            stateStore,
            tasks,
            Schedulers.immediate(),
            factory,
            mock(com.donts.backend.agent.infrastructure.engine.sandbox.SandboxExecution.class),
            caps,
            v2,
            artifactV2);
    when(tasks.remaining(any())).thenReturn(new ExecutionBudgetRemaining(600000, 128));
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
    engine.setModelSelections(selections);
    engine.setModelGate(new com.donts.backend.agent.infrastructure.execution.task.AgentModelGate());
    engine.setResultReadTool(
        new com.donts.backend.agent.infrastructure.engine.context.ResultReadTool(
            mock(com.donts.backend.agent.application.material.ExecutionResults.class),
            Schedulers.immediate()));
    if ("cancel".equals(invalidMode)) {
      assertThatThrownBy(() -> engine.execute(lease, t -> {}, () -> false))
          .isInstanceOf(java.util.concurrent.CancellationException.class);
      assertThat(rounds).hasValue(0);
      assertThat(store.data).isEmpty();
      verify(approvals, never()).freezeCreate(any(), any(), any());
      verify(approvals, never()).confirm(any(), any(), any(), any());
      return;
    }
    assertThatThrownBy(() -> engine.execute(lease, t -> {}, () -> true))
        .isInstanceOf(ApprovalRequiredException.class);
    assertThat(rounds).hasValue(invalidMode == null || "receipt".equals(invalidMode) ? 3 : 5);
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
      var outcome = engine.execute(lease, t -> {}, () -> true);
      assertThat(outcome.answer()).isEqualTo("已保存文章");
      assertThat(rounds).hasValue(4);
    } else if (invalidMode != null) assertThat(store.decisions).containsKey("invalid-ask");
    verify(approvals, times(1)).freezeCreate(any(), any(), any());
    verify(approvals, never()).confirm(any(), any(), any(), any());
    verify(mcp, times("receipt".equals(invalidMode) ? 2 : 1)).toolkitV2(lease);
    verify(actions, times("receipt".equals(invalidMode) ? 2 : 1)).toolkitV2(lease);
    assertThat(store.data.values())
        .singleElement()
        .satisfies(c -> assertThat(c.state()).isEqualTo(CandidateState.SUBMITTED));
  }
}
