package com.donts.backend.blog.application.render;

import com.donts.backend.blog.application.render.BlogRenderer.RenderContext;
import com.donts.backend.blog.domain.model.Heading;
import com.donts.backend.blog.domain.model.MediaBinding;
import com.donts.backend.blog.domain.model.ProjectionWarning;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.api.content.TiptapAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.EditorMark;
import com.donts.backend.knowledge.domain.content.editor.model.EditorMarkType;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.editor.model.layout.CalloutAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.layout.CalloutNode;
import com.donts.backend.knowledge.domain.content.editor.model.list.OrderedListAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.list.OrderedListNode;
import com.donts.backend.knowledge.domain.content.editor.model.list.TaskItemAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.list.TaskItemNode;
import com.donts.backend.knowledge.domain.content.editor.model.media.AssetImageNode;
import com.donts.backend.knowledge.domain.content.editor.model.media.AttachmentNode;
import com.donts.backend.knowledge.domain.content.editor.model.media.DiagramNode;
import com.donts.backend.knowledge.domain.content.editor.model.media.HtmlEmbedNode;
import com.donts.backend.knowledge.domain.content.editor.model.table.CellAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.table.TableCellNode;
import com.donts.backend.knowledge.domain.content.editor.model.table.TableHeaderNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.CodeBlockAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.text.CodeBlockNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.HeadingNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.InternalLinkNode;
import com.donts.backend.knowledge.domain.content.model.ContentLinkRules;
import java.net.URI;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.Optional;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;
import org.apache.commons.lang3.StringUtils;
import org.springframework.web.util.UriComponents;
import org.springframework.web.util.UriComponentsBuilder;
import org.w3c.dom.Element;
import org.w3c.dom.Node;

