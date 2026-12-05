package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.sandbox.*;
import com.donts.backend.agent.application.sandbox.dto.*;
import com.donts.backend.agent.application.sandbox.port.SandboxStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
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
    var tasks = mock(TaskFence.class);
    var identity = mock(ExecutionIdentity.class);
    when(identity.isActive(any())).thenReturn(true);
    when(tasks.fenced(any(), any())).thenAnswer(c -> ((Supplier<?>) c.getArgument(1)).get());
    String templateId = availability.templateId("owner");
    when(store.options(any(), any())).thenReturn(ExecutionInputs.empty());
    when(store.template(any(), any())).thenReturn(templateId);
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
    var control =
        new E2bControlClient(
            connections,
            owner ->
                com.donts.backend.agent.infrastructure.serviceconfig
                    .ToolServiceOutboundProxyResolver.resolveFrom(connections, owner, false));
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
            new E2bRuntime(
                connections,
                control,
                owner ->
                    com.donts.backend.agent.infrastructure.serviceconfig
                        .ToolServiceOutboundProxyResolver.resolveFrom(connections, owner, false)),
            runs,
            store,
            new SandboxStateVault(properties),
            commandLedger);
    var lease =
        RunLease.builder()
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
                  "command -v python3; python3 -c 'import"
                      + " sys;print(sys.executable);print(sys.prefix)';"
                      + " /opt/dontskb-python/bin/python3 -c 'import"
                      + " matplotlib;print(matplotlib.__version__)'",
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
                  "python3 -c 'import matplotlib;matplotlib.use(\"Agg\");import matplotlib.pyplot"
                      + " as p;p.plot([1,3,2]);p.savefig(\"plot.png\");print(\"plot-ok\")'",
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
                  "python3 -c 'import socket,ssl\n"
                      + "try:\n"
                      + " raw=socket.create_connection((\"1.1.1.1\",443),3);raw.settimeout(3);tls=ssl.create_default_context().wrap_socket(raw,server_hostname=\"one.one.one.one\");tls.sendall(b\"HEAD"
                      + " / HTTP/1.0\\r"
                      + "\\n"
                      + "Host:one.one.one.one\\r"
                      + "\\n"
                      + "\\r"
                      + "\\n"
                      + "\");print(\"egress-received\" if tls.recv(64) else \"blocked\")\n"
                      + "except OSError:\n"
                      + " print(\"blocked\")'",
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

  @Test
  void newTemplateDepsHtmlRenderAndIdleHandoffWorkEndToEnd() throws Exception {
    var properties = new SandboxProperties();
    var connections =
        com.donts.backend.agent.ToolServiceFixtures.connections(
            System.getenv("TEST_E2B_API_KEY"), System.getenv("TEST_E2B_TEMPLATE_ID"));
    var availability = new OwnerSandboxAvailability(connections, properties);
    properties.setStateMasterKey(Base64.getEncoder().encodeToString(new byte[32]));
    String templateId = availability.templateId("owner");
    var store = mock(SandboxStore.class);
    var tasks = mock(TaskFence.class);
    var identity = mock(ExecutionIdentity.class);
    when(identity.isActive(any())).thenReturn(true);
    when(tasks.fenced(any(), any())).thenAnswer(c -> ((Supplier<?>) c.getArgument(1)).get());
    when(store.options(any(), any())).thenReturn(ExecutionInputs.empty());
    when(store.template(any(), any())).thenReturn(templateId);
    when(store.epoch(any(), any())).thenReturn(1);
    when(store.remainingMillis(any(), any())).thenReturn(600000L);
    var runsById = new java.util.concurrent.ConcurrentHashMap<String, SandboxRun>();
    when(store.activeOwner(any()))
        .thenAnswer(
            c ->
                runsById.values().stream()
                    .filter(r -> !r.status().equals("closed") && !r.status().equals("failed"))
                    .findFirst());
    when(store.find(any(), any()))
        .thenAnswer(c -> Optional.ofNullable(runsById.get(c.getArgument(1, String.class))));
    doAnswer(
            c -> {
              SandboxRun inserted = c.getArgument(0);
              runsById.put(inserted.id(), inserted);
              return null;
            })
        .when(store)
        .insert(any());
    when(store.save(any(), anyLong()))
        .thenAnswer(
            c -> {
              SandboxRun updated = c.getArgument(0);
              runsById.put(updated.id(), updated);
              return true;
            });
    var control =
        new E2bControlClient(
            connections,
            owner ->
                com.donts.backend.agent.infrastructure.serviceconfig
                    .ToolServiceOutboundProxyResolver.resolveFrom(connections, owner, false));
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
            new E2bRuntime(
                connections,
                control,
                owner ->
                    com.donts.backend.agent.infrastructure.serviceconfig
                        .ToolServiceOutboundProxyResolver.resolveFrom(connections, owner, false)),
            runs,
            store,
            new SandboxStateVault(properties),
            commandLedger);
    String owner = UUID.randomUUID().toString();
    String conversation = UUID.randomUUID().toString();
    var lease1 =
        RunLease.builder()
            .ownerId(owner)
            .conversationId(conversation)
            .taskId(UUID.randomUUID().toString())
            .runId(UUID.randomUUID().toString())
            .sessionDigest("test-digest")
            .fencing(1)
            .goalRevision(1)
            .build();
    var lease2 =
        RunLease.builder()
            .ownerId(owner)
            .conversationId(conversation)
            .taskId(UUID.randomUUID().toString())
            .runId(UUID.randomUUID().toString())
            .sessionDigest("test-digest")
            .fencing(1)
            .goalRevision(1)
            .build();
    String firstRemote;
    String firstRunId;
    try {
      try (var session1 = bridge.open(lease1)) {
        session1.sandbox().bindCheckpoints(mock(WorkspaceCheckpoints.class));
        firstRemote = session1.getRun().remoteId();
        firstRunId = session1.getRun().id();
        var deps =
            session1
                .sandbox()
                .exec(
                    null,
                    "python3 -c 'import"
                        + " pypdf,pdfplumber,openpyxl,docx,pptx,bs4,lxml,markdown,tabulate,scipy,duckdb,seaborn,yaml;print(\"DEPS_OK\")'"
                        + " && command -v jq pdftotext zip unzip >/dev/null && echo CLI_OK",
                    30);
        assertThat(deps.ok()).as("deps stderr: %s", deps.stderr()).isTrue();
        assertThat(deps.stdout()).contains("DEPS_OK").contains("CLI_OK");

        var writeOut =
            session1
                .sandbox()
                .exec(
                    null, "printf 'hello-output' > outputs/smoke.txt && cat outputs/smoke.txt", 10);
        assertThat(writeOut.ok()).isTrue();
        assertThat(writeOut.stdout()).contains("hello-output");

        session1
            .sandbox()
            .projectReadOnly("inputs/stale.txt", "stale".getBytes(StandardCharsets.UTF_8));

        String htmlJson =
            com.donts.backend.common.json.JsonUtils.toJson(
                Map.of(
                    "kind",
                    "html",
                    "name",
                    "SmokeHTML",
                    "source",
                    "<!doctype html><html><body><h1>中文HTML预览</h1><img"
                        + " src='https://example.invalid/blocked.png'></body></html>"));
        session1
            .sandbox()
            .uploadFile("render-input.json", htmlJson.getBytes(StandardCharsets.UTF_8));
        var rendered =
            session1
                .sandbox()
                .exec(
                    null,
                    "node /opt/dontskb-render/render.cjs < render-input.json > render-output.json"
                        + " && python3 -c 'import"
                        + " json,base64;d=json.load(open(\"render-output.json\"));assert"
                        + " d.get(\"externalBlocked\") is True,"
                        + " d;png=base64.b64decode(d[\"pages\"][0][\"png\"]);assert"
                        + " png.startswith(b\"\\x89PNG\\r"
                        + "\\n"
                        + "\\x1a\\n"
                        + "\"), len(png);print(\"HTML_RENDER_OK\",len(png))'",
                    30);
        assertThat(rendered.ok())
            .as("render stderr: %s stdout: %s", rendered.stderr(), rendered.stdout())
            .isTrue();
        assertThat(rendered.stdout()).contains("HTML_RENDER_OK");

        assertThat(session1.detachForIdle(lease1, java.time.Duration.ofMinutes(5))).isTrue();
      }
      assertThat(runsById.get(firstRunId).status()).isEqualTo("idle");

      try (var session2 = bridge.open(lease2)) {
        session2.sandbox().bindCheckpoints(mock(WorkspaceCheckpoints.class));
        assertThat(session2.getRun().remoteId()).isEqualTo(firstRemote);
        assertThat(session2.getRun().id()).isNotEqualTo(firstRunId);
        var verify =
            session2
                .sandbox()
                .exec(null, "test ! -f inputs/stale.txt && cat outputs/smoke.txt", 15);
        assertThat(verify.ok()).isTrue();
        assertThat(verify.stdout()).contains("hello-output");
      }
      assertThat(runsById.values()).allSatisfy(r -> assertThat(r.status()).isEqualTo("closed"));
      var http =
          new okhttp3.OkHttpClient.Builder()
              .proxy(java.net.Proxy.NO_PROXY)
              .followRedirects(false)
              .build();
      try {
        var request =
            new okhttp3.Request.Builder()
                .url("https://api.e2b.app/sandboxes/" + firstRemote)
                .header("X-API-Key", System.getenv("TEST_E2B_API_KEY"))
                .build();
        try (var response = http.newCall(request).execute()) {
          assertThat(response.code()).isEqualTo(404);
        }
      } finally {
        http.dispatcher().executorService().shutdown();
        http.connectionPool().evictAll();
      }
    } finally {
      control.close();
    }
  }
}
