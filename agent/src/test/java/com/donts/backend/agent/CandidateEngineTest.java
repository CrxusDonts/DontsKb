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
  void systemValidationDenialResumesTheNativeCheckpointThenCreatesOnlyTheValidApproval() {
    runValidationRecovery(false);
  }

  @Test
  void aMissingCandidateIdIsRecoveredAsSystemValidationWithoutTerminatingTheTask() {
    runValidationRecovery(true);
  }

  private void runValidationRecovery(boolean missing) {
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
    var tools = new CandidateTools(candidates, knowledge, tasks, Schedulers.immediate());
    AgentModelProperties properties = new AgentModelProperties();
    properties.setEnabled(true);
    properties.setBaseUrl("https://example.invalid/v1");
    properties.setApiKey("fixture-only");
    properties.setModelName("deterministic");
    ExecutionLease lease =
        ExecutionLease.builder()
            .ownerId("owner")
            .taskId("task")
            .runId("run")
            .conversationId("conversation")
            .sessionDigest("digest")
            .fencing(1)
            .goal("写两栏文章")
            .goalRevision(1)
            .modelId(properties.binding().id())
            .modelVersion(properties.binding().version())
            .history(HistoryWindow.freeze(List.of()))
            .kind(TaskKind.AGENT)
            .previousOutput("")
            .build();
    AtomicInteger rounds = new AtomicInteger();
    String[] ids = new String[2];
    Model model =
        new Model() {
          public String getModelName() {
            return "deterministic";
          }

          public Flux<ChatResponse> stream(
              List<Msg> context, List<ToolSchema> schema, GenerateOptions options) {
            return Flux.defer(
                () -> {
                  int n = rounds.incrementAndGet();
                  if (n == 1)
                    return CandidateHarnessTest.response(
                        "bad",
                        "prepare_document_create",
                        CandidateHarnessTest.input(70, 50, null, null));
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
                  if (n == 2) {
                    CandidateView v = JsonUtils.fromJson(result, CandidateView.class);
                    assertThat(v.status()).isEqualTo("needs_correction");
                    return CandidateHarnessTest.response(
                        "fix",
                        "prepare_document_create",
                        CandidateHarnessTest.input(60, 40, v.candidateId(), 1));
                  }
                  if (n == 3) {
                    CandidateView v = JsonUtils.fromJson(result, CandidateView.class);
                    ids[0] = v.candidateId();
                    ids[1] = v.digest();
                    return CandidateHarnessTest.response(
                        "invalid-ask",
                        "request_document_approval",
                        Map.of(
                            "candidateId",
                            missing ? "ffffffff-ffff-4fff-8fff-ffffffffffff" : ids[0],
                            "candidateVersion",
                            1,
                            "digest",
                            "wrong"));
                  }
                  if (n == 4) {
                    assertThat(result)
                        .contains(
                            missing ? "CANDIDATE_NOT_FOUND" : "CANDIDATE_NOT_READY",
                            "system_validation");
                    return CandidateHarnessTest.response(
                        "inspect",
                        "inspect_document_candidate",
                        Map.of("candidateId", ids[0], "candidateVersion", 2, "view", "native"));
                  }
                  assertThat(n).isEqualTo(5);
                  assertThat(result).contains("左", "右");
                  return CandidateHarnessTest.response(
                      "ask",
                      "request_document_approval",
                      Map.of("candidateId", ids[0], "candidateVersion", 2, "digest", ids[1]));
                });
          }
        };
    AgentModelFactory factory = mock(AgentModelFactory.class);
    when(factory.create(any())).thenReturn(model);
    PersonalMemoryStore memory = mock(PersonalMemoryStore.class);
    when(memory.context("owner")).thenReturn("");
    KnowledgeTools reads = mock(KnowledgeTools.class);
    Toolkit core = new Toolkit();
    for (String name : AgentToolCatalog.CORE_NAMES)
      if (!DocumentTool.NAMES.contains(name))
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
    ApprovalResumption resumption = new ApprovalResumption(mock(ApprovalStore.class));
    var engine =
        new AgentScopeEngine(
            properties,
            memory,
            reads,
            mcp,
            actions,
            mock(EditTools.class),
            tools,
            ArtifactFixtures.tools(),
            captures,
            tavily,
            resumption,
            mock(CompletionReviewer.class),
            new InMemoryAgentStateStore(),
            tasks,
            Schedulers.immediate(),
            factory,
            mock(com.donts.backend.agent.infrastructure.engine.sandbox.SandboxExecution.class));
    assertThatThrownBy(() -> engine.execute(lease, t -> {}, () -> true))
        .isInstanceOf(ApprovalRequiredException.class);
    assertThat(rounds).hasValue(5);
    assertThat(store.decisions).containsKey("invalid-ask");
    assertThat(store.data.values())
        .singleElement()
        .satisfies(c -> assertThat(c.state()).isEqualTo(CandidateState.SUBMITTED));
  }
}
