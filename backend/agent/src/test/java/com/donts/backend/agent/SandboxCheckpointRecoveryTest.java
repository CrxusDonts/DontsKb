package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.execution.port.ExecutionHistoryStore;
import com.donts.backend.agent.application.sandbox.WorkspaceCheckpoints;
import com.donts.backend.agent.application.sandbox.dto.*;
import com.donts.backend.agent.application.sandbox.port.*;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.asset.api.*;
import com.donts.backend.common.error.*;
import java.time.*;
import java.util.*;
import java.util.concurrent.atomic.*;
import java.util.function.Supplier;
import org.junit.jupiter.api.Test;

class SandboxCheckpointRecoveryTest {
  @Test
  void oneUnavailableCheckpointCannotStarveAnotherExpiration() {
    var store = mock(CheckpointStore.class);
    when(store.claimExpiration(any())).thenReturn(true);
    var assets = mock(AssetMaintenanceApi.class);
    var first =
        CheckpointView.builder()
            .id("first")
            .ownerId("owner")
            .taskId("task1")
            .state("saved")
            .temporaryObjectId("tmp1")
            .expiresAt(Instant.EPOCH)
            .build();
    var second = first.toBuilder().id("second").taskId("task2").temporaryObjectId("tmp2").build();
    when(store.expired()).thenReturn(List.of(first, second));
    doThrow(new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE))
        .when(assets)
        .expireTemporary(eq("owner"), any(), eq("tmp1"));
    var service =
        new WorkspaceCheckpoints(
            mock(TaskFence.class),
            mock(ExecutionHistoryStore.class),
            mock(SandboxStore.class),
            store,
            SandboxFixtures.provider(AssetMaintenanceApi.class, assets),
            mock(WorkspaceArchives.class),
            Clock.systemUTC(),
            mock(com.donts.backend.agent.application.sandbox.port.SandboxCommandStore.class));
    assertThatCode(service::expireDue).doesNotThrowAnyException();
    verify(assets).expireTemporary(eq("owner"), any(), eq("tmp2"));
    verify(store).save(argThat(v -> v.id().equals("second") && v.state().equals("expired")));
  }

  @Test
  void uploadSuccessAfterFenceLossCannotAdvertiseResumableCheckpoint() {
    var tasks = mock(TaskFence.class);
    var sandboxes = mock(SandboxStore.class);
    var store = mock(CheckpointStore.class);
    var assets = mock(AssetMaintenanceApi.class);
    var archives = mock(WorkspaceArchives.class);
    var valid = new AtomicBoolean(true);
    when(tasks.fenced(any(), any()))
        .thenAnswer(
            c -> {
              if (!valid.get()) {
                throw new BusinessException(ErrorCode.AGENT_LEASE_LOST);
              }
              return ((Supplier<?>) c.getArgument(1)).get();
            });
    var saved = new AtomicReference<CheckpointView>();
    doAnswer(
            c -> {
              saved.set(c.getArgument(0));
              return null;
            })
        .when(store)
        .insert(any());
    doAnswer(
            c -> {
              saved.set(c.getArgument(0));
              return null;
            })
        .when(store)
        .save(any());
    when(store.find(any(), any())).thenAnswer(c -> Optional.ofNullable(saved.get()));
    var lease =
        RunLease.builder()
            .ownerId(UUID.randomUUID().toString())
            .taskId(UUID.randomUUID().toString())
            .conversationId(UUID.randomUUID().toString())
            .runId(UUID.randomUUID().toString())
            .goalRevision(1)
            .fencing(1)
            .build();
    var run =
        SandboxRun.builder()
            .credentialVersion("version")
            .id(UUID.randomUUID().toString())
            .ownerId(lease.ownerId())
            .taskId(lease.taskId())
            .agentRunId(lease.runId())
            .goalRevision(1)
            .fencing(1)
            .templateId("fixed")
            .status("running")
            .revision(1)
            .build();
    when(sandboxes.find(lease.ownerId(), run.id())).thenReturn(Optional.of(run));
    when(assets.putTemporary(any(), any(), any(), any(), any(), any()))
        .thenAnswer(
            c -> {
              valid.set(false);
              return new TemporaryAssetView(
                  UUID.randomUUID().toString(),
                  "stored",
                  3,
                  com.donts.backend.agent.domain.task.service.ContentDigests.sha256(
                      new byte[] {1, 2, 3}),
                  Instant.now().plusSeconds(600));
            });
    var checkpoints =
        new WorkspaceCheckpoints(
            tasks,
            mock(ExecutionHistoryStore.class),
            sandboxes,
            store,
            SandboxFixtures.provider(AssetMaintenanceApi.class, assets),
            archives,
            Clock.systemUTC(),
            mock(com.donts.backend.agent.application.sandbox.port.SandboxCommandStore.class));
    assertThatThrownBy(() -> checkpoints.save(lease, run.id(), "pause", new byte[] {1, 2, 3}))
        .isInstanceOf(BusinessException.class);
    assertThat(saved.get().state()).isNotEqualTo("saved");
    verify(sandboxes, never()).save(any(), anyLong());
  }

  @Test
  void orphanedUploadIsRecoveredByOriginalOperationBeforeExpiry() {
    var store = mock(CheckpointStore.class);
    var assets = mock(AssetMaintenanceApi.class);
    var view =
        CheckpointView.builder()
            .id(UUID.randomUUID().toString())
            .ownerId(UUID.randomUUID().toString())
            .taskId(UUID.randomUUID().toString())
            .state("preparing")
            .expiresAt(Instant.now().minusSeconds(1))
            .build();
    when(store.expired()).thenReturn(List.of(view));
    when(store.claimExpiration(any())).thenReturn(true);
    when(assets.recoverTemporary(eq(view.ownerId()), eq(view.id())))
        .thenReturn(
            Optional.of(
                new TemporaryAssetView(
                    "original-object", "stored", 3, "a".repeat(64), view.expiresAt())));
    var checkpoints =
        new WorkspaceCheckpoints(
            mock(TaskFence.class),
            mock(ExecutionHistoryStore.class),
            mock(SandboxStore.class),
            store,
            SandboxFixtures.provider(AssetMaintenanceApi.class, assets),
            mock(WorkspaceArchives.class),
            Clock.systemUTC(),
            mock(com.donts.backend.agent.application.sandbox.port.SandboxCommandStore.class));
    checkpoints.expireDue();
    verify(assets).expireTemporary(eq(view.ownerId()), anyString(), eq("original-object"));
    verify(store).save(argThat(v -> "expired".equals(v.state())));
  }
}
