package com.donts.backend.agent.infrastructure.content.render;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.application.content.artifact.dto.ArtifactSourceException;
import com.donts.backend.agent.infrastructure.sandbox.*;
import com.donts.backend.agent.infrastructure.sandbox.e2b.E2bControlClient;
import com.donts.backend.agent.infrastructure.sandbox.e2b.E2bExecutionSession;
import com.donts.backend.agent.infrastructure.sandbox.e2b.E2bRuntime;
import com.donts.backend.agent.infrastructure.sandbox.shared.SandboxSessionSpec;
import io.agentscope.extensions.sandbox.e2b.E2bSandboxState;
import io.agentscope.harness.agent.sandbox.Sandbox;
import io.agentscope.harness.agent.sandbox.SandboxException;
import java.lang.reflect.Field;
import java.net.Proxy;
import java.time.*;
import java.util.UUID;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicReference;
import okhttp3.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;

@EnabledIfEnvironmentVariable(named = "E2B_RENDERER_TEST", matches = "true")
class E2bRemoteLifecycleTest {
  private static void assertGone(
      String originalId,
      com.donts.backend.agent.application.serviceconfig.port.ToolServiceConnections connections)
      throws Exception {
    OkHttpClient verifier =
        new OkHttpClient.Builder().proxy(Proxy.NO_PROXY).followRedirects(false).build();
    Request request =
        new Request.Builder()
            .url("https://api.e2b.app/sandboxes/" + originalId)
            .header(
                "X-API-Key",
                connections
                    .forCleanup(
                        "owner",
                        com.donts.backend.agent.application.serviceconfig.dto.ToolServiceProvider
                            .E2B,
                        "version")
                    .apiKey())
            .build();
    try (Response response = verifier.newCall(request).execute()) {
      assertThat(response.code()).isEqualTo(404);
    } finally {
      verifier.dispatcher().executorService().shutdown();
      verifier.connectionPool().evictAll();
    }
  }

  private static <T> T field(Object target, String name, Class<T> type) throws Exception {
    Field field = target.getClass().getDeclaredField(name);
    field.setAccessible(true);
    return type.cast(field.get(target));
  }

  @Test
  void commandDeadlineStillKillsOriginalRemoteInstance() throws Exception {
    com.donts.backend.agent.application.serviceconfig.port.ToolServiceConnections connections =
        com.donts.backend.agent.ToolServiceFixtures.connections(
            System.getenv("TEST_E2B_API_KEY"), System.getenv("TEST_E2B_TEMPLATE_ID"));
    E2bControlClient control =
        new E2bControlClient(
            connections,
            owner ->
                com.donts.backend.agent.infrastructure.serviceconfig
                    .ToolServiceOutboundProxyResolver.resolveFrom(connections, owner, false));
    SandboxSessionSpec spec =
        SandboxSessionSpec.builder()
            .ownerId("owner")
            .credentialVersion("version")
            .operationId(UUID.randomUUID().toString())
            .mayCreate(true)
            .deadline(Instant.now().plusSeconds(90))
            .build();
    E2bExecutionSession remote =
        new E2bRuntime(
                connections,
                control,
                owner ->
                    com.donts.backend.agent.infrastructure.serviceconfig
                        .ToolServiceOutboundProxyResolver.resolveFrom(connections, owner, false))
            .prepare(spec);
    remote.start();
    Sandbox sdk = remote.getSandbox();
    String originalId = ((E2bSandboxState) sdk.getState()).getSandboxId();
    try (remote) {
      assertThatThrownBy(() -> sdk.exec(null, "sleep 60", 2))
          .isInstanceOf(SandboxException.ExecTimeoutException.class);
    }
    try {
      assertGone(originalId, connections);
    } finally {
      control.close();
    }
  }

  @Test
  void interruptedActiveCommandKillsOriginalRemoteAndVerifies404() throws Exception {
    com.donts.backend.agent.application.serviceconfig.port.ToolServiceConnections connections =
        com.donts.backend.agent.ToolServiceFixtures.connections(
            System.getenv("TEST_E2B_API_KEY"), System.getenv("TEST_E2B_TEMPLATE_ID"));
    E2bControlClient control =
        new E2bControlClient(
            connections,
            owner ->
                com.donts.backend.agent.infrastructure.serviceconfig
                    .ToolServiceOutboundProxyResolver.resolveFrom(connections, owner, false));
    SandboxSessionSpec spec =
        SandboxSessionSpec.builder()
            .ownerId("owner")
            .credentialVersion("version")
            .operationId(UUID.randomUUID().toString())
            .mayCreate(true)
            .deadline(Instant.now().plusSeconds(90))
            .build();
    E2bExecutionSession remote =
        new E2bRuntime(
                connections,
                control,
                owner ->
                    com.donts.backend.agent.infrastructure.serviceconfig
                        .ToolServiceOutboundProxyResolver.resolveFrom(connections, owner, false))
            .prepare(spec);
    remote.start();
    Sandbox sdk = remote.getSandbox();
    OkHttpClient http = field(remote, "http", OkHttpClient.class);
    String originalId = ((E2bSandboxState) sdk.getState()).getSandboxId();
    CountDownLatch closed = new CountDownLatch(1);
    AtomicReference<Throwable> unexpected = new AtomicReference<>();
    try (ExecutorService executor = Executors.newVirtualThreadPerTaskExecutor()) {
      Future<?> operation =
          executor.submit(
              () -> {
                try (remote) {
                  // 此验收测试运行固定的长命令，以便观察取消效果。
                  sdk.exec(null, "sleep 60", 65);
                } catch (Exception expectedOnInterrupt) {
                  if (!Thread.currentThread().isInterrupted()
                      || expectedOnInterrupt instanceof ArtifactSourceException) {
                    unexpected.set(expectedOnInterrupt);
                  }
                } finally {
                  closed.countDown();
                }
              });
      long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(10);
      while (http.dispatcher().runningCalls().isEmpty() && System.nanoTime() < deadline) {
        Thread.sleep(20);
      }
      assertThat(http.dispatcher().runningCalls())
          .anySatisfy(
              call ->
                  assertThat(call.request().url().encodedPath())
                      .isEqualTo("/process.Process/Start"));
      operation.cancel(true);
      assertThat(closed.await(20, TimeUnit.SECONDS)).isTrue();
      assertThat(unexpected.get()).isNull();
    } finally {
      remote.close();
    }
    try {
      assertGone(originalId, connections);
    } finally {
      control.close();
    }
  }
}
