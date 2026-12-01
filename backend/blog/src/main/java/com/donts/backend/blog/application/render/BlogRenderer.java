package com.donts.backend.blog.application.render;

import com.donts.backend.blog.domain.model.ContentProjection;
import com.donts.backend.blog.domain.model.Heading;
import com.donts.backend.blog.domain.model.MediaBinding;
import com.donts.backend.blog.domain.model.PostRecord;
import com.donts.backend.blog.domain.model.ProjectionWarning;
import com.donts.backend.blog.domain.model.PublishingRules;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.api.content.TiptapAttributes;
import com.donts.backend.knowledge.api.content.TiptapNodes;
import com.donts.backend.knowledge.domain.content.editor.model.EditorMark;
import com.donts.backend.knowledge.domain.content.editor.model.EditorMarkType;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNodeType;
import com.donts.backend.knowledge.domain.content.editor.model.media.AssetImageNode;
import com.donts.backend.knowledge.domain.content.editor.model.media.AttachmentNode;
import com.donts.backend.knowledge.domain.content.editor.model.media.DiagramNode;
import com.donts.backend.knowledge.domain.content.editor.model.media.HtmlEmbedNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.HeadingNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.InternalLinkNode;
import com.donts.backend.knowledge.domain.content.model.ContentLinkRules;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import java.io.StringWriter;
import java.net.URI;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.*;
import javax.xml.XMLConstants;
import javax.xml.parsers.DocumentBuilderFactory;
import javax.xml.parsers.ParserConfigurationException;
import javax.xml.transform.OutputKeys;
import javax.xml.transform.Transformer;
import javax.xml.transform.TransformerException;
import javax.xml.transform.TransformerFactory;
import javax.xml.transform.dom.DOMSource;
import javax.xml.transform.stream.StreamResult;
import org.springframework.stereotype.Component;
import org.w3c.dom.Document;
import org.w3c.dom.Element;
import org.w3c.dom.Node;

/**
 * 用 JDK DOM 构造公开正文；已隔离的 HTML 作品只写入沙箱框架的属性。
 */
@Component
public class BlogRenderer {
  /**
   * HTML链接元素；独立于原生link样式编码。
   */
  private static final String HTML_LINK = "a";

  /**
   * HTML链接目标属性；独立于输入正文属性名。
   */
  private static final String HTML_HREF = "href";

  /**
   * HTML代码元素，同时用于行内代码和代码块。
   */
  private static final String HTML_CODE = "code";

  /**
   * HTML加粗元素。
   */
  private static final String HTML_STRONG = "strong";

  /**
   * HTML斜体元素。
   */
  private static final String HTML_EM = "em";

  /**
   * HTML删除线元素。
   */
  private static final String HTML_STRIKE = "s";

  /**
   * HTML下划线元素。
   */
  private static final String HTML_UNDERLINE = "u";

  /**
   * HTML高亮元素。
   */
  private static final String HTML_MARK = "mark";

  /**
   * HTML通用行内包装元素。
   */
  private static final String HTML_SPAN = "span";

  /**
   * 所有可见块共享身份与布局，格式专属属性由各格式方法负责。
   */
  private static void attributes(EditorNode node, Element output) {
    if (node.blockId() != null) {
      output.setAttribute("id", anchor(node.blockId()));
    }
    Map<String, Object> attrs = TiptapNodes.attributes(node);
    if (attrs != null) {
      layoutAttributes(node.type(), attrs, output);
    }
  }

  /**
   * 布局样式以原有顺序输出，保留文字对齐、媒体尺寸和分栏比例。
   */
  private static void layoutAttributes(
      EditorNodeType type, Map<String, Object> attrs, Element output) {
    StringBuilder style = new StringBuilder();
    for (String name : List.of(TiptapAttributes.TEXT_ALIGN, TiptapAttributes.ALIGNMENT)) {
      if (attrs.get(name) != null) {
        style.append("text-align:").append(attrs.get(name)).append(';');
      }
    }
    if (attrs.get(TiptapAttributes.WIDTH_PERCENT) != null) {
      style.append("width:").append(attrs.get(TiptapAttributes.WIDTH_PERCENT)).append("%;");
    }
    if (type != EditorNodeType.HTML_EMBED && attrs.get(TiptapAttributes.BLOCK_HEIGHT) != null) {
      style
          .append("max-height:")
          .append(attrs.get(TiptapAttributes.BLOCK_HEIGHT))
          .append("px;overflow:auto;");
    }
    if (type == EditorNodeType.COLUMNS) {
      style.append("display:grid;grid-template-columns:");
      for (Object ratio : (List<?>) attrs.get(TiptapAttributes.RATIOS)) {
        style.append(ratio).append("fr ");
      }
      style.append(';');
    }
    if (!style.isEmpty()) {
      output.setAttribute("style", style.toString());
    }
  }

