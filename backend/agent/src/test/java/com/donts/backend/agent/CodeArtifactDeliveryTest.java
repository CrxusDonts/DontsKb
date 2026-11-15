package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.codeartifact.CodeArtifacts;
import com.donts.backend.agent.application.codeartifact.dto.*;
import com.donts.backend.agent.application.codeartifact.port.CodeArtifactStore;
import com.donts.backend.agent.application.sandbox.dto.*;
import com.donts.backend.agent.application.sandbox.port.SandboxStore;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.asset.api.*;
import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.common.error.*;
import java.nio.charset.StandardCharsets;
import java.time.*;
import java.util.*;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Supplier;
import org.junit.jupiter.api.Test;

class CodeArtifactDeliveryTest {
  final TaskStore tasks = mock(TaskStore.class);
  final SandboxStore sandbox = mock(SandboxStore.class);
  final CodeArtifactStore store = mock(CodeArtifactStore.class);
  final AssetUploadApi uploads = mock(AssetUploadApi.class);
  final AtomicReference<CodeArtifactVersion> draft = new AtomicReference<>();
  final ExecutionLease lease =
      ExecutionLease.builder()
          .ownerId("owner")
          .conversationId("conversation")
          .taskId("task")
          .runId("run")
          .goalRevision(1)
          .build();
  final com.donts.backend.identity.api.ExecutionIdentity identity =
      SandboxFixtures.activeIdentity();
  final CodeArtifacts code =
      new CodeArtifacts(
          tasks,
          sandbox,
          store,
          SandboxFixtures.provider(AssetUploadApi.class, uploads),
          Clock.fixed(Instant.parse("2026-11-14T00:00:00Z"), ZoneOffset.UTC),
          identity);

  CodeArtifactDeliveryTest() {
    when(tasks.fenced(any(), any())).thenAnswer(c -> ((Supplier<?>) c.getArgument(1)).get());
    when(sandbox.options(any(), any())).thenReturn(new ExecutionInputs(List.of(), null));
    when(sandbox.template(any(), any())).thenReturn("fixed");
    when(sandbox.latest(any(), any()))
        .thenReturn(
            Optional.of(
                SandboxRun.builder()
                    .credentialVersion("version")
                    .id("sandbox")
                    .ownerId("owner")
                    .taskId("task")
                    .agentRunId("run")
                    .goalRevision(1)
                    .status("running")
                    .deadline(Instant.now().plusSeconds(600))
                    .executionStatus("not_run")
                    .build()));
    when(store.allocate(any(), any())).thenReturn(1);
    doAnswer(
            c -> {
              draft.set(c.getArgument(0));
              return null;
            })
        .when(store)
        .insert(any());
    doAnswer(
            c -> {
              draft.set(c.getArgument(0));
              return null;
            })
        .when(store)
        .save(any());
    when(store.find(eq("owner"), any())).thenAnswer(c -> Optional.ofNullable(draft.get()));
    when(store.advance(any(), any(), anyInt(), anyInt(), any())).thenReturn(true);
    when(uploads.uploadOnce(any(), any(), any(), any(), any(), any()))
        .thenAnswer(
            c -> {
              byte[] bytes = c.getArgument(5);
              return AssetView.builder()
                  .id(UUID.randomUUID().toString())
                  .fileName(c.getArgument(3))
                  .contentType(c.getArgument(4))
                  .size(bytes.length)
                  .sha256(CodeArtifacts.hash(bytes))
                  .createdAt(Instant.now())
                  .build();
            });
  }

  CodeArtifactVersion prepare() {
    var manifest =
        CodeArtifactManifest.builder()
            .title("plot")
            .entrypoint("main.py")
            .runtime("python")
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
    return code.reserve(lease, manifest, "prepare", null);
  }

  @Test
  void uploadIsNotPublicationAndCommitHasCompleteStableReceipt() {
    var prepared = prepare();
    code.receive(lease, prepared.id(), "main.py", "print(1)".getBytes(StandardCharsets.UTF_8));
    assertThat(draft.get().receipt()).isNull();
    assertThatThrownBy(() -> code.commit(lease, prepared.id()))
        .isInstanceOf(RuntimeException.class);
    code.receive(
        lease, prepared.id(), "requirements.txt", "python3".getBytes(StandardCharsets.UTF_8));
    var receipt = code.commit(lease, prepared.id());
    assertThat(receipt).isEqualTo(code.commit(lease, prepared.id()));
    assertThat(draft.get().files()).allSatisfy(f -> assertThat(f.asset()).isNotNull());
    assertThat(draft.get().executionStatus()).isEqualTo("not_run");
    assertThat(draft.get().state()).isEqualTo("published");
    verify(tasks, times(1))
        .sandboxEvent(
            eq(lease),
            argThat(
                event ->
                    event.kind() == SandboxEventKind.READY
                        && event.artifact().receipt().equals(receipt)));
  }

