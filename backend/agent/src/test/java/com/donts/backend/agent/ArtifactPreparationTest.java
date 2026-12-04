package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.content.artifact.*;
import com.donts.backend.agent.application.content.artifact.dto.*;
import com.donts.backend.agent.application.content.artifact.port.*;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.infrastructure.content.source.NativeArtifactSources;
import com.donts.backend.asset.api.*;
import java.util.*;
import java.util.function.Supplier;
import org.junit.jupiter.api.Test;

class ArtifactPreparationTest {
  @Test
  void htmlPreparationUploadsStableSourceAndPublishesOnlyAfterFenceThenReplaysWithoutIo() {
    var store = mock(DocumentArtifactStore.class);
    var tasks = mock(TaskFence.class);
    var upload = mock(AssetUploadApi.class);
    var renderer = mock(ArtifactRenderer.class);
    when(tasks.fenced(any(), any())).thenAnswer(a -> ((Supplier<?>) a.getArgument(1)).get());
    var records = new HashMap<String, DocumentArtifact>();
    when(store.find(any(), anyString()))
        .thenAnswer(a -> Optional.ofNullable(records.get(a.getArgument(1))));
    when(store.call(any(), anyString()))
        .thenAnswer(
            a ->
                Optional.ofNullable(
                    records.values().stream()
                        .filter(v -> v.callId().equals(a.getArgument(1)))
                        .findFirst()
                        .orElse(null)));
    doAnswer(
            a -> {
              DocumentArtifact item = a.getArgument(0);
              records.put(item.id(), item);
              return null;
            })
        .when(store)
        .save(any());
    when(upload.uploadOnce(any(), any(), any(), any(), any()))
        .thenAnswer(
            a -> {
              byte[] bytes = a.getArgument(4);
              return new AssetApi.AssetView(
                  "11111111-1111-4111-8111-111111111111",
                  a.getArgument(2),
                  a.getArgument(3),
                  (long) bytes.length,
                  "hash",
                  null);
            });
    var artifacts =
        new DocumentArtifacts(
            store,
            tasks,
            new NativeArtifactSources(),
            renderer,
            ArtifactFixtures.uploads(upload),
            mock(com.donts.backend.agent.application.content.port.DocumentCandidateStore.class));
    var lease =
        RunLease.builder()
            .ownerId("owner")
            .taskId("task")
            .runId("run")
            .goalRevision(1)
            .fencing(1)
            .build();
    var command =
        ArtifactCommand.builder()
            .kind(ArtifactKind.HTML)
            .source("<!doctype html><html><body><h1>作品</h1></body></html>")
            .build();
    var ready = artifacts.prepare(lease, "call", command);
    assertThat(ready.state()).isEqualTo(ArtifactState.READY);
    assertThat(ready.sourceAssetId()).isNotNull();
    assertThat(ready.node()).containsKey("attrs");
    assertThat((Map<String, Object>) ready.node().get("attrs")).containsEntry("caption", null);
    assertThat(com.donts.backend.common.json.JsonUtils.toJson(ready.node()))
        .contains("\"caption\":null");
    assertThat(artifacts.prepare(lease, "call", command)).isEqualTo(ready);
    verify(upload, times(1)).uploadOnce(any(), any(), any(), any(), any());
    verify(renderer, times(0)).render(any(), any(), any());
    assertThatThrownBy(
            () -> artifacts.prepare(lease, "call", command.toBuilder().source("changed").build()))
        .isInstanceOf(com.donts.backend.common.error.BusinessException.class);
  }

  @Test
  void rendererFailureNeverUploadsOrProducesReadyNode() {
    var store = mock(DocumentArtifactStore.class);
    var tasks = mock(TaskFence.class);
    var upload = mock(AssetUploadApi.class);
    var renderer = mock(ArtifactRenderer.class);
    when(tasks.fenced(any(), any())).thenAnswer(a -> ((Supplier<?>) a.getArgument(1)).get());
    when(store.call(any(), any())).thenReturn(Optional.empty());
    when(renderer.render(any(), any(), any()))
        .thenThrow(
            new ArtifactSourceException(
                new com.donts.backend.knowledge.api.draft.DraftIssue(
                    "MERMAID_PARSE_FAILED", "/source", "语法错误", null, Map.of())));
    var artifacts =
        new DocumentArtifacts(
            store,
            tasks,
            new NativeArtifactSources(),
            renderer,
            ArtifactFixtures.uploads(upload),
            mock(com.donts.backend.agent.application.content.port.DocumentCandidateStore.class));
    var lease =
        RunLease.builder().ownerId("o").taskId("t").runId("r").goalRevision(1).fencing(1).build();
    var invalid =
        artifacts.prepare(
            lease,
            "bad",
            ArtifactCommand.builder().kind(ArtifactKind.MERMAID).source("nonsense").build());
    assertThat(invalid.state()).isEqualTo(ArtifactState.INVALID);
    assertThat(invalid.node()).isNull();
    assertThat(invalid.issues().getFirst().code()).isEqualTo("MERMAID_PARSE_FAILED");
    verifyNoInteractions(upload);
  }

