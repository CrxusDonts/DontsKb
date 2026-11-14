package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.approval.ApprovalService;
import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.content.*;
import com.donts.backend.agent.application.content.dto.*;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.domain.task.model.TaskKind;
import com.donts.backend.agent.infrastructure.engine.*;
import com.donts.backend.agent.infrastructure.engine.contentedit.CandidateTools;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.*;
import com.donts.backend.knowledge.application.content.DocumentAssetValidator;
import com.donts.backend.knowledge.application.contentdraft.ContentDrafts;
import com.donts.backend.knowledge.application.document.DocumentService;
import com.donts.backend.knowledge.application.exchange.MarkdownExchangeService;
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
    TaskStore tasks = mock(TaskStore.class);
    when(tasks.fenced(any(), any())).thenAnswer(i -> ((Supplier<?>) i.getArgument(1)).get());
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
            tasks);
    CandidateTools tools = new CandidateTools(candidates, knowledge, tasks, Schedulers.immediate());
    ExecutionLease lease =
        ExecutionLease.builder()
            .ownerId("owner")
            .taskId("task")
            .runId("run")
            .goalRevision(1)
            .kind(TaskKind.AGENT)
            .build();
    Toolkit toolkit = tools.toolkit(lease, () -> true);
    for (String name : AgentToolCatalog.CORE_NAMES)
      if (!toolkit.getToolNames().contains(name))
        toolkit.registerTool(
            new SchemaOnlyTool(
                name, "unrelated", Map.of("type", "object", "properties", Map.of())));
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
      assertThat(failure.getOutput().toString()).contains("UNKNOWN_FIELD", "/unexpected");
      if (i == 1) assertThat(failure.getOutput().toString()).contains("repair_stopped");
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
                    CandidateView failure =
                        JsonUtils.fromJson(results.getLast(), CandidateView.class);
                    return response(
                        "fix",
                        "prepare_document_create",
                        input(60, 40, failure.candidateId(), failure.candidateVersion()));
                  }
                  if (round == 3) {
                    CandidateView ready =
                        JsonUtils.fromJson(results.getLast(), CandidateView.class);
                    assertThat(ready.status()).isEqualTo("ready");
                    assertThat(ready.candidateVersion()).isEqualTo(2);
                    identity[0] = ready.candidateId();
                    identity[1] = ready.digest();
                    return response(
                        "inspect",
                        "inspect_document_candidate",
                        Map.of(
                            "candidateId", identity[0], "candidateVersion", 2, "view", "native"));
                  }
                  assertThat(round).isEqualTo(4);
                  assertThat(results.getLast()).contains("左", "右", "columns");
                  return response(
                      "ask",
                      "request_document_approval",
                      Map.of(
                          "candidateId",
                          identity[0],
                          "candidateVersion",
                          2,
                          "digest",
                          identity[1]));
                });
          }
        };
    var execution =
        new TaskExecutionMiddleware(
            tasks,
            lease,
            () -> true,
            Schedulers.immediate(),
            org.mockito.Mockito.mock(
                com.donts.backend.agent.application.memory.port.PersonalMemoryStore.class));
    try (var harness =
        HarnessFactory.agent(model, new InMemoryAgentStateStore(), toolkit, execution)) {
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
          .satisfies(call -> assertThat(call.getName()).isEqualTo("request_document_approval"));
      assertThat(store.data).hasSize(1);
      assertThat(store.data.values().iterator().next().version()).isEqualTo(2);
      verifyNoInteractions(approvals);
      assertThat(tools.request(lease, asking.getFirst()).proposal().id())
          .isEqualTo("pending-proposal");
    }
  }
}
