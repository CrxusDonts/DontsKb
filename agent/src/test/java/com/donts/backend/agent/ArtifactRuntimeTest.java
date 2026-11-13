package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.application.content.artifact.dto.*;
import com.donts.backend.agent.infrastructure.content.render.*;
import com.donts.backend.agent.infrastructure.content.source.*;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;

@EnabledIfEnvironmentVariable(named = "ARTIFACT_RENDERER_IMAGE", matches = "sha256:[a-f0-9]{64}")
class ArtifactRuntimeTest {
  final ContainerArtifactRenderer renderer =
      new ContainerArtifactRenderer(System.getenv("ARTIFACT_RENDERER_IMAGE"));
  final NativeArtifactSources sources = new NativeArtifactSources();

  @Test
  void actualMermaidParseRenderAndChinesePng() {
    var result =
        renderer.render(
            ArtifactKind.MERMAID,
            sources.validate(ArtifactKind.MERMAID, "graph TD; A[开始]-->B[完成]", false));
    assertThat(result).hasSize(1);
    assertThat(result.getFirst().png()).hasSizeGreaterThan(1000);
    assertThat(result.getFirst().width()).isGreaterThan(20);
  }

  @Test
  void invalidMermaidDoesNotBecomeReady() {
    assertThatThrownBy(
            () ->
                renderer.render(
                    ArtifactKind.MERMAID,
                    sources.validate(ArtifactKind.MERMAID, "graph TD; A[unfinished", false)))
        .isInstanceOfSatisfying(
            ArtifactSourceException.class,
            e -> assertThat(e.getIssue().code()).isEqualTo("MERMAID_PARSE_FAILED"));
  }

  @Test
  void actualDrawioImportsEveryPageAndRendersDifferentPictures() {
    String xml =
        "<mxfile><diagram id='one' name='第一页'>"
            + ArtifactSourceTest.model("开始")
            + "</diagram><diagram id='two' name='第二页'>"
            + ArtifactSourceTest.model("不同页面")
            + "</diagram></mxfile>";
    var result =
        renderer.render(ArtifactKind.DRAWIO, sources.validate(ArtifactKind.DRAWIO, xml, false));
    assertThat(result).extracting(RenderedPage::name).containsExactly("第一页", "第二页");
    assertThat(result.getFirst().png()).isNotEqualTo(result.getLast().png());
  }

  @Test
  void unknownShapeDoesNotSilentlyBecomeRectangle() {
    String xml = ArtifactSourceTest.model("A").replace("rounded=1;", "shape=notInstalledStencil;");
    assertThatThrownBy(
            () ->
                renderer.render(
                    ArtifactKind.DRAWIO, sources.validate(ArtifactKind.DRAWIO, xml, false)))
        .isInstanceOfSatisfying(
            ArtifactSourceException.class,
            e -> assertThat(e.getIssue().code()).isEqualTo("RENDER_CONTENT_FAILED"));
  }

  @Test
  void cancellationTerminatesOnlyOwnedContainerWithOfflineSandboxSettings() throws Exception {
    var previous = docker("ps", "-aq", "--filter", "name=dontskb-render-").lines().toList();
    try (var executor = java.util.concurrent.Executors.newVirtualThreadPerTaskExecutor()) {
      var future =
          executor.submit(
              () ->
                  renderer.render(
                      ArtifactKind.MERMAID,
                      sources.validate(ArtifactKind.MERMAID, "graph TD; A[开始]-->B[完成]", false)));
      String owned = null;
      long deadline = System.nanoTime() + java.util.concurrent.TimeUnit.SECONDS.toNanos(15);
      while (owned == null && System.nanoTime() < deadline && !future.isDone()) {
        owned =
            docker("ps", "-aq", "--filter", "name=dontskb-render-")
                .lines()
                .filter(id -> !previous.contains(id))
                .findFirst()
                .orElse(null);
        if (owned == null) Thread.sleep(25);
      }
      assertThat(owned).as("own active renderer container").isNotNull();
      String config =
          docker(
              "inspect",
              "--format",
              "{{.HostConfig.NetworkMode}} {{.HostConfig.ReadonlyRootfs}} {{json .HostConfig.CapDrop}} {{json .HostConfig.CapAdd}} {{.Config.User}}",
              owned);
      assertThat(config)
          .contains("none true", "ALL", "SYS_CHROOT", "pwuser")
          .doesNotContain("SYS_ADMIN");
      assertThat(future.cancel(true)).isTrue();
      String container = owned;
      long stoppedBy = System.nanoTime() + java.util.concurrent.TimeUnit.SECONDS.toNanos(8);
      while (docker("ps", "-q", "--filter", "id=" + container).contains(container)
          && System.nanoTime() < stoppedBy) Thread.sleep(50);
      assertThat(docker("ps", "-q", "--filter", "id=" + container)).isBlank();
    }
  }

  static String docker(String... arguments) throws Exception {
    var command = new java.util.ArrayList<String>();
    command.add("docker");
    command.addAll(java.util.List.of(arguments));
    var process =
        new ProcessBuilder(command).redirectError(ProcessBuilder.Redirect.DISCARD).start();
    String output =
        new String(process.getInputStream().readAllBytes(), java.nio.charset.StandardCharsets.UTF_8)
            .strip();
    assertThat(process.waitFor(10, java.util.concurrent.TimeUnit.SECONDS)).isTrue();
    assertThat(process.exitValue()).isZero();
    return output;
  }
}
