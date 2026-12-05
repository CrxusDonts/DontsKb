package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.approval.ApprovalService;
import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.content.*;
import com.donts.backend.agent.application.content.dto.*;
import com.donts.backend.agent.application.execution.port.ExecutionHistoryStore;
import com.donts.backend.agent.application.memory.port.PersonalMemoryStore;
import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.application.task.dto.ExecutionBudgetRemaining;
import com.donts.backend.agent.application.task.dto.ExecutionPolicySnapshot;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskBudgetStore;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.infrastructure.engine.*;
import com.donts.backend.agent.infrastructure.engine.contentedit.DocumentReadTools;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.*;
import com.donts.backend.knowledge.application.content.DocumentAssetValidator;
import com.donts.backend.knowledge.application.contentdraft.ContentDrafts;
import com.donts.backend.knowledge.application.document.DocumentService;
import com.donts.backend.knowledge.application.exchange.markdown.MarkdownExchangeService;
import com.donts.backend.knowledge.infrastructure.content.markdown.CommonMarkMarkdownCodec;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.event.*;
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

class CandidateHarnessTest {
  static Flux<ChatResponse> response(String id, String name, Map<String, Object> input) {
    var call =
        ToolUseBlock.builder()
            .id(id)
            .name(name)
            .input(input)
            .content(JsonUtils.toJson(input))
            .build();
    return Flux.just(
        ChatResponse.builder().content(List.of(call)).finishReason("tool_calls").build());
  }

  static Map<String, Object> input(int left, int right, String candidate, Integer version) {
    var command = DocumentCandidateTest.command(left, right, candidate, version);
    Map<String, Object> result = new LinkedHashMap<>();
    result.put("title", command.title());
    result.put("format", command.format());
    result.put("body", command.body());
    if (candidate != null) {
      result.put("candidateId", candidate);
      result.put("expectedVersion", version);
    }
    return result;
  }

