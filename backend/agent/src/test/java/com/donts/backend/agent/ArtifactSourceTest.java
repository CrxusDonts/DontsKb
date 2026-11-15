package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.application.content.artifact.dto.ArtifactKind;
import com.donts.backend.agent.application.content.artifact.dto.ArtifactSourceException;
import com.donts.backend.agent.infrastructure.content.source.NativeArtifactSources;
import java.io.*;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.zip.*;
import org.junit.jupiter.api.Test;

class ArtifactSourceTest {
  final NativeArtifactSources sources = new NativeArtifactSources();

  static String model(String label) {
    return "<mxGraphModel><root><mxCell id='0'/><mxCell id='1' parent='0'/><mxCell id='a' value='"
        + label
        + "' style='rounded=1;' vertex='1' parent='1'><mxGeometry x='10' y='10' width='120' height='60' as='geometry'/></mxCell></root></mxGraphModel>";
  }

  static String compressed(String xml) throws Exception {
    byte[] encoded =
        URLEncoder.encode(xml, StandardCharsets.UTF_8)
            .replace("+", "%20")
            .getBytes(StandardCharsets.UTF_8);
    var out = new ByteArrayOutputStream();
    try (var deflate =
        new DeflaterOutputStream(out, new Deflater(Deflater.DEFAULT_COMPRESSION, true))) {
      deflate.write(encoded);
    }
    return Base64.getEncoder().encodeToString(out.toByteArray());
  }

  @Test
  void completeCompressedAndUncompressedPagesRetainEveryPageAndOriginalSource() throws Exception {
    String xml =
        "<mxfile><diagram id='one' name='第一页'>"
            + model("A")
            + "</diagram><diagram id='two' name='第二页'>"
            + compressed(model("B"))
            + "</diagram></mxfile>";
    var result = sources.validate(ArtifactKind.DRAWIO, xml, false);
    assertThat(result.source()).isEqualTo(xml);
    assertThat(result.pages()).extracting(p -> p.name()).containsExactly("第一页", "第二页");
    assertThat(result.pages().getFirst().xml()).contains("mxGraphModel", "id=\"a\"", "A");
    assertThat(result.pages().getLast().xml()).contains("B");
  }

  @Test
  void externalEntitiesAndExpansionBombsCannotReachXmlDecode() throws Exception {
    assertCode(
        "DIAGRAM_DTD_FORBIDDEN",
        "<!DOCTYPE mxGraphModel [<!ENTITY xxe SYSTEM 'file:///etc/passwd'>]><mxGraphModel>&xxe;</mxGraphModel>");
    String bomb = compressed("<mxGraphModel>" + "x".repeat(9 * 1024 * 1024) + "</mxGraphModel>");
    assertCode(
        "DIAGRAM_DECOMPRESSION_LIMIT",
        "<mxfile><diagram id='bomb'>" + bomb + "</diagram></mxfile>");
  }

  @Test
  void duplicateIdentitiesDanglingReferencesAndUnknownXmlElementsAreRejected() {
    assertCode("DIAGRAM_ID_INVALID", model("A").replace("id='a'", "id='1'"));
    assertCode("DIAGRAM_REFERENCE_INVALID", model("A").replace("parent='1'", "parent='missing'"));
    assertCode(
        "DIAGRAM_XML_ELEMENT_INVALID",
        model("A").replace("<root>", "<root><script>alert(1)</script>"));
    assertCode(
        "DIAGRAM_ID_INVALID",
        "<mxfile><diagram id='same'>"
            + model("A")
            + "</diagram><diagram id='same'>"
            + model("B")
            + "</diagram></mxfile>");
  }