  @Test
  void unknownUploadRecoveryReusesSameArtifactVersionAndOriginalUploadKey() {
    var store = mock(DocumentArtifactStore.class);
    var tasks = mock(TaskFence.class);
    var upload = mock(AssetUploadApi.class);
    when(tasks.fenced(any(), any())).thenAnswer(a -> ((Supplier<?>) a.getArgument(1)).get());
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
    var keys = new ArrayList<String>();
    var calls = new java.util.concurrent.atomic.AtomicInteger();
    when(upload.uploadOnce(any(), any(), any(), any(), any()))
        .thenAnswer(
            a -> {
              keys.add(a.getArgument(1));
              if (calls.incrementAndGet() == 1)
                throw new com.donts.backend.common.error.BusinessException(
                    com.donts.backend.common.error.ErrorCode.DEPENDENCY_UNAVAILABLE);
              byte[] bytes = a.getArgument(4);
              return AssetApi.AssetView.builder()
                  .id("11111111-1111-4111-8111-111111111111")
                  .fileName("作品.html")
                  .contentType("text/html")
                  .size((long) bytes.length)
                  .build();
            });
    var artifacts =
        new DocumentArtifacts(
            store,
            tasks,
            new NativeArtifactSources(),
            mock(ArtifactRenderer.class),
            ArtifactFixtures.uploads(upload),
            mock(com.donts.backend.agent.application.content.port.DocumentCandidateStore.class));
    var lease =
        RunLease.builder()
            .ownerId("owner")
            .taskId("task")
            .runId("run")
            .fencing(1)
            .goalRevision(1)
            .build();
    var command =
        ArtifactCommand.builder()
            .kind(ArtifactKind.HTML)
            .source("<html><body>恢复</body></html>")
            .build();
    assertThat(artifacts.prepare(lease, "original", command).state())
        .isEqualTo(ArtifactState.PREPARING);
    var pending = records.values().iterator().next();
    assertThat(pending.state()).isEqualTo(ArtifactState.PREPARING);
    var recovered =
        artifacts.prepare(
            lease.toBuilder().runId("next").fencing(2).build(),
            "recover",
            command.toBuilder().artifactId(pending.id()).expectedVersion(1).build());
    assertThat(recovered.state()).isEqualTo(ArtifactState.READY);
    assertThat(recovered.id()).isEqualTo(pending.id());
    assertThat(recovered.version()).isEqualTo(1);
    assertThat(keys).hasSize(2);
    assertThat(keys.getFirst()).isEqualTo(keys.getLast());
    verify(store, times(1)).reserve(any(), anyLong(), anyBoolean(), anyInt());
  }

