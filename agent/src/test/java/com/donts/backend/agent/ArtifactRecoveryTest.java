package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.content.artifact.*;
import com.donts.backend.agent.application.content.artifact.dto.*;
import com.donts.backend.agent.application.content.artifact.port.*;
import com.donts.backend.agent.application.content.port.DocumentCandidateStore;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.asset.api.*;
import com.donts.backend.common.error.*;
import com.donts.backend.knowledge.api.draft.DraftIssue;
import java.util.*;
import java.util.function.Supplier;
import org.junit.jupiter.api.Test;

class ArtifactRecoveryTest {
  final DocumentArtifactStore store = mock(DocumentArtifactStore.class);
  final TaskStore tasks = mock(TaskStore.class);
  final ArtifactSources sources = mock(ArtifactSources.class);
  final ArtifactRenderer renderer = mock(ArtifactRenderer.class);
  final AssetUploadApi upload = mock(AssetUploadApi.class);
  final Map<String, DocumentArtifact> records = new HashMap<>();
  final ExecutionLease lease =
      ExecutionLease.builder()
          .ownerId("owner")
          .taskId("task")
          .runId("run")
          .goalRevision(1)
          .fencing(1)
          .build();
  final DocumentArtifacts artifacts =
      new DocumentArtifacts(
          store,
          tasks,
          sources,
          renderer,
          ArtifactFixtures.uploads(upload),
          mock(DocumentCandidateStore.class));
  final ArtifactCommand command =
      ArtifactCommand.builder()
          .kind(ArtifactKind.HTML)
          .source("<html><body>source</body></html>")
          .build();

