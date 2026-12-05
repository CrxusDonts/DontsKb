package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.application.content.artifact.dto.*;
import com.donts.backend.agent.infrastructure.content.render.*;
import com.donts.backend.agent.infrastructure.content.source.*;
import com.donts.backend.agent.infrastructure.sandbox.*;
import com.donts.backend.agent.infrastructure.sandbox.e2b.E2bControlClient;
import com.donts.backend.agent.infrastructure.sandbox.e2b.E2bRuntime;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;

@EnabledIfEnvironmentVariable(named = "E2B_RENDERER_TEST", matches = "true")
class ArtifactRuntimeTest {
  final com.donts.backend.agent.application.serviceconfig.port.ToolServiceConnections connections =
      com.donts.backend.agent.ToolServiceFixtures.connections(
          System.getenv("TEST_E2B_API_KEY"), System.getenv("TEST_E2B_TEMPLATE_ID"));
  final E2bControlClient control =
      new E2bControlClient(
          connections,
          owner ->
              com.donts.backend.agent.infrastructure.serviceconfig.ToolServiceOutboundProxyResolver
                  .resolveFrom(connections, owner, false));
  final E2bArtifactRenderer renderer =
      new E2bArtifactRenderer(
          new E2bRuntime(
              connections,
              control,
              owner ->
                  com.donts.backend.agent.infrastructure.serviceconfig
                      .ToolServiceOutboundProxyResolver.resolveFrom(connections, owner, false)));
  final NativeArtifactSources sources = new NativeArtifactSources();

  @AfterEach
  void closeControl() {
    control.close();
  }

  @Test
  void actualMermaidParseRenderAndChinesePng() {
    var result =
        renderer.render(
            com.donts.backend.agent.ToolServiceFixtures.lease(),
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
                    com.donts.backend.agent.ToolServiceFixtures.lease(),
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
        renderer.render(
            com.donts.backend.agent.ToolServiceFixtures.lease(),
            ArtifactKind.DRAWIO,
            sources.validate(ArtifactKind.DRAWIO, xml, false));
    assertThat(result).extracting(RenderedPage::name).containsExactly("第一页", "第二页");
    assertThat(result.getFirst().png()).isNotEqualTo(result.getLast().png());
  }

  @Test
  void unknownShapeDoesNotSilentlyBecomeRectangle() {
    String xml = ArtifactSourceTest.model("A").replace("rounded=1;", "shape=notInstalledStencil;");
    assertThatThrownBy(
            () ->
                renderer.render(
                    com.donts.backend.agent.ToolServiceFixtures.lease(),
                    ArtifactKind.DRAWIO,
                    sources.validate(ArtifactKind.DRAWIO, xml, false)))
        .isInstanceOfSatisfying(
            ArtifactSourceException.class,
            e -> assertThat(e.getIssue().code()).isEqualTo("RENDER_CONTENT_FAILED"));
  }
}