  private static String inlineText(EditorNode node) {
    StringBuilder result = new StringBuilder();
    for (EditorNode child : node.children()) {
      if (child.text() != null) {
        result.append(child.text());
      } else if (child instanceof InternalLinkNode link) {
        result.append(link.attributes().label().value());
      }
    }
    return result.toString();
  }

  private static Element element(Context context, String tag, Node parent) {
    Element element = context.document().createElement(tag);
    parent.appendChild(element);
    return element;
  }

  private static String documentTarget(String href) {
    try {
      URI uri = URI.create(href);
      if (uri.isAbsolute()) {
        return null;
      }
      String path = uri.getPath();
      return path != null && path.matches("/documents/[0-9a-fA-F-]{36}")
          ? path.substring(11)
          : null;
    } catch (IllegalArgumentException _) {
      return null;
    }
  }

  private static String publicHref(String href, Context context) {
    String target = documentTarget(href);
    if (target == null) {
      return ContentLinkRules.isSafeHref(href) ? href : null;
    }
    String link = context.links().get(target);
    if (link == null) {
      context.warnings().add(ProjectionWarning.PRIVATE_LINK_AS_TEXT);
      return null;
    }
    String query = URI.create(href).getRawQuery();
    if (query != null) {
      for (String parameter : query.split("&")) {
        if (parameter.startsWith("block=") && parameter.length() > 6) {
          return link
              + "#"
              + anchor(URLDecoder.decode(parameter.substring(6), StandardCharsets.UTF_8));
        }
      }
    }
    return link;
  }

  private static String anchor(String blockId) {
    try {
      return "block-"
          + HexFormat.of()
              .formatHex(
                  MessageDigest.getInstance("SHA-256")
                      .digest(blockId.getBytes(StandardCharsets.UTF_8)))
              .substring(0, 24);
    } catch (NoSuchAlgorithmException _) {
      throw new BusinessException(ErrorCode.INTERNAL_ERROR);
    }
  }

  public static Document document() throws ParserConfigurationException {
    DocumentBuilderFactory factory = DocumentBuilderFactory.newDefaultInstance();
    factory.setFeature(XMLConstants.FEATURE_SECURE_PROCESSING, true);
    factory.setAttribute(XMLConstants.ACCESS_EXTERNAL_DTD, "");
    factory.setAttribute(XMLConstants.ACCESS_EXTERNAL_SCHEMA, "");
    return factory.newDocumentBuilder().newDocument();
  }

  public static String serialize(Document document, boolean html) throws TransformerException {
    TransformerFactory factory = TransformerFactory.newDefaultInstance();
    factory.setFeature(XMLConstants.FEATURE_SECURE_PROCESSING, true);
    factory.setAttribute(XMLConstants.ACCESS_EXTERNAL_DTD, "");
    factory.setAttribute(XMLConstants.ACCESS_EXTERNAL_STYLESHEET, "");
    Transformer transformer = factory.newTransformer();
    transformer.setOutputProperty(OutputKeys.METHOD, html ? "html" : "xml");
    transformer.setOutputProperty(OutputKeys.OMIT_XML_DECLARATION, html ? "yes" : "no");
    transformer.setOutputProperty(OutputKeys.ENCODING, "UTF-8");
    StringWriter output = new StringWriter();
    transformer.transform(new DOMSource(document), new StreamResult(output));
    return output.toString();
  }

  private static Object attribute(EditorNode node, String name) {
    Map<String, Object> attributes = TiptapNodes.attributes(node);
    return attributes == null ? null : attributes.get(name);
  }

