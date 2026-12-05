package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.application.content.artifact.dto.*;
import com.donts.backend.agent.infrastructure.content.render.*;
import com.donts.backend.agent.infrastructure.sandbox.*;
import com.donts.backend.agent.infrastructure.sandbox.e2b.E2bControlClient;
import com.donts.backend.agent.infrastructure.sandbox.e2b.E2bRuntime;
import java.util.*;
import org.junit.jupiter.api.Test;

class ArtifactRendererTest {
  @Test
  void pngBoundariesUseActualHeaderAndRejectWrongOrOversizedPayloads() {
    var output = new java.io.ByteArrayOutputStream();
    try {
      javax.imageio.ImageIO.write(
          new java.awt.image.BufferedImage(1, 1, java.awt.image.BufferedImage.TYPE_INT_ARGB),
          "png",
          output);
    } catch (java.io.IOException impossible) {
      throw new AssertionError(impossible);
    }
    byte[] png = output.toByteArray();
    assertThat(RenderLimits.check(png).width()).isEqualTo(1);
    assertThatThrownBy(() -> RenderLimits.check("not png".getBytes()))
        .isInstanceOf(ArtifactSourceException.class);
    byte[] forged = png.clone();
    forged[16] = 127;
    assertThatThrownBy(() -> RenderLimits.check(forged))
        .isInstanceOf(ArtifactSourceException.class);
  }

  @Test
  void unconfiguredRendererIsExplicitlyUnavailableAndNeverInventsAnImage() {
    var renderer =
        new E2bArtifactRenderer(
            new E2bRuntime(
                org.mockito.Mockito.mock(
                    com.donts.backend.agent.application.serviceconfig.port.ToolServiceConnections
                        .class),
                new E2bControlClient(
                    org.mockito.Mockito.mock(
                        com.donts.backend.agent.application.serviceconfig.port
                            .ToolServiceConnections.class),
                    owner -> java.util.Optional.empty()),
                owner -> java.util.Optional.empty()));
    assertThatThrownBy(
            () ->
                renderer.render(
                    com.donts.backend.agent.ToolServiceFixtures.lease(),
                    ArtifactKind.MERMAID,
                    new ValidatedSource("graph TD; A-->B", List.of(), List.of())))
        .isInstanceOfSatisfying(
            ArtifactSourceException.class,
            e -> assertThat(e.getIssue().code()).isEqualTo("RENDERER_UNAVAILABLE"));
  }
}
