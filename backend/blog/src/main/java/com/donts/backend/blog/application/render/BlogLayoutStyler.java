package com.donts.backend.blog.application.render;

import com.donts.backend.common.digest.DigestUtils;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.editor.model.layout.ColumnsAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.layout.ColumnsNode;
import com.donts.backend.knowledge.domain.content.editor.model.layout.DetailsSummaryNode;
import com.donts.backend.knowledge.domain.content.editor.model.media.AssetImageNode;
import com.donts.backend.knowledge.domain.content.editor.model.media.DiagramNode;
import com.donts.backend.knowledge.domain.content.editor.model.media.HtmlEmbedNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.CodeBlockNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.HeadingNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.ParagraphNode;
import java.util.List;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;
import org.w3c.dom.Element;

/**
 * 基于类型化 {@link EditorNode} 输出块级锚点与内联布局样式，避免回退到动态属性 Map。
 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
final class BlogLayoutStyler {
  static String anchor(String blockId) {
    return "block-" + DigestUtils.sha256Hex(blockId).substring(0, 24);
  }

  static void apply(EditorNode node, Element output) {
    if (node.blockId() != null) {
      output.setAttribute("id", anchor(node.blockId()));
    }
    StringBuilder style = new StringBuilder();
    appendTextAlign(textAlign(node), style);
    appendTextAlign(alignment(node), style);
    Integer width = widthPercent(node);
    if (width != null) {
      style.append("width:").append(width).append("%;");
    }
    Integer height = nonEmbedBlockHeight(node);
    if (height != null) {
      style.append("max-height:").append(height).append("px;overflow:auto;");
    }
    if (node instanceof ColumnsNode columns) {
      appendColumnsStyle(columns.attributes(), style);
    }
    if (!style.isEmpty()) {
      output.setAttribute("style", style.toString());
    }
  }

  private static void appendTextAlign(String align, StringBuilder style) {
    if (align != null) {
      style.append("text-align:").append(align).append(';');
    }
  }

  private static String textAlign(EditorNode node) {
    return switch (node) {
      case ParagraphNode p when p.attributes() != null -> p.attributes().textAlign().value();
      case DetailsSummaryNode s when s.attributes() != null -> s.attributes().textAlign().value();
      case HeadingNode h when h.attributes() != null -> h.attributes().textAlign().value();
      default -> null;
    };
  }

  private static String alignment(EditorNode node) {
    return switch (node) {
      case CodeBlockNode c when c.attributes() != null -> c.attributes().alignment().value();
      case AssetImageNode i when i.attributes() != null -> i.attributes().alignment().value();
      case DiagramNode d when d.attributes() != null -> d.attributes().alignment().value();
      case HtmlEmbedNode e when e.attributes() != null -> e.attributes().alignment().value();
      default -> null;
    };
  }

  private static Integer widthPercent(EditorNode node) {
    return switch (node) {
      case CodeBlockNode c when c.attributes() != null -> c.attributes().widthPercent().value();
      case AssetImageNode i when i.attributes() != null -> i.attributes().widthPercent().value();
      case DiagramNode d when d.attributes() != null -> d.attributes().widthPercent().value();
      case HtmlEmbedNode e when e.attributes() != null -> e.attributes().widthPercent().value();
      default -> null;
    };
  }

  private static Integer nonEmbedBlockHeight(EditorNode node) {
    return switch (node) {
      case CodeBlockNode c when c.attributes() != null -> c.attributes().blockHeight().value();
      case AssetImageNode i when i.attributes() != null -> i.attributes().blockHeight().value();
      case DiagramNode d when d.attributes() != null -> d.attributes().blockHeight().value();
      default -> null;
    };
  }

  private static void appendColumnsStyle(ColumnsAttributes attrs, StringBuilder style) {
    List<Number> ratios = attrs == null ? null : attrs.ratios().value();
    if (ratios == null || ratios.isEmpty()) {
      return;
    }
    style.append("display:grid;grid-template-columns:");
    for (Number ratio : ratios) {
      style.append(ratio).append("fr ");
    }
    style.append(';');
  }
}