  public ContentProjection render(
      DocumentContent content,
      String mediaPrefix,
      List<MediaBinding> resources,
      List<PostRecord> targets,
      String siteKey,
      Map<String, BlogHtmlEmbed> inlineHtml) {
    try {
      Document document = document();
      Element root = document.createElement("article");
      document.appendChild(root);
      Map<String, MediaBinding> media = new LinkedHashMap<>();
      for (MediaBinding binding : resources) {
        media.put(binding.assetId(), binding);
      }
      Map<String, String> links = new LinkedHashMap<>();
      for (PostRecord target : targets) {
        links.put(
            target.sourceDocumentId(),
            PublishingRules.PUBLIC_BLOG_PATH_PREFIX + siteKey + "/" + target.fixedSlug());
      }
      Context context =
          new Context(
              document,
              mediaPrefix,
              media,
              links,
              inlineHtml,
              new ArrayList<>(),
              new LinkedHashSet<>());
      nativeNode(content.editor(), root, context);
      String html = serialize(document, true);
      if (!inlineHtml.isEmpty()
          && html.getBytes(StandardCharsets.UTF_8).length
              > PublishingRules.MAX_EMBEDDED_PROJECTION_BYTES) {
        throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
      }
      List<String> warningCodes =
          context.warnings().stream().map(ProjectionWarning::getCode).toList();
      return new ContentProjection(html, content.plainText(), context.headings(), warningCodes);
    } catch (BusinessException failure) {
      throw failure;
    } catch (ParserConfigurationException | TransformerException | RuntimeException _) {
      throw new BusinessException(ErrorCode.INTERNAL_ERROR);
    }
  }

  public List<String> internalTargets(DocumentContent content) {
    Set<String> ids = new LinkedHashSet<>();
    List<EditorNode> pending = new ArrayList<>();
    pending.add(content.editor());
    for (int index = 0; index < pending.size(); index++) {
      EditorNode node = pending.get(index);
      pending.addAll(node.children());
      if (node instanceof InternalLinkNode link) {
        ids.add(link.attributes().targetDocumentId().value());
      }
      for (EditorMark mark : node.styles()) {
        if (EditorMarkType.findByCode(mark.type()).orElse(null) == EditorMarkType.LINK) {
          String target = documentTarget((String) mark.attrs().get(TiptapAttributes.HREF));
          if (target != null) {
            ids.add(target);
          }
        }
      }
    }
    return List.copyOf(ids);
  }

  /**
   * 按完整HTML格式职责分派；具体格式负责自身属性和子节点顺序。
   */
  private void nativeNode(EditorNode node, Node parent, Context context) {
    if (node instanceof InternalLinkNode link) {
      internalLink(link, parent, context);
      return;
    }
    if (node instanceof HeadingNode heading) {
      heading(heading, parent, context);
      return;
    }
    switch (node.type()) {
      case DOC -> {
        for (EditorNode child : node.children()) {
          nativeNode(child, parent, context);
        }
      }
      case TEXT -> styledText(node, parent, context);
      case ASSET_IMAGE, ATTACHMENT, HTML_EMBED, DIAGRAM -> resource(node, parent, context);
      case TABLE, TABLE_ROW, TABLE_HEADER, TABLE_CELL -> table(node, parent, context);
      case TASK_ITEM -> taskItem(node, parent, context);
      case CODE_BLOCK -> codeBlock(node, parent, context);
      default -> block(node, parent, context);
    }
  }

  /**
   * 一个文字run保留原有样式嵌套顺序，最后由DOM转义文字。
   */
  private void styledText(EditorNode node, Node parent, Context context) {
    Node wrapper = parent;
    for (EditorMark mark : node.styles()) {
      wrapper = styleWrapper(mark, wrapper, context);
    }
    wrapper.appendChild(context.document().createTextNode(node.text()));
  }

  /**
   * 一种文字样式包含安全链接和颜色规则，未公开链接只去除包装。
   */
  private Node styleWrapper(EditorMark mark, Node parent, Context context) {
    Optional<EditorMarkType> markType = EditorMarkType.findByCode(mark.type());
    if (markType.isEmpty()) {
      return element(context, HTML_SPAN, parent);
    }
    EditorMarkType type = markType.get();
    if (type == EditorMarkType.LINK) {
      String href = publicHref((String) mark.attrs().get(TiptapAttributes.HREF), context);
      if (href == null) {
        return parent;
      }
      Element link = element(context, HTML_LINK, parent);
      link.setAttribute(HTML_HREF, href);
      link.setAttribute("rel", "noopener noreferrer nofollow");
      return link;
    }
    String tag =
        switch (type) {
          case BOLD -> HTML_STRONG;
          case ITALIC -> HTML_EM;
          case STRIKE -> HTML_STRIKE;
          case UNDERLINE -> HTML_UNDERLINE;
          case CODE -> HTML_CODE;
          case HIGHLIGHT -> HTML_MARK;
          case TEXT_COLOR, LINK -> HTML_SPAN;
        };
    Element style = element(context, tag, parent);
    if ((type == EditorMarkType.HIGHLIGHT || type == EditorMarkType.TEXT_COLOR)
        && mark.attrs() != null
        && mark.attrs().get(TiptapAttributes.COLOR) instanceof String color) {
      style.setAttribute(
          "style", (type == EditorMarkType.HIGHLIGHT ? "background-color:" : "color:") + color);
    }
    return style;
  }

