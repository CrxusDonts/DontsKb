package com.donts.backend.knowledge.infrastructure.content.markdown;

import static com.donts.backend.knowledge.infrastructure.content.markdown.NativeMarkdownAdapter.ASSET_PREFIX;
import static com.donts.backend.knowledge.infrastructure.content.markdown.NativeMarkdownAdapter.loss;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.knowledge.api.content.TiptapAttributes;
import com.donts.backend.knowledge.api.content.TiptapNodes;
import com.donts.backend.knowledge.api.edit.MarkdownWarningCode;
import com.donts.backend.knowledge.domain.content.editor.model.EditorMark;
import com.donts.backend.knowledge.domain.content.editor.model.EditorMarkType;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNodeType;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;
import org.commonmark.ext.gfm.strikethrough.Strikethrough;
import org.commonmark.node.Code;
import org.commonmark.node.Emphasis;
import org.commonmark.node.HardLineBreak;
import org.commonmark.node.HtmlInline;
import org.commonmark.node.Image;
import org.commonmark.node.Link;
import org.commonmark.node.Node;
import org.commonmark.node.SoftLineBreak;
import org.commonmark.node.StrongEmphasis;
import org.commonmark.node.Text;

/**
 * CommonMark 行内 AST 节点到原生 Tiptap 行内节点与样式标记的转换器。
 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
final class NativeMarkdownInlineImport {
  static List<EditorNode> inlines(
      Node parent, List<EditorMark> inherited, NativeMarkdownImport.Context context) {
    List<EditorNode> result = new ArrayList<>();
    for (Node node = parent.getFirstChild(); node != null; node = node.getNext()) {
      switch (node) {
        case Text literal -> {
          String cleaned = clean(literal.getLiteral(), context);
          if (!cleaned.isEmpty()) {
            result.add(text(cleaned, inherited));
          }
        }
        case SoftLineBreak lineBreak -> result.add(text("\n", inherited));
        case HardLineBreak lineBreak ->
            result.add(
                TiptapNodes.node(
                    EditorNodeType.HARD_BREAK,
                    null,
                    null,
                    null,
                    inherited.isEmpty() ? null : inherited));
        case Code code -> {
          if (!inherited.isEmpty()) {
            loss(context.warnings());
          }
          if (!code.getLiteral().isEmpty()) {
            result.add(
                text(
                    code.getLiteral(),
                    List.of(new EditorMark(EditorMarkType.CODE.getCode(), null))));
          }
        }
        case StrongEmphasis strong ->
            result.addAll(styledInlines(strong, inherited, EditorMarkType.BOLD, context));
        case Emphasis emphasis ->
            result.addAll(styledInlines(emphasis, inherited, EditorMarkType.ITALIC, context));
        case Strikethrough strike ->
            result.addAll(styledInlines(strike, inherited, EditorMarkType.STRIKE, context));
        case Link link -> {
          if (link.getDestination().startsWith(ASSET_PREFIX)) {
            String literal = inlineLiteral(link, context);
            if (!literal.isEmpty()) {
              result.add(text(literal, inherited));
            }
          } else {
            result.addAll(linkedInlines(link, inherited, context));
          }
        }
        default -> {
          String literal = inlineLiteral(node, context);
          if (!literal.isEmpty()) {
            result.add(text(literal, inherited));
          }
        }
      }
    }
    return mergeTextRuns(result);
  }

  static String plainText(Node parent, NativeMarkdownImport.Context context) {
    StringBuilder label = new StringBuilder();
    for (EditorNode inline : inlines(parent, List.of(), context)) {
      label.append(inline.text() == null ? "\n" : inline.text());
    }
    return label.toString();
  }

  static EditorNode text(String literal, List<EditorMark> marks) {
    return TiptapNodes.node(
        EditorNodeType.TEXT, null, literal, null, marks.isEmpty() ? null : marks);
  }

  static String clean(String text, NativeMarkdownImport.Context context) {
    if (!context.insertedSentinel() || text == null || text.isEmpty()) {
      return text;
    }
    return CjkEmphasisNormalizer.stripSentinels(text);
  }

  private static List<EditorNode> styledInlines(
      Node node,
      List<EditorMark> inherited,
      EditorMarkType type,
      NativeMarkdownImport.Context context) {
    List<EditorMark> marks = new ArrayList<>(inherited);
    if (marks.stream().noneMatch(mark -> type.getCode().equals(mark.type()))) {
      marks.add(new EditorMark(type.getCode(), null));
    }
    return inlines(node, marks, context);
  }

  private static List<EditorNode> linkedInlines(
      Link link, List<EditorMark> inherited, NativeMarkdownImport.Context context) {
    List<EditorMark> marks = new ArrayList<>(inherited);
    try {
      Map<String, Object> attributes = new LinkedHashMap<>();
      attributes.put(TiptapAttributes.HREF, clean(link.getDestination(), context));
      attributes.put(TiptapAttributes.TITLE, clean(link.getTitle(), context));
      marks.add(new EditorMark(EditorMarkType.LINK.getCode(), attributes));
    } catch (BusinessException invalid) {
      NativeMarkdownImport.warning(context, MarkdownWarningCode.UNSAFE_LINK);
    }
    return inlines(link, marks, context);
  }

  private static String inlineLiteral(Node node, NativeMarkdownImport.Context context) {
    if ((node instanceof Image || node instanceof Link)
        && NativeMarkdownImport.destination(node).startsWith(ASSET_PREFIX)) {
      NativeMarkdownImport.warning(context, MarkdownWarningCode.ASSET_POSITION_AS_TEXT);
    } else if (node instanceof Image) {
      NativeMarkdownImport.warning(context, MarkdownWarningCode.IMAGE_AS_TEXT);
    } else if (node instanceof HtmlInline html) {
      NativeMarkdownImport.warning(context, MarkdownWarningCode.HTML_AS_TEXT);
      return clean(html.getLiteral(), context);
    }
    return clean(NativeMarkdownImport.source(node, context.source()), context);
  }

  private static List<EditorNode> mergeTextRuns(List<EditorNode> result) {
    List<EditorNode> merged = new ArrayList<>();
    for (EditorNode inline : result) {
      if (!merged.isEmpty()
          && inline.type().equals(EditorNodeType.TEXT)
          && merged.getLast().type().equals(EditorNodeType.TEXT)
          && Set.copyOf(inline.styles()).equals(Set.copyOf(merged.getLast().styles()))) {
        EditorNode last = merged.removeLast();
        merged.add(text(last.text() + inline.text(), inline.styles()));
      } else {
        merged.add(inline);
      }
    }
    return merged;
  }
}