  @Test
  void unresolvedArtifactStopsNaturalLanguageCompletionAndRepeatedBadSourceStopsRepair() {
    var store = mock(DocumentArtifactStore.class);
    var tasks = mock(TaskFence.class);
    when(tasks.fenced(any(), any())).thenAnswer(a -> ((Supplier<?>) a.getArgument(1)).get());
    var records = new HashMap<String, DocumentArtifact>();
    when(store.find(any(), anyString()))
        .thenAnswer(a -> Optional.ofNullable(records.get(a.getArgument(1))));
    when(store.call(any(), anyString())).thenReturn(Optional.empty());
    when(store.list(any())).thenAnswer(a -> new ArrayList<>(records.values()));
    doAnswer(
            a -> {
              DocumentArtifact item = a.getArgument(0);
              records.put(item.id(), item);
              return null;
            })
        .when(store)
        .save(any());
    var artifacts =
        new DocumentArtifacts(
            store,
            tasks,
            new NativeArtifactSources(),
            mock(ArtifactRenderer.class),
            ArtifactFixtures.uploads(mock(AssetUploadApi.class)),
            mock(com.donts.backend.agent.application.content.port.DocumentCandidateStore.class));
    var lease =
        RunLease.builder().ownerId("o").taskId("t").runId("r").fencing(1).goalRevision(1).build();
    var command =
        ArtifactCommand.builder().kind(ArtifactKind.HTML).source("<h1>fragment</h1>").build();
    var invalid = artifacts.prepare(lease, "bad", command);
    assertThat(invalid.state()).isEqualTo(ArtifactState.INVALID);
    var delivery =
        new com.donts.backend.agent.application.execution.TaskDelivery(
            mock(com.donts.backend.agent.application.task.port.TaskStore.class),
            mock(com.donts.backend.agent.application.approval.port.ApprovalStore.class),
            mock(com.donts.backend.agent.application.sandbox.port.WorkspaceOutputStore.class),
            mock(com.donts.backend.agent.application.content.port.DocumentCandidateStore.class),
            store,
            mock(com.donts.backend.agent.application.tavily.port.TavilyResearchStore.class),
            mock(com.donts.backend.agent.application.material.port.TaskMaterialStore.class),
            tasks);
    var runInput =
        com.donts.backend.agent.application.task.dto.RunInput.builder()
            .lease(lease)
            .goal("生成网页")
            .build();
    assertThat(delivery.assessProgress(runInput, "完成").verdict())
        .isEqualTo(com.donts.backend.agent.domain.task.model.DeliveryVerdict.NEEDS_WORK);
    var repeated =
        artifacts.prepare(
            lease,
            "bad-again",
            command.toBuilder().artifactId(invalid.id()).expectedVersion(1).build());
    assertThat(repeated.version()).isEqualTo(1);
    assertThat(repeated.state()).isEqualTo(ArtifactState.INVALID);
    var stopped = artifacts.stopAfterNoProgress(lease, invalid.id(), invalid.version());
    assertThat(stopped.state()).isEqualTo(ArtifactState.STOPPED);
  }

  @Test
  void sourceBuildersCannotExposePrivateSource() {
    String secret = "private-source-must-not-log";
    assertThat(ArtifactCommand.builder().kind(ArtifactKind.HTML).source(secret).toString())
        .doesNotContain(secret);
    assertThat(DocumentArtifact.builder().node(Map.of("text", secret)).toString())
        .doesNotContain(secret);
  }

  @Test
  void artifactCorrectionConsumesTheSameGoalRepairBudgetAsDocumentCandidates() {
    var store = mock(DocumentArtifactStore.class);
    var tasks = mock(TaskFence.class);
    when(tasks.fenced(any(), any())).thenAnswer(a -> ((Supplier<?>) a.getArgument(1)).get());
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
    var repairs =
        mock(com.donts.backend.agent.application.content.port.DocumentCandidateStore.class);
    doThrow(
            new com.donts.backend.common.error.BusinessException(
                com.donts.backend.common.error.ErrorCode.AGENT_BUDGET_EXHAUSTED))
        .when(repairs)
        .reserveRepair(any(), anyInt());
    var uploads = mock(AssetUploadApi.class);
    var artifacts =
        new DocumentArtifacts(
            store,
            tasks,
            new NativeArtifactSources(),
            mock(ArtifactRenderer.class),
            ArtifactFixtures.uploads(uploads),
            repairs);
    var lease =
        RunLease.builder().ownerId("o").taskId("t").runId("r").fencing(1).goalRevision(1).build();
    var invalid =
        artifacts.prepare(
            lease,
            "bad",
            ArtifactCommand.builder().kind(ArtifactKind.HTML).source("<h1>fragment</h1>").build());
    assertThatThrownBy(
            () ->
                artifacts.prepare(
                    lease,
                    "fix",
                    ArtifactCommand.builder()
                        .kind(ArtifactKind.HTML)
                        .source("<html><body>corrected</body></html>")
                        .artifactId(invalid.id())
                        .expectedVersion(1)
                        .build()))
        .isInstanceOf(com.donts.backend.common.error.BusinessException.class);
    assertThat(records.get(invalid.id()).version()).isEqualTo(1);
    verify(repairs).reserveRepair(lease, 6);
    verifyNoInteractions(uploads);
  }
}