  /**
   * 原生内部链接只指向已公开页面，私有目标保留转义后的显示文字。
   */
  private void internalLink(InternalLinkNode link, Node parent, Context context) {
    String url = context.links().get(link.attributes().targetDocumentId().value());
    Node holder = parent;
    if (url != null) {
      if (link.attributes().targetBlockId().value() != null) {
        url += "#" + anchor(link.attributes().targetBlockId().value());
      }
      Element output = element(context, HTML_LINK, parent);
      output.setAttribute(HTML_HREF, url);
      holder = output;
    } else {
      context.warnings().add(ProjectionWarning.PRIVATE_LINK_AS_TEXT);
    }
    holder.appendChild(context.document().createTextNode(link.attributes().label().value()));
  }

  /**
   * 标题同时形成稳定锚点、公开目录和按原顺序渲染的行内内容。
   */
  private void heading(HeadingNode heading, Node parent, Context context) {
    Element output = element(context, "h" + heading.level(), parent);
    attributes(heading, output);
    String anchor = anchor(heading.blockId());
    output.setAttribute("id", anchor);
    context.headings().add(new Heading(anchor, inlineText(heading), heading.level()));
    for (EditorNode child : heading.children()) {
      nativeNode(child, output, context);
    }
  }

  /**
   * 转换普通块和容器时保留标签、列表编号和提示块含义。
   */
  private void block(EditorNode node, Node parent, Context context) {
    String tag =
        switch (node.type()) {
          case PARAGRAPH -> "p";
          case BLOCKQUOTE -> "blockquote";
          case BULLET_LIST, TASK_LIST -> "ul";
          case ORDERED_LIST -> "ol";
          case LIST_ITEM -> "li";
          case HORIZONTAL_RULE -> "hr";
          case HARD_BREAK -> "br";
          case DETAILS -> "details";
          case DETAILS_SUMMARY -> "summary";
          case CALLOUT -> "aside";
          default -> "div";
        };
    Element output = element(context, tag, parent);
    attributes(node, output);
    Map<String, Object> attrs = TiptapNodes.attributes(node);
    if (node.type() == EditorNodeType.ORDERED_LIST && attrs != null) {
      if (attrs.get(TiptapAttributes.START) != null) {
        output.setAttribute("start", attrs.get(TiptapAttributes.START).toString());
      }
      if (attrs.get(TiptapAttributes.LIST_TYPE) != null) {
        output.setAttribute("type", attrs.get(TiptapAttributes.LIST_TYPE).toString());
      }
    }
    if (node.type() == EditorNodeType.CALLOUT) {
      output.setAttribute("data-kind", (String) attrs.get(TiptapAttributes.KIND));
    }
    for (EditorNode child : node.children()) {
      nativeNode(child, output, context);
    }
  }

  /**
   * 表格结构与格子跨度/对齐在一个格式职责内处理。
   */
  private void table(EditorNode node, Node parent, Context context) {
    String tag =
        switch (node.type()) {
          case TABLE -> "table";
          case TABLE_ROW -> "tr";
          case TABLE_HEADER -> "th";
          case TABLE_CELL -> "td";
          default -> throw new IllegalArgumentException("Expected table structure");
        };
    Element output = element(context, tag, parent);
    attributes(node, output);
    Map<String, Object> attrs = TiptapNodes.attributes(node);
    if (attrs != null) {
      if (attrs.get(TiptapAttributes.COLSPAN) != null) {
        output.setAttribute("colspan", attrs.get(TiptapAttributes.COLSPAN).toString());
      }
      if (attrs.get(TiptapAttributes.ROWSPAN) != null) {
        output.setAttribute("rowspan", attrs.get(TiptapAttributes.ROWSPAN).toString());
      }
      if (attrs.get(TiptapAttributes.ALIGN) != null) {
        output.setAttribute("align", attrs.get(TiptapAttributes.ALIGN).toString());
      }
    }
    for (EditorNode child : node.children()) {
      nativeNode(child, output, context);
    }
  }