  ArtifactRecoveryTest() {
    when(tasks.fenced(any(), any())).thenAnswer(a -> ((Supplier<?>) a.getArgument(1)).get());
    when(store.call(any(), any())).thenReturn(Optional.empty());
    when(store.find(any(), anyString()))
        .thenAnswer(a -> Optional.ofNullable(records.get(a.getArgument(1))));
    doAnswer(
            a -> {
              DocumentArtifact item = a.getArgument(0);
              records.put(item.id(), item);
              return null;
            })
        .when(store)
        .save(any());
    when(sources.validate(any(), any(), anyBoolean()))
        .thenAnswer(a -> new ValidatedSource(a.getArgument(1), List.of(), List.of()));
    when(upload.uploadOnce(any(), any(), any(), any(), any()))
        .thenThrow(new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE));
  }

  static ArtifactSourceException problem(String code) {
    return new ArtifactSourceException(
        new DraftIssue(code, "/source", "diagnostic", null, Map.of()));
  }

  @Test
  void unknownUploadReservationSurvivesAnEnvironmentFailureDuringRecovery() {
    assertThat(artifacts.prepare(lease, "initial", command).state())
        .isEqualTo(ArtifactState.PREPARING);
    var pending = records.values().iterator().next();
    when(sources.validate(any(), any(), anyBoolean())).thenThrow(problem("RENDERER_UNAVAILABLE"));
    var retry = command.toBuilder().artifactId(pending.id()).expectedVersion(1).build();
    var unavailable = artifacts.prepare(lease, "recover", retry);
    assertThat(unavailable.state()).isEqualTo(ArtifactState.UNAVAILABLE);
    assertThat(unavailable.reservedBytes()).isEqualTo(pending.reservedBytes());
    artifacts.prepare(lease, "recover-again", retry);
    verify(store, times(1)).reserve(any(), anyLong(), anyBoolean());
    verify(store, never()).release(any(), longThat(bytes -> bytes > 0));
  }

  @Test
  void remoteCleanupFailureIsUnavailableAndDoesNotSpendContentCorrection() {
    when(sources.validate(any(), any(), anyBoolean())).thenThrow(problem("RENDER_CLEANUP_PENDING"));
    var unavailable = artifacts.prepare(lease, "initial", command);
    assertThat(unavailable.state()).isEqualTo(ArtifactState.UNAVAILABLE);
    var retry = command.toBuilder().artifactId(unavailable.id()).expectedVersion(1).build();
    assertThat(artifacts.prepare(lease, "retry", retry).state())
        .isEqualTo(ArtifactState.UNAVAILABLE);
  }

  @Test
  void noProgressStopsInvalidArtifactAtItsCurrentVersion() {
    when(sources.validate(any(), any(), anyBoolean())).thenThrow(problem("HTML_STRUCTURE_INVALID"));
    var first = artifacts.prepareV2(lease, "stop-first", command);
    var stopped = artifacts.stopAfterNoProgress(lease, first.id(), first.version());
    assertThat(stopped.state()).isEqualTo(ArtifactState.STOPPED);
    assertThat(records.get(first.id()).state()).isEqualTo(ArtifactState.STOPPED);
    assertThat(stopped.issues()).anyMatch(issue -> issue.code().equals("no_progress"));
  }

  @Test
  void v2UnchangedInvalidSourceRecordsCallWithoutNewVersion() {
    when(sources.validate(any(), any(), anyBoolean())).thenThrow(problem("HTML_STRUCTURE_INVALID"));
    var first = artifacts.prepareV2(lease, "same-first", command);
    var repeated =
        artifacts.prepareV2(
            lease,
            "same-revise",
            command.toBuilder().artifactId(first.id()).expectedVersion(1).build());
    assertThat(repeated.version()).isEqualTo(1);
    verify(store).alias(eq(lease), eq(first.id()), eq(1), eq("same-revise"), anyString());
    verify(store, times(1)).reserveV2(any(), anyLong(), anyBoolean(), anyInt());
  }

  @Test
  void v2AllowsDistinctCorrectionsBeyondLegacyThreeVersions() {
    var policy =
        com.donts.backend.agent.application.task.dto.ExecutionPolicySnapshot.builder()
            .limits(com.donts.backend.agent.domain.task.model.ExecutionLimits.defaults())
            .build();
    var scoped = lease.toBuilder().policy(policy).build();
    when(sources.validate(any(), any(), anyBoolean())).thenThrow(problem("HTML_STRUCTURE_INVALID"));
    var first = artifacts.prepareV2(scoped, "v2-first", command);
    var second =
        artifacts.prepareV2(
            scoped,
            "v2-second",
            command.toBuilder()
                .artifactId(first.id())
                .expectedVersion(1)
                .source("changed-1")
                .build());
    var third =
        artifacts.prepareV2(
            scoped,
            "v2-third",
            command.toBuilder()
                .artifactId(first.id())
                .expectedVersion(2)
                .source("changed-2")
                .build());
    assertThat(second.state()).isEqualTo(ArtifactState.INVALID);
    assertThat(third.version()).isEqualTo(3);
    assertThat(third.state()).isEqualTo(ArtifactState.INVALID);
  }

  @Test
  void stoppedArtifactCannotStartAnotherContentRevision() {
    when(sources.validate(any(), any(), anyBoolean())).thenThrow(problem("HTML_STRUCTURE_INVALID"));
    var invalid = artifacts.prepare(lease, "initial", command);
    var stopped =
        artifacts.prepare(
            lease,
            "repeat",
            command.toBuilder().artifactId(invalid.id()).expectedVersion(1).build());
    assertThat(stopped.state()).isEqualTo(ArtifactState.STOPPED);
    assertThatThrownBy(
            () ->
                artifacts.prepare(
                    lease,
                    "third",
                    command.toBuilder()
                        .artifactId(stopped.id())
                        .expectedVersion(2)
                        .source("changed")
                        .build()))
        .isInstanceOf(BusinessException.class);
    assertThat(records.get(stopped.id()).version()).isEqualTo(2);
  }

  @Test
  void unavailableEnvironmentCannotBeSpentAsAContentCorrection() {
    when(sources.validate(any(), any(), anyBoolean())).thenThrow(problem("RENDERER_UNAVAILABLE"));
    var unavailable = artifacts.prepare(lease, "initial", command);
    assertThatThrownBy(
            () ->
                artifacts.prepare(
                    lease,
                    "change",
                    command.toBuilder()
                        .artifactId(unavailable.id())
                        .expectedVersion(1)
                        .source("changed")
                        .build()))
        .isInstanceOf(BusinessException.class);
    assertThat(records.get(unavailable.id()).version()).isEqualTo(1);
  }
}
