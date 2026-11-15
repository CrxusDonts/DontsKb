package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.content.artifact.*;
import com.donts.backend.agent.application.content.artifact.dto.*;
import com.donts.backend.agent.application.content.artifact.port.*;
import com.donts.backend.agent.application.material.*;
import com.donts.backend.agent.application.task.dto.*;
import com.donts.backend.agent.application.task.port.*;
import com.donts.backend.agent.domain.task.model.TaskKind;
import com.donts.backend.agent.infrastructure.content.source.*;
import com.donts.backend.agent.infrastructure.engine.*;
import com.donts.backend.agent.infrastructure.engine.contentedit.*;
import com.donts.backend.asset.api.*;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.message.*;
import io.agentscope.core.model.*;
import io.agentscope.core.state.InMemoryAgentStateStore;
import io.agentscope.core.tool.*;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Supplier;
import org.junit.jupiter.api.Test;
import reactor.core.publisher.Flux;
import reactor.core.scheduler.Schedulers;

class ArtifactHarnessTest {
  @Test
  void actualFrameworkReceivesInvalidSourceThenCorrectsSameArtifactBeforeAnyDocumentApproval() {
    var tasks = mock(TaskStore.class);
    when(tasks.fenced(any(), any())).thenAnswer(a -> ((Supplier<?>) a.getArgument(1)).get());
    var store = mock(DocumentArtifactStore.class);
    var records = new HashMap<String, DocumentArtifact>();
    when(store.find(any(), anyString()))
        .thenAnswer(a -> Optional.ofNullable(records.get(a.getArgument(1))));
    when(store.call(any(), anyString())).thenReturn(Optional.empty());
    doAnswer(
            a -> {
              DocumentArtifact item = a.getArgument(0);
              records.put(item.id(), item);
              return null;
            })
        .when(store)
        .save(any());
    var uploads = mock(AssetUploadApi.class);
    when(uploads.uploadOnce(any(), any(), any(), any(), any()))
        .thenAnswer(
            a ->
                AssetApi.AssetView.builder()
                    .id("11111111-1111-4111-8111-111111111111")
                    .fileName("作品.html")
                    .contentType("text/html")
                    .size((long) ((byte[]) a.getArgument(4)).length)
                    .build());
    var artifacts =
        new DocumentArtifacts(
            store,
            tasks,
            new NativeArtifactSources(),
            mock(ArtifactRenderer.class),
            ArtifactFixtures.uploads(uploads),
            mock(com.donts.backend.agent.application.content.port.DocumentCandidateStore.class));
    var tools =
        new ArtifactTools(
            artifacts,
            mock(BlockSources.class),
            mock(MaterialContentReader.class),
            tasks,
            Schedulers.immediate(),
            mock(com.donts.backend.agent.infrastructure.engine.contentedit.ArtifactVisuals.class));
    var lease =
        ExecutionLease.builder()
            .ownerId("owner")
            .taskId("task")
            .runId("run")
            .fencing(1)
            .goalRevision(1)
            .kind(TaskKind.AGENT)
            .policy(
                com.donts.backend.agent.application.task.dto.ExecutionPolicySnapshot.builder()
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
    var toolkit =
        new com.donts.backend.agent.infrastructure.engine.contentedit.ArtifactToolsV2(
                tools,
                references(tasks),
                artifacts,
                Schedulers.immediate(),
                mock(com.donts.backend.agent.application.task.CorrectionProgress.class),
                ModelToolCallFixtures.memory())
            .toolkit(lease, () -> true, Set.of("html", "mermaid", "drawio"));
    for (String name : AgentToolCatalog.CORE_NAMES) {
      if (!toolkit.getToolNames().contains(name))
        toolkit.registerTool(
            new SchemaOnlyTool(
                name, "unrelated", Map.of("type", "object", "properties", Map.of())));
    }
    var rounds = new AtomicInteger();
    Model model =
        new Model() {
          public String getModelName() {
            return "deterministic-artifact";
          }

          public Flux<ChatResponse> stream(
              List<Msg> context, List<ToolSchema> schemas, GenerateOptions options) {
            int round = rounds.incrementAndGet();
            if (round == 1)
              return CandidateHarnessTest.response(
                  "invalid",
                  "prepare_document_artifact",
                  Map.of("kind", "html", "source", "<h1>fragment</h1>"));
            var results =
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
              assertThat(results.getLast()).contains("HTML_DOCUMENT_REQUIRED");
              assertThat(records.values())
                  .allSatisfy(a -> assertThat(a.state()).isEqualTo(ArtifactState.INVALID));
              verifyNoInteractions(uploads);
              Map<?, ?> failure = JsonUtils.fromJson(results.getLast(), Map.class);
              return CandidateHarnessTest.response(
                  "correct",
                  "revise_document_artifact",
                  Map.of(
                      "source",
                      "<!doctype html><html><body><h1>完整作品</h1></body></html>",
                      "artifactRef",
                      failure.get("artifactRef")));
            }
            if (round == 3) {
              assertThat(results.getLast()).contains("\"status\":\"ready\"", "HTML_STRUCTURE_ONLY");
              return CandidateHarnessTest.response(
                  "inspect",
                  "inspect_document_artifact",
                  Map.of(
                      "artifactRef",
                      JsonUtils.fromJson(results.getLast(), Map.class).get("artifactRef")));
            }
            assertThat(round).isEqualTo(4);
            return Flux.just(
                ChatResponse.builder()
                    .content(List.of(TextBlock.builder().text("作品已准备，尚未保存文章").build()))
                    .build());
          }
        };
    when(tasks.remaining(lease)).thenReturn(new ExecutionBudgetRemaining(600000, 128));
    var execution =
        new TaskExecutionMiddleware(
            tasks,
            lease,
            () -> true,
            Schedulers.immediate(),
            org.mockito.Mockito.mock(
                com.donts.backend.agent.application.memory.port.PersonalMemoryStore.class));
    try (var harness =
        HarnessFactory.agent(
            model,
            new InMemoryAgentStateStore(),
            toolkit,
            execution,
            Set.copyOf(toolkit.getToolNames()),
            AgentToolCatalog.WRITES)) {
      var events =
          harness
              .streamEvents(
                  List.of(Msg.builder().role(MsgRole.USER).textContent("准备作品").build()),
                  RuntimeContext.builder().userId("owner").sessionId("run").build())
              .collectList()
              .block();
      assertThat(events)
          .noneMatch(io.agentscope.core.event.RequireUserConfirmEvent.class::isInstance);
      assertThat(rounds).hasValue(4);
      assertThat(records.values())
          .singleElement()
          .satisfies(
              a -> {
                assertThat(a.version()).isEqualTo(2);
                assertThat(a.state()).isEqualTo(ArtifactState.READY);
              });
    }
  }

