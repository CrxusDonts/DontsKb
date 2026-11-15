package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.sandbox.*;
import com.donts.backend.agent.application.sandbox.dto.*;
import com.donts.backend.agent.application.sandbox.port.SandboxStore;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.infrastructure.sandbox.*;
import com.donts.backend.agent.infrastructure.sandbox.e2b.E2bControlClient;
import com.donts.backend.agent.infrastructure.sandbox.e2b.E2bRuntime;
import com.donts.backend.agent.infrastructure.sandbox.shared.SandboxProperties;
import com.donts.backend.agent.infrastructure.sandbox.workspace.BoundedWorkspaceArchive;
import com.donts.backend.identity.api.ExecutionIdentity;
import io.agentscope.core.agent.RuntimeContext;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.util.*;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Supplier;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;

@EnabledIfEnvironmentVariable(named = "TEST_REAL_E2B", matches = "true")
class SandboxE2bRuntimeTest {
  @Test
  void realSdkExecutesPythonTransfersLargeBytesAndKillIsVerified() throws Exception {
    var properties = new SandboxProperties();
    var connections =
        com.donts.backend.agent.ToolServiceFixtures.connections(
            System.getenv("TEST_E2B_API_KEY"), System.getenv("TEST_E2B_TEMPLATE_ID"));
    var availability = new OwnerSandboxAvailability(connections, properties);
    properties.setStateMasterKey(Base64.getEncoder().encodeToString(new byte[32]));
    assertThat(availability.available("owner")).isTrue();
    var store = mock(SandboxStore.class);
    var tasks = mock(TaskStore.class);
    var identity = mock(ExecutionIdentity.class);
    when(identity.isActive(any())).thenReturn(true);
    when(tasks.fenced(any(), any())).thenAnswer(c -> ((Supplier<?>) c.getArgument(1)).get());
    when(store.options(any(), any())).thenReturn(new ExecutionInputs(List.of(), null));
    when(store.template(any(), any())).thenReturn(availability.templateId("owner"));
    when(store.epoch(any(), any())).thenReturn(1);
    when(store.remainingMillis(any(), any())).thenReturn(600000L);
    var current = new AtomicReference<SandboxRun>();
    when(store.activeOwner(any()))
        .thenAnswer(
            c -> Optional.ofNullable(current.get()).filter(r -> !r.status().equals("closed")));
    when(store.find(any(), any())).thenAnswer(c -> Optional.ofNullable(current.get()));
    doAnswer(
            c -> {
              current.set(c.getArgument(0));
              return null;
            })
        .when(store)
        .insert(any());
    when(store.save(any(), anyLong()))
        .thenAnswer(
            c -> {
              current.set(c.getArgument(0));
              return true;
            });
    var control = new E2bControlClient(connections);
    var runs = new SandboxRuns(tasks, store, identity, availability, control, Clock.systemUTC());
    var commandLedger = mock(SandboxCommands.class);
    when(commandLedger.begin(any(), any(), any(), any(), any()))
        .thenAnswer(
            c ->
                SandboxCommand.builder()
                    .callId(c.getArgument(2))
                    .inputHash(c.getArgument(3))
                    .state("dispatched")
                    .build());
    var bridge =
        new E2bSessionBridge(
            new E2bRuntime(connections, control),
            runs,
            store,
            new SandboxStateVault(properties),
            commandLedger);
    var lease =
        ExecutionLease.builder()
            .ownerId(UUID.randomUUID().toString())
            .taskId(UUID.randomUUID().toString())
            .runId(UUID.randomUUID().toString())
            .sessionDigest("test-digest")
            .fencing(1)
            .goalRevision(1)
            .build();
    String operation;
    try (var session = bridge.open(lease)) {
      session.sandbox().bindCheckpoints(mock(WorkspaceCheckpoints.class));
      operation = session.getRun().operationId();
      String originalRemote = current.get().remoteId();
      java.time.Instant before = control.inspect(lease.ownerId(), "version", originalRemote);
      java.time.Instant renewed = control.renew(lease.ownerId(), "version", originalRemote, 600);
      assertThat(renewed).isAfter(java.time.Instant.now().plusSeconds(500));
      assertThat(control.inspect(lease.ownerId(), "version", originalRemote)).isEqualTo(renewed);
      assertThat(current.get().remoteId()).isEqualTo(originalRemote);
      assertThat(before).isAfter(java.time.Instant.now());
      assertThat(current.get().sealedState()).isNotBlank();
      byte[] large = new byte[700000];
      Arrays.fill(large, (byte) 42);
      session.sandbox().uploadFile("data.bin", large);
      assertThat(session.sandbox().downloadFile("data.bin")).isEqualTo(large);
      session
          .sandbox()
          .projectReadOnly("inputs/selected.txt", "selected".getBytes(StandardCharsets.UTF_8));
      session
          .sandbox()
          .projectReadOnly(
              "inputs/materials/frozen/content.txt", "VALUE=1".getBytes(StandardCharsets.UTF_8));
      assertThat(
              session.sandbox().exec(null, "cat inputs/materials/frozen/content.txt", 10).stdout())
          .contains("VALUE=1");
      var context =
          RuntimeContext.builder()
              .userId(lease.ownerId())
              .sessionId(lease.runId())
              .put(FencedSandbox.COMMAND, "real-test")
              .build();
      var diagnostic =
          session
              .sandbox()
              .exec(
                  null,
                  "command -v python3; python3 -c 'import sys;print(sys.executable);print(sys.prefix)'; /opt/dontskb-python/bin/python3 -c 'import matplotlib;print(matplotlib.__version__)'",
                  15);
      if (System.getenv("TEST_EVIDENCE_DIR") != null) {
        java.nio.file.Files.writeString(
            java.nio.file.Path.of(System.getenv("TEST_EVIDENCE_DIR"), "runtime-diagnostic.txt"),
            diagnostic.stdout());
      }
      var result =
          session
              .sandbox()
              .exec(
                  context,
                  "python3 -c 'import matplotlib;matplotlib.use(\"Agg\");import matplotlib.pyplot as p;p.plot([1,3,2]);p.savefig(\"plot.png\");print(\"plot-ok\")'",
                  30);
      assertThat(result.ok()).isTrue();
      assertThat(result.stdout()).contains("plot-ok");
      assertThat(session.sandbox().downloadFile("plot.png"))
          .startsWith((byte) 137, (byte) 80, (byte) 78, (byte) 71);
      byte[] checkpoint = session.sandbox().checkpoint();
      assertThat(new BoundedWorkspaceArchive().unpack(checkpoint))
          .extracting(WorkspaceFile::relativePath)
          .contains("data.bin", "plot.png")
          .noneMatch(path -> path.startsWith("inputs/"));
      var fingerprintMethod = FencedSandbox.class.getDeclaredMethod("fingerprint");
      fingerprintMethod.setAccessible(true);
      String remoteFingerprint = (String) fingerprintMethod.invoke(session.sandbox());
      assertThat(remoteFingerprint)
          .isEqualTo(WorkspaceFingerprint.of(new BoundedWorkspaceArchive().unpack(checkpoint)));
      var http =
          new okhttp3.OkHttpClient.Builder()
              .proxy(java.net.Proxy.NO_PROXY)
              .followRedirects(false)
              .build();
      try {
        var request =
            new okhttp3.Request.Builder()
                .url("https://api.e2b.app/sandboxes/" + current.get().remoteId())
                .header("X-API-Key", System.getenv("TEST_E2B_API_KEY"))
                .build();
        try (var response = http.newCall(request).execute()) {
          var body =
              com.donts.backend.common.json.JsonUtils.fromJson(response.body().string(), Map.class);
          var network = body.get("network") instanceof Map<?, ?> value ? value : Map.of();
          var safe =
              Map.of(
                  "internetAllowed",
                  Boolean.TRUE.equals(body.get("allowInternetAccess")),
                  "denyAll",
                  network.get("denyOut") instanceof List<?> denied && denied.contains("0.0.0.0/0"),
                  "publicTraffic",
                  !Boolean.FALSE.equals(network.get("allowPublicTraffic")));
          assertThat(safe)
              .containsEntry("internetAllowed", false)
              .containsEntry("denyAll", true)
              .containsEntry("publicTraffic", false);
          if (System.getenv("TEST_EVIDENCE_DIR") != null) {
            java.nio.file.Files.writeString(
                java.nio.file.Path.of(
                    System.getenv("TEST_EVIDENCE_DIR"), "network-configuration.json"),
                com.donts.backend.common.json.JsonUtils.toJson(safe));
          }
        }
      } finally {
        http.dispatcher().executorService().shutdown();
        http.connectionPool().evictAll();
      }
      var offline =
          session
              .sandbox()
              .exec(
                  null,
                  "python3 -c 'import socket,ssl\ntry:\n raw=socket.create_connection((\"1.1.1.1\",443),3);raw.settimeout(3);tls=ssl.create_default_context().wrap_socket(raw,server_hostname=\"one.one.one.one\");tls.sendall(b\"HEAD / HTTP/1.0\\r\\nHost:one.one.one.one\\r\\n\\r\\n\");print(\"egress-received\" if tls.recv(64) else \"blocked\")\nexcept OSError:\n print(\"blocked\")'",
                  10);
      assertThat(offline.stdout()).contains("blocked").doesNotContain("egress-received");
      if (System.getenv("TEST_EVIDENCE_DIR") != null) {
        java.nio.file.Files.writeString(
            java.nio.file.Path.of(System.getenv("TEST_EVIDENCE_DIR"), "network-tls.txt"),
            offline.stdout());
      }
      context.put(FencedSandbox.COMMAND, "protected-input-write");
      assertThatThrownBy(
              () -> session.sandbox().exec(context, "printf changed > inputs/selected.txt", 10))
          .isInstanceOf(io.agentscope.harness.agent.sandbox.SandboxException.ExecException.class);
      assertThat(session.sandbox().downloadFile("inputs/selected.txt"))
          .isEqualTo("selected".getBytes(StandardCharsets.UTF_8));
    } finally {
      control.close();
    }
    assertThat(current.get().status()).isEqualTo("closed");
    assertThat(current.get().remoteId()).isNotBlank();
  }
}
