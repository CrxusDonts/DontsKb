package com.donts.backend.agent.infrastructure.content.render;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.application.content.artifact.dto.*;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicBoolean;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.Test;

class E2bArtifactRendererTest {
  private static E2bArtifactRenderer renderer(java.util.function.Supplier<TestProgram> factory) {
    var runtime =
        org.mockito.Mockito.mock(
            com.donts.backend.agent.infrastructure.sandbox.e2b.E2bRuntime.class);
    org.mockito.Mockito.when(
            runtime.credentialVersion(
                org.mockito.ArgumentMatchers.any(), org.mockito.ArgumentMatchers.any()))
        .thenReturn("version");
    org.mockito.Mockito.when(runtime.prepare(org.mockito.ArgumentMatchers.any()))
        .thenAnswer(
            ignored -> {
              TestProgram program = factory.get();
              var session =
                  org.mockito.Mockito.mock(
                      com.donts.backend.agent.infrastructure.sandbox.e2b.E2bExecutionSession.class);
              org.mockito.Mockito.when(
                      session.execute(
                          org.mockito.ArgumentMatchers.any(), org.mockito.ArgumentMatchers.any()))
                  .thenAnswer(
                      call ->
                          program
                              .execute(
                                  new String(
                                      (byte[]) call.getArgument(1),
                                      java.nio.charset.StandardCharsets.UTF_8))
                              .getBytes(java.nio.charset.StandardCharsets.UTF_8));
              org.mockito.Mockito.doAnswer(
                      call -> {
                        program.close();
                        return null;
                      })
                  .when(session)
                  .close();
              return session;
            });
    return new E2bArtifactRenderer(runtime);
  }

  private static TestProgram session(String result, AtomicBoolean closed) {
    return new TestProgram() {
      public String execute(String input) {
        assertThat(input).contains("graph TD");
        return result;
      }

      public void close() {
        closed.set(true);
      }
    };
  }

  private static ValidatedSource source() {
    return new ValidatedSource("graph TD; A[开始]-->B[完成]", List.of(), List.of());
  }

  private static String png() throws Exception {
    ByteArrayOutputStream out = new ByteArrayOutputStream();
    ImageIO.write(new BufferedImage(2, 2, BufferedImage.TYPE_INT_ARGB), "png", out);
    return Base64.getEncoder().encodeToString(out.toByteArray());
  }

  @Test
  void cleanupCannotReplaceCancellationOrExposeItsRawFailure() {
    CancellationException stopped = new CancellationException("cancelled");
    E2bArtifactRenderer renderer =
        renderer(
            () ->
                new TestProgram() {
                  public String execute(String input) {
                    throw stopped;
                  }

                  public void close() {
                    throw new IllegalStateException("private-envd-token");
                  }
                });
    assertThatThrownBy(
            () ->
                renderer.render(
                    com.donts.backend.agent.ToolServiceFixtures.lease(),
                    ArtifactKind.MERMAID,
                    source()))
        .isSameAs(stopped)
        .satisfies(
            error -> {
              assertThat(error.getSuppressed()).hasSize(1);
              assertThat(error.getSuppressed()[0].toString()).doesNotContain("private-envd-token");
            });
  }

  @Test
  void cleanupCannotReplaceTheOriginalSyntaxDiagnosis() {
    E2bArtifactRenderer renderer =
        renderer(
            () ->
                new TestProgram() {
                  public String execute(String input) {
                    return "{\"error\":\"MERMAID_PARSE_FAILED\",\"line\":3}";
                  }

                  public void close() {
                    throw new IllegalStateException("cleanup failed");
                  }
                });
    assertThatThrownBy(
            () ->
                renderer.render(
                    com.donts.backend.agent.ToolServiceFixtures.lease(),
                    ArtifactKind.MERMAID,
                    source()))
        .isInstanceOfSatisfying(
            ArtifactSourceException.class,
            failure -> {
              assertThat(failure.getIssue().code()).isEqualTo("MERMAID_PARSE_FAILED");
              assertThat(failure.getIssue().actual()).isEqualTo(Map.of("line", 3));
              assertThat(failure.getSuppressed()).hasSize(1);
            });
  }

  @Test
  void verifiedRemoteImageIsReturnedAndOwnedSandboxClosed() throws Exception {
    AtomicBoolean closed = new AtomicBoolean();
    String response = "{\"pages\":[{\"name\":\"中文\",\"png\":\"" + png() + "\"}]}";
    E2bArtifactRenderer renderer = renderer(() -> session(response, closed));
    List<RenderedPage> pages =
        renderer.render(
            com.donts.backend.agent.ToolServiceFixtures.lease(), ArtifactKind.MERMAID, source());
    assertThat(pages).hasSize(1);
    assertThat(pages.getFirst().name()).isEqualTo("中文");
    assertThat(pages.getFirst().width()).isEqualTo(2);
    assertThat(closed).isTrue();
  }