  @Test
  void actualHarnessRecoversUnknownUploadUsingReturnedArtifactIdentityAndSameVersion() {
    var tasks = mock(TaskStore.class);
    when(tasks.fenced(any(), any())).thenAnswer(a -> ((Supplier<?>) a.getArgument(1)).get());
    var store = mock(DocumentArtifactStore.class);
    var records = new HashMap<String, DocumentArtifact>();
    when(store.find(any(), anyString()))
        .thenAnswer(a -> Optional.ofNullable(records.get(a.getArgument(1))));
    when(store.call(any(), anyString())).thenReturn(Optional.empty());
    doAnswer(
            a -> {
              DocumentArtifact item = a.getArgument(0);
              records.put(item.id(), item);
              return null;
            })
        .when(store)
        .save(any());
    var uploads = mock(AssetUploadApi.class);
    when(uploads.uploadOnce(any(), any(), any(), any(), any()))
        .thenAnswer(
            a ->
                AssetApi.AssetView.builder()
                    .id("11111111-1111-4111-8111-111111111111")
                    .fileName("作品.html")
                    .contentType("text/html")
                    .size((long) ((byte[]) a.getArgument(4)).length)
                    .build());
    var artifacts =
        new DocumentArtifacts(
            store,
            tasks,
            new NativeArtifactSources(),
            mock(ArtifactRenderer.class),
            ArtifactFixtures.uploads(uploads),
            mock(com.donts.backend.agent.application.content.port.DocumentCandidateStore.class));
    var tools =
        new ArtifactTools(
            artifacts,
            mock(BlockSources.class),
            mock(MaterialContentReader.class),
            tasks,
            Schedulers.immediate(),
            mock(com.donts.backend.agent.infrastructure.engine.contentedit.ArtifactVisuals.class));
    var lease =
        ExecutionLease.builder()
            .ownerId("owner")
            .taskId("task")
            .runId("run")
            .fencing(1)
            .goalRevision(1)
            .kind(TaskKind.AGENT)
            .policy(
                com.donts.backend.agent.application.task.dto.ExecutionPolicySnapshot.builder()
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
    var toolkit =
        new com.donts.backend.agent.infrastructure.engine.contentedit.ArtifactToolsV2(
                tools,
                references(tasks),
                artifacts,
                Schedulers.immediate(),
                mock(com.donts.backend.agent.application.task.CorrectionProgress.class),
                ModelToolCallFixtures.memory())
            .toolkit(lease, () -> true, Set.of("html", "mermaid", "drawio"));
    for (String name : AgentToolCatalog.CORE_NAMES) {
      if (!toolkit.getToolNames().contains(name))
        toolkit.registerTool(
            new SchemaOnlyTool(
                name, "unrelated", Map.of("type", "object", "properties", Map.of())));
    }

    var keys = new ArrayList<String>();
    var attempts = new AtomicInteger();
    doAnswer(
            a -> {
              keys.add(a.getArgument(1));
              if (attempts.incrementAndGet() == 1)
                throw new com.donts.backend.common.error.BusinessException(
                    com.donts.backend.common.error.ErrorCode.DEPENDENCY_UNAVAILABLE);
              return AssetApi.AssetView.builder()
                  .id("11111111-1111-4111-8111-111111111111")
                  .fileName("作品.html")
                  .contentType("text/html")
                  .size((long) ((byte[]) a.getArgument(4)).length)
                  .build();
            })
        .when(uploads)
        .uploadOnce(any(), any(), any(), any(), any());
    var rounds = new AtomicInteger();
    Model model =
        new Model() {
          public String getModelName() {
            return "deterministic-upload-recovery";
          }

          public Flux<ChatResponse> stream(
              List<Msg> context, List<ToolSchema> schemas, GenerateOptions options) {
            int round = rounds.incrementAndGet();
            String source = "<html><body>原作品</body></html>";
            if (round == 1)
              return CandidateHarnessTest.response(
                  "upload", "prepare_document_artifact", Map.of("kind", "html", "source", source));
            var result =
                context.stream()
                    .flatMap(m -> m.getContent().stream())
                    .filter(ToolResultBlock.class::isInstance)
                    .map(ToolResultBlock.class::cast)
                    .flatMap(b -> b.getOutput().stream())
                    .filter(TextBlock.class::isInstance)
                    .map(TextBlock.class::cast)
                    .map(TextBlock::getText)
                    .toList()
                    .getLast();
            Map<String, Object> report = JsonUtils.fromJson(result, Map.class);
            if (round == 2) {
              assertThat(report).containsEntry("status", "preparing");
              assertThat(result).contains("UPLOAD_RESULT_UNVERIFIED");
              assertThat(report.get("artifactRef")).isNotNull();
              return CandidateHarnessTest.response(
                  "recover",
                  "revise_document_artifact",
                  Map.of("source", source, "artifactRef", report.get("artifactRef")));
            }
            assertThat(report)
                .containsEntry("status", "ready")
                .containsKey("artifactRef")
                .doesNotContainKeys("artifactId", "artifactVersion");
            return Flux.just(
                ChatResponse.builder()
                    .content(List.of(TextBlock.builder().text("仅准备，尚未正式保存").build()))
                    .build());
          }
        };
    when(tasks.remaining(lease)).thenReturn(new ExecutionBudgetRemaining(600000, 128));
    var execution =
        new TaskExecutionMiddleware(
            tasks,
            lease,
            () -> true,
            Schedulers.immediate(),
            org.mockito.Mockito.mock(
                com.donts.backend.agent.application.memory.port.PersonalMemoryStore.class));
    try (var harness =
        HarnessFactory.agent(
            model,
            new InMemoryAgentStateStore(),
            toolkit,
            execution,
            Set.copyOf(toolkit.getToolNames()),
            AgentToolCatalog.WRITES)) {
      harness
          .streamEvents(
              List.of(Msg.builder().role(MsgRole.USER).textContent("准备作品").build()),
              RuntimeContext.builder().userId("owner").sessionId("run").build())
          .collectList()
          .block();
    }
    assertThat(rounds).hasValue(3);
    assertThat(keys).hasSize(2);
    assertThat(keys.getFirst()).isEqualTo(keys.getLast());
    assertThat(records).hasSize(1);
    verify(store, times(1)).reserveV2(any(), anyLong(), anyBoolean(), anyInt());
    assertThat(records.values())
        .singleElement()
        .satisfies(value -> assertThat(value.version()).isEqualTo(1));
  }

  private static com.donts.backend.agent.application.content.ModelReferences references(
      TaskStore tasks) {
    var rows =
        new java.util.HashMap<
            String, com.donts.backend.agent.application.content.dto.ModelReference>();
    var store =
        new com.donts.backend.agent.application.content.port.ModelReferenceStore() {
          public com.donts.backend.agent.application.content.dto.ModelReference insert(
              com.donts.backend.agent.application.content.dto.ModelReference value) {
            rows.put(value.ref(), value);
            return value;
          }

          public java.util.Optional<com.donts.backend.agent.application.content.dto.ModelReference>
              find(String ref) {
            return java.util.Optional.ofNullable(rows.get(ref));
          }
        };
    return new com.donts.backend.agent.application.content.ModelReferences(store, tasks);
  }
}