  @Test
  void remoteResourcesUnsafeLabelsAndNonFiniteGeometryAreExplicitlyRejected() {
    assertCode(
        "DIAGRAM_EXTERNAL_RESOURCE_FORBIDDEN",
        model("A").replace("style='rounded=1;'", "style='image=https://example.org/private.png;'"));
    assertCode(
        "DIAGRAM_EXTERNAL_RESOURCE_FORBIDDEN",
        model("&lt;img src=&quot;https://example.org/image.png&quot;&gt;"));
    assertCode("DIAGRAM_GEOMETRY_INVALID", model("A").replace("width='120'", "width='Infinity'"));
  }

  @Test
  void graphWrapperLinksCannotCarryActiveProtocols() {
    String graph =
        model("A")
            .replace(
                "<mxCell id='a'",
                "<object id='wrapper' link='java&#x09;script:alert(1)'><mxCell id='a'")
            .replace("</root>", "</object></root>");
    assertCode("DIAGRAM_EXTERNAL_RESOURCE_FORBIDDEN", graph);
    assertCode(
        "DIAGRAM_EXTERNAL_RESOURCE_FORBIDDEN",
        model("&lt;a href=&quot;java&#x09;script:alert(1)&quot;&gt;bad&lt;/a&gt;"));
  }

  @Test
  void htmlIsValidatedWithoutExecutingOrRewritingItsSourceAndDeclaresItsLimits() {
    String html =
        "<!doctype html><html><head><title>作品</title></head><body><script>throw new Error('not executed')</script><h1>保留</h1><img src='https://example.org/image.png'></body></html>";
    var result = sources.validate(ArtifactKind.HTML, html, false);
    assertThat(result.source()).isEqualTo(html);
    assertThat(result.pages()).isEmpty();
    assertThat(result.warnings())
        .anySatisfy(w -> assertThat(w.code()).isEqualTo("HTML_STRUCTURE_ONLY"));
    assertThat(result.warnings())
        .anySatisfy(w -> assertThat(w.code()).isEqualTo("HTML_EXTERNAL_RESOURCES_BLOCKED"));
    assertThatThrownBy(() -> sources.validate(ArtifactKind.HTML, "<h1>fragment</h1>", false))
        .isInstanceOfSatisfying(
            ArtifactSourceException.class,
            e -> assertThat(e.getIssue().code()).isEqualTo("HTML_DOCUMENT_REQUIRED"));
  }

  @Test
  void invalidUnicodeNulAndSourceBudgetsAreRejectedBeforeRendering() {
    assertThatThrownBy(() -> sources.validate(ArtifactKind.HTML, "\ud800", false))
        .isInstanceOfSatisfying(
            ArtifactSourceException.class,
            e -> assertThat(e.getIssue().code()).isEqualTo("SOURCE_ENCODING_INVALID"));
    assertCode("SOURCE_ENCODING_INVALID", model("\0"));
    assertThatThrownBy(() -> sources.validate(ArtifactKind.MERMAID, "x".repeat(50001), false))
        .isInstanceOfSatisfying(
            ArtifactSourceException.class,
            e -> assertThat(e.getIssue().code()).isEqualTo("SOURCE_BUDGET_EXCEEDED"));
  }

  @Test
  void malformedGraphStructureCannotBeSilentlyPartiallyDecoded() {
    assertCode(
        "DIAGRAM_XML_ELEMENT_INVALID",
        model("A").replace("</mxGraphModel>", "<root/></mxGraphModel>"));
    assertCode(
        "DIAGRAM_XML_ELEMENT_INVALID",
        model("A").replace("<root>", "<root><mxPoint x='1' y='2'/>"));
    assertCode(
        "DIAGRAM_XML_ELEMENT_INVALID",
        "<mxfile><diagram id='one'>ignored-compressed-source" + model("A") + "</diagram></mxfile>");
  }

  void assertCode(String code, String xml) {
    assertThatThrownBy(() -> sources.validate(ArtifactKind.DRAWIO, xml, false))
        .isInstanceOfSatisfying(
            ArtifactSourceException.class, e -> assertThat(e.getIssue().code()).isEqualTo(code));
  }
}