/**
 * 基于类型化 {@link EditorNode} 将正文节点树渲染为安全的 DOM HTML 元素。
 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
final class BlogBlockRenderer {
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

  static void renderNode(EditorNode node, Node parent, RenderContext context) {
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
          renderNode(child, parent, context);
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

  static String documentTarget(String href) {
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

  private static Element element(RenderContext context, String tag, Node parent) {
    Element element = context.document().createElement(tag);
    parent.appendChild(element);
    return element;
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

  private static String publicHref(String href, RenderContext context) {
    String target = documentTarget(href);
    if (target == null) {
      return ContentLinkRules.isSafeHref(href) ? href : null;
    }
    String link = context.links().get(target);
    if (link == null) {
      context.warnings().add(ProjectionWarning.PRIVATE_LINK_AS_TEXT);
      return null;
    }
    UriComponents components = UriComponentsBuilder.fromUri(URI.create(href)).build();
    String rawBlock = components.getQueryParams().getFirst("block");
    if (StringUtils.isNotEmpty(rawBlock)) {
      String decodedBlock = URLDecoder.decode(rawBlock, StandardCharsets.UTF_8);
      return link + "#" + BlogLayoutStyler.anchor(decodedBlock);
    }
    return link;
  }

  /**
   * 一个文字run保留原有样式嵌套顺序，最后由DOM转义文字。
   */
  private static void styledText(EditorNode node, Node parent, RenderContext context) {
    Node wrapper = parent;
    for (EditorMark mark : node.styles()) {
      wrapper = styleWrapper(mark, wrapper, context);
    }
    wrapper.appendChild(context.document().createTextNode(node.text()));
  }

  /**
   * 一种文字样式包含安全链接和颜色规则，未公开链接只去除包装。
   */
  private static Node styleWrapper(EditorMark mark, Node parent, RenderContext context) {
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
  private static void internalLink(InternalLinkNode link, Node parent, RenderContext context) {
    String url = context.links().get(link.attributes().targetDocumentId().value());
    Node holder = parent;
    if (url != null) {
      if (link.attributes().targetBlockId().value() != null) {
        url += "#" + BlogLayoutStyler.anchor(link.attributes().targetBlockId().value());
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
  private static void heading(HeadingNode heading, Node parent, RenderContext context) {
    Element output = element(context, "h" + heading.level(), parent);
    BlogLayoutStyler.apply(heading, output);
    String anchor = BlogLayoutStyler.anchor(heading.blockId());
    output.setAttribute("id", anchor);
    context.headings().add(new Heading(anchor, inlineText(heading), heading.level()));
    for (EditorNode child : heading.children()) {
      renderNode(child, output, context);
    }
  }

  /**
   * 转换普通块和容器时保留标签、列表编号和提示块含义。
   */
  private static void block(EditorNode node, Node parent, RenderContext context) {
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
    BlogLayoutStyler.apply(node, output);
    if (node instanceof OrderedListNode orderedList) {
      applyOrderedListAttributes(orderedList.attributes(), output);
    } else if (node instanceof CalloutNode callout) {
      applyCalloutAttributes(callout.attributes(), output);
    }
    for (EditorNode child : node.children()) {
      renderNode(child, output, context);
    }
  }

  private static void applyOrderedListAttributes(OrderedListAttributes attrs, Element output) {
    if (attrs == null) {
      return;
    }
    Integer start = attrs.start().value();
    if (start != null) {
      output.setAttribute("start", start.toString());
    }
    String listType = attrs.type().value();
    if (listType != null) {
      output.setAttribute("type", listType);
    }
  }

  private static void applyCalloutAttributes(CalloutAttributes attrs, Element output) {
    String kind = attrs == null ? null : attrs.kind().value();
    if (kind != null) {
      output.setAttribute("data-kind", kind);
    }
  }

  /**
   * 表格结构与格子跨度/对齐在一个格式职责内处理。
   */
  private static void table(EditorNode node, Node parent, RenderContext context) {
    String tag =
        switch (node.type()) {
          case TABLE -> "table";
          case TABLE_ROW -> "tr";
          case TABLE_HEADER -> "th";
          case TABLE_CELL -> "td";
          default -> throw new IllegalArgumentException("Expected table structure");
        };
    Element output = element(context, tag, parent);
    BlogLayoutStyler.apply(node, output);
    CellAttributes cellAttrs =
        switch (node) {
          case TableCellNode cell -> cell.attributes();
          case TableHeaderNode header -> header.attributes();
          default -> null;
        };
    applyCellAttributes(cellAttrs, output);
    for (EditorNode child : node.children()) {
      renderNode(child, output, context);
    }
  }

  private static void applyCellAttributes(CellAttributes attrs, Element output) {
    if (attrs == null) {
      return;
    }
    Integer colspan = attrs.colspan().value();
    if (colspan != null) {
      output.setAttribute("colspan", colspan.toString());
    }
    Integer rowspan = attrs.rowspan().value();
    if (rowspan != null) {
      output.setAttribute("rowspan", rowspan.toString());
    }
    String align = attrs.align().value();
    if (align != null) {
      output.setAttribute("align", align);
    }
  }

  /**
   * 任务项先输出不可交互的勾选状态，再输出材料内容。
   */
  private static void taskItem(EditorNode node, Node parent, RenderContext context) {
    Element output = element(context, "li", parent);
    BlogLayoutStyler.apply(node, output);
    Element check = element(context, "input", output);
    check.setAttribute("type", "checkbox");
    check.setAttribute("disabled", "disabled");
    if (node instanceof TaskItemNode item) {
      TaskItemAttributes attrs = item.attributes();
      if (attrs != null && Boolean.TRUE.equals(attrs.checked().value())) {
        check.setAttribute("checked", "checked");
      }
    }
    for (EditorNode child : node.children()) {
      renderNode(child, output, context);
    }
  }

  /**
   * 代码块只输出字面文字，不将代码内容再当作普通节点或HTML解析。
   */
  private static void codeBlock(EditorNode node, Node parent, RenderContext context) {
    Element output = element(context, "pre", parent);
    BlogLayoutStyler.apply(node, output);
    Element code = element(context, HTML_CODE, output);
    if (node instanceof CodeBlockNode block) {
      CodeBlockAttributes attrs = block.attributes();
      String language = attrs == null ? null : attrs.language().value();
      if (language != null) {
        code.setAttribute("data-language", language);
      }
    }
    for (EditorNode child : node.children()) {
      code.appendChild(context.document().createTextNode(child.text()));
    }
  }

  private static void resource(EditorNode node, Node parent, RenderContext context) {
    Element figure = element(context, "figure", parent);
    BlogLayoutStyler.apply(node, figure);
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
          StringUtils.defaultIfEmpty(alt, name),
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

  private static void image(String id, String alt, Node parent, RenderContext context) {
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

  private static void download(String id, String label, Node parent, RenderContext context) {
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
}