  @Test
  void differentBytesCannotOverwriteAndUploadUnknownKeepsOriginalOperation() {
    var prepared = prepare();
    byte[] bytes = "print(1)".getBytes(StandardCharsets.UTF_8);
    doThrow(new BusinessException(ErrorCode.AGENT_MODEL_UNAVAILABLE))
        .doAnswer(
            c ->
                AssetView.builder()
                    .id(UUID.randomUUID().toString())
                    .fileName("main.py")
                    .contentType("text/plain")
                    .size(bytes.length)
                    .sha256(CodeArtifacts.hash(bytes))
                    .createdAt(Instant.now())
                    .build())
        .when(uploads)
        .uploadOnce(any(), any(), any(), any(), any(), any());
    assertThatThrownBy(() -> code.receive(lease, prepared.id(), "main.py", bytes))
        .isInstanceOf(BusinessException.class);
    code.receive(lease, prepared.id(), "main.py", bytes);
    var operations = org.mockito.ArgumentCaptor.forClass(String.class);
    verify(uploads, times(2))
        .uploadOnce(eq("owner"), operations.capture(), any(), any(), any(), any());
    assertThat(operations.getAllValues()).hasSize(2);
    assertThat(operations.getAllValues().get(0)).isEqualTo(operations.getAllValues().get(1));
    assertThatThrownBy(() -> code.receive(lease, prepared.id(), "main.py", new byte[] {3}))
        .isInstanceOf(BusinessException.class);
  }

  @Test
  void conflictRetainsCandidateAndStaleFenceCannotPublish() {
    var prepared = prepare();
    code.receive(lease, prepared.id(), "main.py", new byte[] {1});
    code.receive(lease, prepared.id(), "requirements.txt", new byte[] {2});
    when(store.advance(any(), any(), anyInt(), anyInt(), any())).thenReturn(false);
    assertThatThrownBy(() -> code.commit(lease, prepared.id()))
        .isInstanceOf(BusinessException.class);
    assertThat(draft.get().state()).isEqualTo("conflict");
    assertThat(draft.get().receipt()).isNull();
    doThrow(new BusinessException(ErrorCode.AGENT_LEASE_LOST)).when(tasks).fenced(any(), any());
    assertThatThrownBy(() -> code.commit(lease, prepared.id()))
        .isInstanceOf(BusinessException.class);
  }

  @Test
  void closedSandboxCannotPublishEvenWhenTaskFenceStillLooksLive() {
    var prepared = prepare();
    code.receive(lease, prepared.id(), "main.py", new byte[] {1});
    code.receive(lease, prepared.id(), "requirements.txt", new byte[] {2});
    when(sandbox.latest("owner", "task"))
        .thenReturn(
            Optional.of(
                SandboxRun.builder()
                    .credentialVersion("version")
                    .id("sandbox")
                    .ownerId("owner")
                    .taskId("task")
                    .agentRunId("run")
                    .goalRevision(1)
                    .status("closed")
                    .executionStatus("succeeded")
                    .deadline(Instant.now().plusSeconds(600))
                    .build()));
    assertThatThrownBy(() -> code.commit(lease, prepared.id()))
        .isInstanceOf(BusinessException.class);
    assertThat(draft.get().receipt()).isNull();
    verify(store, never()).advance(any(), any(), anyInt(), anyInt(), any());
  }

  @Test
  void revokedDeviceCannotPublishWithALiveTaskFence() {
    var prepared = prepare();
    code.receive(lease, prepared.id(), "main.py", new byte[] {1});
    code.receive(lease, prepared.id(), "requirements.txt", new byte[] {2});
    when(identity.isActive(any())).thenReturn(false);
    assertThatThrownBy(() -> code.commit(lease, prepared.id()))
        .isInstanceOfSatisfying(
            BusinessException.class,
            e -> assertThat(e.getCode()).isEqualTo(ErrorCode.UNAUTHENTICATED));
    assertThat(draft.get().receipt()).isNull();
    verify(store, never()).advance(any(), any(), anyInt(), anyInt(), any());
  }

  @Test
  void revocationDuringS3UploadCannotBindTheReceivedFile() {
    var prepared = prepare();
    doAnswer(
            c -> {
              when(identity.isActive(any())).thenReturn(false);
              return AssetView.builder()
                  .id(UUID.randomUUID().toString())
                  .fileName("main.py")
                  .contentType("text/plain")
                  .size(1)
                  .sha256(CodeArtifacts.hash(new byte[] {1}))
                  .createdAt(Instant.now())
                  .build();
            })
        .when(uploads)
        .uploadOnce(any(), any(), any(), any(), any(), any());
    assertThatThrownBy(() -> code.receive(lease, prepared.id(), "main.py", new byte[] {1}))
        .isInstanceOfSatisfying(
            BusinessException.class,
            e -> assertThat(e.getCode()).isEqualTo(ErrorCode.UNAUTHENTICATED));
    verify(store, never()).file(any(), any(), any());
    assertThat(draft.get().files()).allMatch(f -> f.asset() == null);
  }
}
