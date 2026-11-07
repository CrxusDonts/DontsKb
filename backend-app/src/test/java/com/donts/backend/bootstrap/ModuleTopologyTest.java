package com.donts.backend.bootstrap;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import javax.xml.XMLConstants;
import javax.xml.parsers.DocumentBuilderFactory;
import org.junit.jupiter.api.Test;
import org.w3c.dom.Node;
import org.w3c.dom.NodeList;

class ModuleTopologyTest {
  @Test
  void reactorKeepsBusinessBoundariesInsteadOfOneModulePerFeatureOrLayer() throws Exception {
    DocumentBuilderFactory xml = DocumentBuilderFactory.newInstance();
    xml.setFeature(XMLConstants.FEATURE_SECURE_PROCESSING, true);
    xml.setAttribute(XMLConstants.ACCESS_EXTERNAL_DTD, "");
    xml.setAttribute(XMLConstants.ACCESS_EXTERNAL_SCHEMA, "");
    NodeList children =
        xml.newDocumentBuilder()
            .parse(Path.of("..", "pom.xml").toFile())
            .getDocumentElement()
            .getElementsByTagName("modules")
            .item(0)
            .getChildNodes();
    List<String> modules = new ArrayList<>();
    for (int index = 0; index < children.getLength(); index++) {
      Node child = children.item(index);
      if (child.getNodeName().equals("module")) {
        modules.add(child.getTextContent().strip());
      }
    }
    assertThat(modules)
        .containsExactly(
            "common", "identity", "asset", "knowledge", "capture", "blog", "agent", "backend-app");
  }
}
