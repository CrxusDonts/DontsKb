package com.donts.backend.agent.infrastructure.content.source;

import static com.donts.backend.agent.infrastructure.content.source.NativeArtifactSources.issue;

import com.donts.backend.agent.application.content.artifact.dto.*;
import java.io.*;
import java.net.URLDecoder;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.zip.*;
import javax.xml.XMLConstants;
import javax.xml.parsers.*;
import javax.xml.transform.*;
import javax.xml.transform.dom.DOMSource;
import javax.xml.transform.stream.StreamResult;
import org.w3c.dom.*;
import org.xml.sax.*;
import org.xml.sax.helpers.DefaultHandler;

/**
 * 读取图源的全部页面，支持受限 XML 和压缩格式。
 */
final class DrawioSourceReader {
  /**
   * 图形cell协议标签名。
   */
  private static final String TAG_CELL = "mxCell";

  /**
   * 唯一根容器标签名。
   */
  private static final String TAG_ROOT = "root";

  /**
   * 图模型容器标签名。
   */
  private static final String TAG_MODEL = "mxGraphModel";

  /**
   * 多页文档根标签名。
   */
  private static final String TAG_MXFILE = "mxfile";

  /**
   * 单页节点标签名。
   */
  private static final String TAG_DIAGRAM = "diagram";

  /**
   * 父级关系属性名。
   */
  private static final String ATTR_PARENT = "parent";

  /**
   * 元素标识属性名。
   */
  private static final String ATTR_ID = "id";

  /**
   * 事件属性前缀。
   */
  private static final String EVENT_ATTR_PREFIX = "on";

  /**
   * 几何数值属性名称集合。
   */
  private static final Set<String> GEOMETRY_ATTRS = Set.of("x", "y", "width", "height", "dx", "dy");

  /**
   * 全作品解压后XML总字节。
   */
  private int expanded;

  /**
   * 全作品累计cell数量。
   */
  private int cells;

  private static Document parse(String xml) {
    String upper = xml.toUpperCase(Locale.ROOT);
    if (upper.contains("<!DOCTYPE") || upper.contains("<!ENTITY")) {
      throw issue(ArtifactIssueCode.DIAGRAM_DTD_FORBIDDEN, "图源不能声明DTD或实体。");
    }
    try {
      DocumentBuilderFactory factory = DocumentBuilderFactory.newInstance();
      factory.setFeature(XMLConstants.FEATURE_SECURE_PROCESSING, true);
      factory.setFeature("http://apache.org/xml/features/disallow-doctype-decl", true);
      factory.setFeature("http://xml.org/sax/features/external-general-entities", false);
      factory.setFeature("http://xml.org/sax/features/external-parameter-entities", false);
      factory.setAttribute(XMLConstants.ACCESS_EXTERNAL_DTD, "");
      factory.setAttribute(XMLConstants.ACCESS_EXTERNAL_SCHEMA, "");
      factory.setAttribute("jdk.xml.maxElementDepth", "64");
      factory.setXIncludeAware(false);
      factory.setExpandEntityReferences(false);
      DocumentBuilder builder = factory.newDocumentBuilder();
      builder.setEntityResolver(
          (publicId, systemId) -> {
            throw new SAXException("external entity denied");
          });
      builder.setErrorHandler(
          new DefaultHandler() {
            @Override
            public void error(SAXParseException e) throws SAXException {
              throw e;
            }

            @Override
            public void fatalError(SAXParseException e) throws SAXException {
              throw e;
            }
          });
      return builder.parse(new InputSource(new StringReader(xml)));
    } catch (ParserConfigurationException failure) {
      throw new IllegalStateException("Secure XML parser unavailable", failure);
    } catch (SAXException | IOException invalid) {
      throw issue(ArtifactIssueCode.DIAGRAM_XML_INVALID, "XML无法解析，请检查完整标签、属性和转义。");
    }
  }

  private static String inflate(String encoded) {
    try {
      byte[] compressed = Base64.getDecoder().decode(encoded.replaceAll("\\s+", ""));
      ByteArrayOutputStream output = new ByteArrayOutputStream();
      try (InputStream input =
          new InflaterInputStream(new ByteArrayInputStream(compressed), new Inflater(true))) {
        byte[] buffer = new byte[8192];
        int count;
        while ((count = input.read(buffer)) >= 0) {
          if (output.size() + count > 8 * 1024 * 1024) {
            throw issue(ArtifactIssueCode.DIAGRAM_DECOMPRESSION_LIMIT, "压缩页解压后超过8MiB。");
          }
          output.write(buffer, 0, count);
        }
      }
      String escaped =
          StandardCharsets.UTF_8
              .newDecoder()
              .decode(ByteBuffer.wrap(output.toByteArray()))
              .toString();
      String xml = URLDecoder.decode(escaped.replace("+", "%2B"), StandardCharsets.UTF_8);
      if (xml.getBytes(StandardCharsets.UTF_8).length > 8 * 1024 * 1024) {
        throw issue(ArtifactIssueCode.DIAGRAM_DECOMPRESSION_LIMIT, "压缩页解压后超过8MiB。");
      }
      return xml;
    } catch (IllegalArgumentException | IOException invalid) {
      throw issue(
          ArtifactIssueCode.DIAGRAM_COMPRESSED_INVALID, "压缩页面不是有效Base64/raw-DEFLATE/UTF-8图源。");
    }
  }