  @Test
  void syntaxErrorKeepsLocationAndStillCloses() {
    AtomicBoolean closed = new AtomicBoolean();
    E2bArtifactRenderer renderer =
        renderer(
            () -> session("{\"error\":\"MERMAID_PARSE_FAILED\",\"line\":3,\"column\":4}", closed));
    assertThatThrownBy(
            () ->
                renderer.render(
                    com.donts.backend.agent.ToolServiceFixtures.lease(),
                    ArtifactKind.MERMAID,
                    source()))
        .isInstanceOfSatisfying(
            ArtifactSourceException.class,
            e -> {
              assertThat(e.getIssue().code()).isEqualTo("MERMAID_PARSE_FAILED");
              assertThat(e.getIssue().actual()).isEqualTo(Map.of("line", 3, "column", 4));
            });
    assertThat(closed).isTrue();
  }

  @Test
  void renderEnvironmentFailureCarriesOnlyKnownSafeDiagnosticFields() {
    E2bArtifactRenderer renderer =
        renderer(
            () ->
                session(
                    "{\"error\":\"RENDERER_UNAVAILABLE\",\"stage\":\"browser_start\",\"reason\":\"timeout\",\"details\":\"private\"}",
                    new AtomicBoolean()));
    assertThatThrownBy(
            () ->
                renderer.render(
                    com.donts.backend.agent.ToolServiceFixtures.lease(),
                    ArtifactKind.MERMAID,
                    source()))
        .isInstanceOfSatisfying(
            ArtifactSourceException.class,
            failure -> {
              assertThat(failure.getIssue().code()).isEqualTo("RENDERER_UNAVAILABLE");
              assertThat(failure.getIssue().message()).contains("环境");
              assertThat(failure.getIssue().actual())
                  .isEqualTo(Map.of("stage", "browser_start", "reason", "timeout"));
              assertThat(failure.toString()).doesNotContain("private");
            });
  }

  @Test
  void oversizedValidProtocolCannotBypassWholeResponseBudget() throws Exception {
    AtomicBoolean closed = new AtomicBoolean();
    String response =
        "{\"pages\":[{\"name\":\"ok\",\"png\":\""
            + png()
            + "\"}],\"padding\":\""
            + "x".repeat(30 * 1024 * 1024)
            + "\"}";
    E2bArtifactRenderer renderer = renderer(() -> session(response, closed));
    assertThatThrownBy(
            () ->
                renderer.render(
                    com.donts.backend.agent.ToolServiceFixtures.lease(),
                    ArtifactKind.MERMAID,
                    source()))
        .isInstanceOf(ArtifactSourceException.class);
    assertThat(closed).isTrue();
  }

  @Test
  void incompleteOrForgedRemoteOutputNeverBecomesImage() {
    for (String invalid :
        List.of(
            "{}",
            "{\"pages\":[]}",
            "{\"pages\":[{\"name\":\"x\",\"png\":\"bm90IHBpY3R1cmU=\"}]}")) {
      AtomicBoolean closed = new AtomicBoolean();
      E2bArtifactRenderer renderer = renderer(() -> session(invalid, closed));
      assertThatThrownBy(
              () ->
                  renderer.render(
                      com.donts.backend.agent.ToolServiceFixtures.lease(),
                      ArtifactKind.MERMAID,
                      source()))
          .isInstanceOf(ArtifactSourceException.class);
      assertThat(closed).isTrue();
    }
  }

  @Test
  void cleanupFailureIsNotReportedAsSuccessfulDelivery() throws Exception {
    String response = "{\"pages\":[{\"name\":\"ok\",\"png\":\"" + png() + "\"}]}";
    E2bArtifactRenderer renderer =
        renderer(
            () ->
                new TestProgram() {
                  public String execute(String input) {
                    return response;
                  }

                  public void close() {
                    throw new IllegalStateException("private-envd-token");
                  }
                });
    assertThatThrownBy(
            () ->
                renderer.render(
                    com.donts.backend.agent.ToolServiceFixtures.lease(),
                    ArtifactKind.MERMAID,
                    source()))
        .isInstanceOfSatisfying(
            ArtifactSourceException.class,
            e -> {
              assertThat(e.getIssue().code()).isEqualTo("RENDER_CLEANUP_PENDING");
              assertThat(e.toString()).doesNotContain("private-envd-token");
            });
  }

  @Test
  void interruptClosesRemoteSessionAndNeverReturnsFakeResult() throws Exception {
    AtomicBoolean closed = new AtomicBoolean();
    CountDownLatch started = new CountDownLatch(1);
    E2bArtifactRenderer renderer =
        renderer(
            () ->
                new TestProgram() {
                  public String execute(String input) throws InterruptedException {
                    started.countDown();
                    new CountDownLatch(1).await();
                    return "{}";
                  }

                  public void close() {
                    closed.set(true);
                  }
                });
    try (ExecutorService executor = Executors.newVirtualThreadPerTaskExecutor()) {
      Future<?> result =
          executor.submit(
              () ->
                  renderer.render(
                      com.donts.backend.agent.ToolServiceFixtures.lease(),
                      ArtifactKind.MERMAID,
                      source()));
      assertThat(started.await(2, TimeUnit.SECONDS)).isTrue();
      result.cancel(true);
    }
    assertThat(closed).isTrue();
  }

  private interface TestProgram extends AutoCloseable {
    String execute(String input) throws InterruptedException;

    void close();
  }
}