  /**
   * 任务项先输出不可交互的勾选状态，再输出材料内容。
   */
  private void taskItem(EditorNode node, Node parent, Context context) {
    Element output = element(context, "li", parent);
    attributes(node, output);
    Element check = element(context, "input", output);
    check.setAttribute("type", "checkbox");
    check.setAttribute("disabled", "disabled");
    if (Boolean.TRUE.equals(attribute(node, TiptapAttributes.CHECKED))) {
      check.setAttribute("checked", "checked");
    }
    for (EditorNode child : node.children()) {
      nativeNode(child, output, context);
    }
  }

  /**
   * 代码块只输出字面文字，不将代码内容再当作普通节点或HTML解析。
   */
  private void codeBlock(EditorNode node, Node parent, Context context) {
    Element output = element(context, "pre", parent);
    attributes(node, output);
    Element code = element(context, HTML_CODE, output);
    Object language = attribute(node, TiptapAttributes.LANGUAGE);
    if (language != null) {
      code.setAttribute("data-language", (String) language);
    }
    for (EditorNode child : node.children()) {
      code.appendChild(context.document().createTextNode(child.text()));
    }
  }

  private void resource(EditorNode node, Node parent, Context context) {
    Element figure = element(context, "figure", parent);
    attributes(node, figure);
    if (node instanceof DiagramNode diagram) {
      String title = diagram.attributes().title().value();
      String preview = diagram.attributes().previewAssetId().value();
      if (preview != null) {
        image(preview, title, figure, context);
      }
      element(context, "figcaption", figure).setTextContent(title);
      String source = diagram.attributes().sourceAssetId().value();
      if (source != null) {
        download(source, "图表源文件", figure, context);
      }
    } else if (node instanceof AssetImageNode assetImage) {
      String name = assetImage.attributes().filename().value();
      String alt = assetImage.attributes().alt().value();
      image(
          assetImage.attributes().assetId().value(),
          alt != null && !alt.isEmpty() ? alt : name,
          figure,
          context);
    } else if (node instanceof HtmlEmbedNode embed) {
      String id = embed.attributes().assetId().value();
      BlogHtmlEmbed work = context.inlineHtml().get(id);
      if (work == null) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
      work.append(figure, embed.attributes());
      if (embed.attributes().externalResources().value() && work.requiresNetwork()) {
        context.warnings().add(ProjectionWarning.HTML_EXTERNAL_RESOURCES_BLOCKED);
      }
      element(context, "figcaption", figure).setTextContent(embed.attributes().title().value());
      String caption = embed.attributes().caption().value();
      if (caption != null) {
        element(context, "p", figure).setTextContent(caption);
      }
      if (context.media().get(id).canDownload()) {
        download(id, embed.attributes().filename().value(), figure, context);
      }
    } else if (node instanceof AttachmentNode attachment) {
      download(
          attachment.attributes().assetId().value(),
          attachment.attributes().filename().value(),
          figure,
          context);
    }
  }

  private void image(String id, String alt, Node parent, Context context) {
    MediaBinding binding = context.media().get(id);
    if (binding == null || !binding.canDisplayImage()) {
      context.warnings().add(ProjectionWarning.RESOURCE_NOT_PUBLIC);
      parent.appendChild(context.document().createTextNode(alt));
      return;
    }
    Element image = element(context, "img", parent);
    image.setAttribute("src", context.prefix() + binding.key());
    image.setAttribute("alt", alt);
    image.setAttribute("loading", "lazy");
  }

  private void download(String id, String label, Node parent, Context context) {
    MediaBinding binding = context.media().get(id);
    if (binding == null || !binding.canDownload()) {
      context.warnings().add(ProjectionWarning.RESOURCE_NOT_PUBLIC);
      parent.appendChild(context.document().createTextNode(label));
      return;
    }
    Element link = element(context, HTML_LINK, parent);
    link.setAttribute(HTML_HREF, context.prefix() + binding.key());
    link.setAttribute("download", binding.filename());
    link.setTextContent(label);
  }

  /**
   * 单次DOM构造的局部状态，不共享可变的解析器或文档。
   *
   * @param document 输出文档
   * @param prefix   已验证资源路由前缀
   * @param media    显式资源清单
   * @param links    已公开来源的映射
   * @param inlineHtml 已隔离的 HTML 文档，键为当前正文资源 ID
   * @param headings 目录
   * @param warnings 转换警告编码
   */
  private record Context(
      Document document,
      String prefix,
      Map<String, MediaBinding> media,
      Map<String, String> links,
      Map<String, BlogHtmlEmbed> inlineHtml,
      List<Heading> headings,
      Set<ProjectionWarning> warnings) {}
}