  @Test
  void modelReceivesPreciseErrorCorrectsThenInspectsBeforeItsFirstApprovalRequest() {
    TaskFence fence = mock(TaskFence.class);
    TaskBudgetStore budgets = mock(TaskBudgetStore.class);
    when(fence.fenced(any(), any())).thenAnswer(i -> ((Supplier<?>) i.getArgument(1)).get());
    when(budgets.remaining(any())).thenReturn(new ExecutionBudgetRemaining(600000, 128));
    KnowledgeApi knowledge = mock(KnowledgeApi.class);
    when(knowledge.renderMarkdown(any()))
        .thenReturn(new KnowledgeApi.MarkdownText("两栏", List.of()));
    ApprovalService approvals = mock(ApprovalService.class);
    when(approvals.freezeCreate(any(), any(), any()))
        .thenReturn(ProposalSummary.builder().id("pending-proposal").status("pending").build());
    ContentDrafts drafts =
        new ContentDrafts(
            new MarkdownExchangeService(
                new CommonMarkMarkdownCodec(),
                mock(DocumentService.class),
                mock(ObjectProvider.class)),
            new DocumentAssetValidator(mock(ObjectProvider.class)));
    var store = new DocumentCandidateTest.MemoryStore();
    DocumentCandidates candidates =
        new DocumentCandidates(
            store,
            drafts,
            knowledge,
            mock(KnowledgeEditApi.class),
            approvals,
            mock(com.donts.backend.agent.application.content.artifact.DocumentArtifacts.class),
            fence,
            mock(com.donts.backend.agent.application.capability.port.CapabilityStore.class));
    DocumentReadTools readTools =
        new DocumentReadTools(candidates, knowledge, fence, Schedulers.immediate(), null);
    RunLease lease =
        RunLease.builder()
            .ownerId("owner")
            .taskId("task")
            .conversationId("conv")
            .runId("run")
            .fencing(1)
            .goalRevision(1)
            .build();
    ExecutionPolicySnapshot policy =
        ExecutionPolicySnapshot.builder()
            .ownerId("owner")
            .taskId("task")
            .budgetEpoch(1)
            .limits(com.donts.backend.agent.domain.task.model.ExecutionLimits.defaults())
            .modelId("m")
            .modelVersion("v")
            .initialOptions(
                com.donts.backend.agent.application.model.dto.ModelExecutionOptions.defaults())
            .build();
    var rows = new HashMap<String, ModelReference>();
    var refStore =
        new com.donts.backend.agent.application.content.port.ModelReferenceStore() {
          public ModelReference insert(ModelReference reference) {
            rows.put(reference.ref(), reference);
            return reference;
          }

          public Optional<ModelReference> find(String ref) {
            return Optional.ofNullable(rows.get(ref));
          }
        };
    var references = new ModelReferences(refStore, fence);
    var currentTools =
        new CandidateToolFixtures(
            readTools,
            candidates,
            references,
            fence,
            Schedulers.immediate(),
            new com.donts.backend.agent.application.content.artifact.ModelArtifactReferences(
                references,
                mock(com.donts.backend.agent.application.content.artifact.DocumentArtifacts.class)),
            mock(com.donts.backend.agent.application.task.CorrectionProgress.class),
            ModelToolCallFixtures.memory());
    Toolkit toolkit = currentTools.toolkit(lease, () -> true);
    Set<String> extra = new HashSet<>(AgentToolNames.CORE_NAMES);
    extra.removeAll(
        Set.of(
            "prepare_document_artifact",
            "inspect_document_artifact",
            "list_connection_tools",
            "query_connection",
            "list_connection_actions",
            "prepare_connection_action"));
    extra.add("read_execution_result");
    for (String name : extra) {
      if (!toolkit.getToolNames().contains(name)) {
        toolkit.registerTool(
            new SchemaOnlyTool(
                name, "unrelated", Map.of("type", "object", "properties", Map.of())));
      }
    }
    var asks = new HashSet<>(toolkit.getToolNames());
    asks.retainAll(AgentToolNames.WRITES);
    CapabilitySnapshot snapshot =
        CapabilitySnapshot.builder()
            .schemaVersion(CapabilitySnapshot.CURRENT_SCHEMA_VERSION)
            .taskId("task")
            .admissionGoalRevision(1)
            .toolNames(Set.copyOf(toolkit.getToolNames()))
            .askToolNames(asks)
            .artifactKinds(Set.of())
            .mcpScopes(List.of())
            .skills(List.of())
            .sandboxEnabled(false)
            .executionInputs(ExecutionInputs.empty())
            .build();
    Map<String, Object> unknown =
        Map.of("title", "x", "format", "markdown", "body", "正文", "unexpected", true);
    for (int i = 0; i < 2; i++) {
      var badUse =
          ToolUseBlock.builder()
              .id("invalid-input-" + i)
              .name("prepare_document_create")
              .input(unknown)
              .build();
      var badParams = ToolCallParam.builder().toolUseBlock(badUse).input(unknown).build();
      ToolResultBlock failure =
          toolkit.getTool("prepare_document_create").callAsync(badParams).block();
      assertThat(failure.getOutput().toString()).contains("unexpected_field", "/unexpected");
    }
    AtomicInteger rounds = new AtomicInteger();
    String[] identity = new String[2];
    Model model =
        new Model() {
          public String getModelName() {
            return "deterministic-correction";
          }

          public Flux<ChatResponse> stream(
              List<Msg> context, List<ToolSchema> schemas, GenerateOptions options) {
            return Flux.defer(
                () -> {
                  int round = rounds.incrementAndGet();
                  if (round == 1)
                    return response("bad", "prepare_document_create", input(70, 50, null, null));
                  List<String> results =
                      context.stream()
                          .flatMap(m -> m.getContent().stream())
                          .filter(ToolResultBlock.class::isInstance)
                          .map(ToolResultBlock.class::cast)
                          .flatMap(b -> b.getOutput().stream())
                          .filter(TextBlock.class::isInstance)
                          .map(TextBlock.class::cast)
                          .map(TextBlock::getText)
                          .toList();
                  if (round == 2) {
                    assertThat(results)
                        .anyMatch(
                            s ->
                                s.contains("COLUMN_RATIOS_SUM_INVALID")
                                    && s.contains("/body/content/0/attrs/ratios"));
                    Map<?, ?> failure = JsonUtils.fromJson(results.getLast(), Map.class);
                    Map<String, Object> correction = new LinkedHashMap<>(input(60, 40, null, null));
                    correction.put("candidateRef", failure.get("candidateRef"));
                    return response("fix", "revise_document_candidate", correction);
                  }
                  if (round == 3) {
                    Map<?, ?> ready = JsonUtils.fromJson(results.getLast(), Map.class);
                    assertThat(ready.get("status")).isEqualTo("ready");
                    identity[0] = (String) ready.get("candidateRef");
                    assertThat(identity[0]).isNotBlank();
                    return response(
                        "inspect",
                        "inspect_document_candidate",
                        Map.of("candidateRef", identity[0], "view", "native"));
                  }
                  assertThat(round).isEqualTo(4);
                  assertThat(results.getLast()).contains("左", "右", "columns");
                  return response(
                      "ask", "apply_document_candidate", Map.of("candidateRef", identity[0]));
                });
          }
        };
    var execution =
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
    try (var harness =
        HarnessFactory.agent(model, new InMemoryAgentStateStore(), toolkit, execution, snapshot)) {
      var events =
          harness
              .streamEvents(
                  List.of(Msg.builder().role(MsgRole.USER).textContent("创建两栏文章").build()),
                  RuntimeContext.builder().userId("owner").sessionId("run").build())
              .collectList()
              .block();
      List<ToolUseBlock> asking =
          events.stream()
              .filter(RequireUserConfirmEvent.class::isInstance)
              .map(RequireUserConfirmEvent.class::cast)
              .flatMap(e -> e.getToolCalls().stream())
              .toList();
      assertThat(rounds).hasValue(4);
      assertThat(asking)
          .singleElement()
          .satisfies(call -> assertThat(call.getName()).isEqualTo("apply_document_candidate"));
      assertThat(store.data).hasSize(1);
      assertThat(store.data.values().iterator().next().version()).isEqualTo(2);
      verifyNoInteractions(approvals);
      assertThat(currentTools.dispatch(lease, asking.getFirst()))
          .isInstanceOfSatisfying(
              com.donts.backend.agent.application.execution.dto.ToolOutcome.AwaitingDecision.class,
              decision -> assertThat(decision.proposalId()).isEqualTo("pending-proposal"));
    }
  }
}