  private static void validateStructure(Element model) {
    List<Element> roots = children(model);
    if (roots.size() != 1 || !roots.getFirst().getTagName().equals(TAG_ROOT)) {
      throw issue(ArtifactIssueCode.DIAGRAM_XML_ELEMENT_INVALID, "完整模型必须恰有一个root，不能丢弃额外模型。");
    }
    for (Element element : children(roots.getFirst())) {
      if (!element.getTagName().equals(TAG_CELL)
          && (!Set.of("Object", "object", "UserObject").contains(element.getTagName())
              || children(element).size() != 1
              || !children(element).getFirst().getTagName().equals(TAG_CELL))) {
        throw issue(ArtifactIssueCode.DIAGRAM_XML_ELEMENT_INVALID, "root只可包含cell或单cell对象包装。");
      }
    }
  }

  private static void validateReferences(Map<String, Element> ids) {
    for (Element cell : ids.values()) {
      for (String key : List.of(ATTR_PARENT, "source", "target")) {
        if (cell.hasAttribute(key) && !ids.containsKey(cell.getAttribute(key))) {
          throw issue(
              ArtifactIssueCode.DIAGRAM_REFERENCE_INVALID, "parent/source/target必须引用同页已有cell。");
        }
      }
      Set<String> ancestors = new HashSet<>();
      Element current = cell;
      while (current.hasAttribute(ATTR_PARENT)) {
        String parent = current.getAttribute(ATTR_PARENT);
        if (!ancestors.add(parent) || !ids.containsKey(parent)) {
          throw issue(ArtifactIssueCode.DIAGRAM_REFERENCE_INVALID, "cell父关系必须有效且不能形成循环。");
        }
        current = ids.get(parent);
      }
    }
  }

  private static void validateAttributes(Element element) {
    NamedNodeMap attributes = element.getAttributes();
    for (int i = 0; i < attributes.getLength(); i++) {
      Node attribute = attributes.item(i);
      String key = attribute.getNodeName();
      String value = attribute.getNodeValue();
      if (key.toLowerCase(Locale.ROOT).startsWith(EVENT_ATTR_PREFIX)) {
        throw issue(ArtifactIssueCode.DIAGRAM_EXTERNAL_RESOURCE_FORBIDDEN, "图源不能含事件执行属性。");
      }
      if (key.equalsIgnoreCase("link") || key.equalsIgnoreCase("href")) {
        DrawioResources.link(value);
      }
      if (key.equals("style")) {
        DrawioResources.style(value);
      }
      if (key.equals("value") || key.equals("label")) {
        DrawioResources.label(value);
      }
      if (GEOMETRY_ATTRS.contains(key)) {
        try {
          double number = Double.parseDouble(value);
          if (!Double.isFinite(number) || Math.abs(number) > 1000000) {
            throw new NumberFormatException();
          }
        } catch (NumberFormatException invalid) {
          throw issue(ArtifactIssueCode.DIAGRAM_GEOMETRY_INVALID, "图形坐标或尺寸必须是有界有限数值。");
        }
      }
    }
  }

  private static List<Element> children(Element element) {
    List<Element> result = new ArrayList<>();
    for (Node node = element.getFirstChild(); node != null; node = node.getNextSibling()) {
      if (node instanceof Element child) {
        result.add(child);
      }
    }
    return result;
  }

  private static String encode(Element element) {
    try {
      TransformerFactory factory = TransformerFactory.newInstance();
      factory.setFeature(XMLConstants.FEATURE_SECURE_PROCESSING, true);
      factory.setAttribute(XMLConstants.ACCESS_EXTERNAL_DTD, "");
      factory.setAttribute(XMLConstants.ACCESS_EXTERNAL_STYLESHEET, "");
      Transformer transformer = factory.newTransformer();
      transformer.setOutputProperty(OutputKeys.OMIT_XML_DECLARATION, "yes");
      StringWriter output = new StringWriter();
      transformer.transform(new DOMSource(element), new StreamResult(output));
      return output.toString();
    } catch (TransformerException invalid) {
      throw issue(ArtifactIssueCode.DIAGRAM_XML_INVALID, "无法序列化完整页面。");
    }
  }

