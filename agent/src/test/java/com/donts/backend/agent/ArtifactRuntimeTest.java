package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.application.content.artifact.dto.*;
import com.donts.backend.agent.infrastructure.content.render.*;
import com.donts.backend.agent.infrastructure.content.source.*;
import com.donts.backend.agent.infrastructure.sandbox.*;
import com.donts.backend.agent.infrastructure.sandbox.e2b.E2bControlClient;
import com.donts.backend.agent.infrastructure.sandbox.e2b.E2bRuntime;
import com.donts.backend.agent.infrastructure.sandbox.shared.SandboxProperties;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;

@EnabledIfEnvironmentVariable(named = "E2B_RENDERER_TEST", matches = "true")
class ArtifactRuntimeTest {
  final SandboxProperties properties = properties();
  final E2bControlClient control = new E2bControlClient(properties);
  final E2bArtifactRenderer renderer = new E2bArtifactRenderer(new E2bRuntime(properties, control));
  final NativeArtifactSources sources = new NativeArtifactSources();

  static SandboxProperties properties() {
    SandboxProperties properties = new SandboxProperties();
    properties.setE2bApiKey(System.getenv("E2B_SANDBOX_API_KEY"));
    properties.setTemplateId(System.getenv("BACKEND_AGENT_SANDBOX_TEMPLATE_ID"));
    return properties;
  }

  @AfterEach
  void closeControl() {
    control.close();
  }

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
}