  List<SourcePage> pages(String source) {
    Document document = parse(source);
    Element root = document.getDocumentElement();
    List<SourcePage> result = new ArrayList<>();
    Set<String> pageIds = new HashSet<>();
    if (root.getTagName().equals(TAG_MODEL)) {
      validate(root);
      result.add(new SourcePage("第1页", encode(root)));
      return result;
    }
    if (!root.getTagName().equals(TAG_MXFILE)) {
      throw issue(ArtifactIssueCode.DIAGRAM_XML_ELEMENT_INVALID, "图源根必须是mxfile或mxGraphModel。");
    }
    for (Element page : children(root)) {
      if (!page.getTagName().equals(TAG_DIAGRAM)) {
        throw issue(ArtifactIssueCode.DIAGRAM_XML_ELEMENT_INVALID, "mxfile只能包含diagram页面。");
      }
      String id = page.getAttribute(ATTR_ID);
      if (id.isBlank() || !pageIds.add(id)) {
        throw issue(ArtifactIssueCode.DIAGRAM_ID_INVALID, "页面身份必须非空且唯一。");
      }
      if (result.size() >= 10) {
        throw issue(ArtifactIssueCode.DIAGRAM_PAGE_LIMIT, "单作品最多10页，不能静默删页。");
      }
      List<Element> models = children(page);
      Element model;
      if (models.isEmpty()) {
        model = parse(inflate(page.getTextContent())).getDocumentElement();
      } else {
        for (Node part = page.getFirstChild(); part != null; part = part.getNextSibling()) {
          if (part instanceof Text text && !text.getTextContent().isBlank()) {
            throw issue(ArtifactIssueCode.DIAGRAM_XML_ELEMENT_INVALID, "页面不能同时携带压缩文本与内联模型。");
          }
        }
        if (models.size() != 1) {
          throw issue(ArtifactIssueCode.DIAGRAM_XML_ELEMENT_INVALID, "每个页面只能有一个完整模型。");
        }
        model = models.getFirst();
      }
      validate(model);
      String xml = encode(model);
      expanded += xml.getBytes(StandardCharsets.UTF_8).length;
      if (expanded > 8 * 1024 * 1024) {
        throw issue(ArtifactIssueCode.DIAGRAM_DECOMPRESSION_LIMIT, "全作品解压后XML超过8MiB。");
      }
      result.add(
          new SourcePage(
              page.hasAttribute("name")
                  ? page.getAttribute("name")
                  : "第" + (result.size() + 1) + "页",
              xml));
    }
    if (result.isEmpty()) {
      throw issue(ArtifactIssueCode.DIAGRAM_PAGE_LIMIT, "图源没有任何完整页面。");
    }
    return List.copyOf(result);
  }

  private void validate(Element model) {
    if (!model.getTagName().equals(TAG_MODEL)) {
      throw issue(ArtifactIssueCode.DIAGRAM_XML_ELEMENT_INVALID, "页面必须包含完整mxGraphModel。");
    }
    validateStructure(model);
    Map<String, Element> ids = new LinkedHashMap<>();
    ArrayDeque<Element> pending = new ArrayDeque<>();
    pending.push(model);
    boolean visible = false;
    int elements = 0;
    Set<String> allowed =
        Set.of(
            TAG_MODEL,
            TAG_ROOT,
            TAG_CELL,
            "mxGeometry",
            "mxPoint",
            "mxRectangle",
            "Array",
            "Object",
            "object",
            "UserObject");
    while (!pending.isEmpty()) {
      Element element = pending.pop();
      if (++elements > 20000 || !allowed.contains(element.getTagName())) {
        throw issue(ArtifactIssueCode.DIAGRAM_XML_ELEMENT_INVALID, "图源包含不受支持的XML元素或结构过大。");
      }
      validateAttributes(element);
      if (element.getTagName().equals(TAG_CELL)) {
        if (++cells > 5000) {
          throw issue(ArtifactIssueCode.DIAGRAM_CELL_LIMIT, "作品累计最多5000个cell。");
        }
        String id = element.getAttribute(ATTR_ID);
        if (id.isBlank() && element.getParentNode() instanceof Element parent) {
          id = parent.getAttribute(ATTR_ID);
        }
        if (id.isBlank() || id.length() > 200 || ids.putIfAbsent(id, element) != null) {
          throw issue(ArtifactIssueCode.DIAGRAM_ID_INVALID, "同页cell身份必须非空且唯一。");
        }
        visible |=
            element.getAttribute("vertex").equals("1") || element.getAttribute("edge").equals("1");
      }
      for (Element child : children(element)) {
        pending.push(child);
      }
    }
    validateReferences(ids);
    if (!visible) {
      throw issue(ArtifactIssueCode.DIAGRAM_EMPTY, "图源没有可见节点或连线。");
    }
  }
}
