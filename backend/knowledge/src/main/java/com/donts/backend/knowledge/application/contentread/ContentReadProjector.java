package com.donts.backend.knowledge.application.contentread;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.api.edit.MarkdownWarning;
import com.donts.backend.knowledge.application.contentread.cursor.ContentReadCursor;
import com.donts.backend.knowledge.application.contentread.cursor.ContentReadCursorCodec;
import com.donts.backend.knowledge.application.contentread.dto.ContentBlockResult;
import com.donts.backend.knowledge.application.contentread.dto.ContentReadResult;
import com.donts.backend.knowledge.application.contentread.model.ContentReadView;
import com.donts.backend.knowledge.application.exchange.dto.MarkdownExportResult;
import com.donts.backend.knowledge.application.exchange.port.MarkdownCodec;
import com.donts.backend.knowledge.domain.content.editor.model.BlockNode;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.DocNode;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import com.donts.backend.knowledge.domain.document.model.Document;
import java.util.ArrayDeque;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/**
 * 从同一文档快照选择子树、提取文字和 Markdown、生成大纲并按 UTF-16 分页，避免拆开代理对。
 */
@Component
@RequiredArgsConstructor
public class ContentReadProjector {
  /**
   * 大纲每块摘要的UTF-16单元上限，不为每个祖先重复生成完整后代文本。
   */
  private static final int OUTLINE_SUMMARY_LIMIT = 96;

  /**
   * 正式Markdown交换入口，保留其损失告警。
   */
  private final MarkdownCodec markdown;

  /**
   * 下一页定位继续绑定当前快照与首次读取参数，编码规则由游标边界统一维护。
   */
  private final ContentReadCursorCodec cursors;

  private static LocatedBlock locate(EditorNode root, String blockId) {
    if (blockId == null || !blockId.matches("[A-Za-z0-9_-]{1,64}")) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    ArrayDeque<LocatedBlock> pending = new ArrayDeque<>();
    pending.push(new LocatedBlock(root, null));
    while (!pending.isEmpty()) {
      LocatedBlock current = pending.pop();
      if (blockId.equals(current.node().blockId())) {
        return current;
      }
      for (EditorNode child : current.node().children().reversed()) {
        pending.push(new LocatedBlock(child, current.node().blockId()));
      }
    }
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }

  private static String outline(EditorNode selected) {
    StringBuilder outline = new StringBuilder();
    ArrayDeque<OutlineEntry> pending = new ArrayDeque<>();
    pending.push(new OutlineEntry(selected, 0));
    while (!pending.isEmpty()) {
      OutlineEntry entry = pending.pop();
      EditorNode node = entry.node();
      if (node.blockId() != null) {
        outline
            .append("  ".repeat(entry.depth()))
            .append(node.blockId())
            .append(" [")
            .append(node.type().getCode())
            .append("] ");
        // 每个摘要最多扫描96单元可读前缀；不会物化巨大容器的全部后代文字。
        StringBuilder summary = new StringBuilder();
        appendSummary(node, summary);
        outline.append(summary.toString().replace('\n', ' ').replace('\r', ' ')).append('\n');
      }
      for (EditorNode child : node.children().reversed()) {
        if (child.blockId() != null) {
          pending.push(
              new OutlineEntry(child, node.blockId() == null ? entry.depth() : entry.depth() + 1));
        }
      }
    }
    return outline.toString();
  }

  private static void appendSummary(EditorNode node, StringBuilder summary) {
    if (summary.length() >= OUTLINE_SUMMARY_LIMIT) {
      return;
    }
    if (node.children().isEmpty()) {
      CharSequence leaf = node.text();
      if (leaf == null) {
        StringBuilder rendered = new StringBuilder();
        node.appendPlainText(rendered);
        leaf = rendered;
      }
      int end = Math.min(leaf.length(), OUTLINE_SUMMARY_LIMIT - summary.length());
      if (splitsSurrogate(leaf, end)) {
        end--;
      }
      summary.append(leaf, 0, end);
      return;
    }
    for (EditorNode child : node.children()) {
      if (summary.length() >= OUTLINE_SUMMARY_LIMIT) {
        break;
      }
      appendSummary(child, summary);
    }
  }

  private static boolean splitsSurrogate(CharSequence text, int offset) {
    return offset > 0
        && offset < text.length()
        && Character.isHighSurrogate(text.charAt(offset - 1))
        && Character.isLowSurrogate(text.charAt(offset));
  }

  ContentReadResult read(String documentId, Document document, ContentReadCursor request) {
    ContentReadView effectiveView = request.view();
    String effectiveBlockId = request.blockId();
    int effectiveLimit = request.limit();
    int offset = request.offset();

    // 1. 按节点类型提取文本；Markdown 只包装合法的普通块，不伪造结构节点。
    EditorNode selected = document.content().editor();
    if (effectiveBlockId != null) {
      selected = locate(selected, effectiveBlockId).node();
    }
    List<MarkdownWarning> warnings = List.of();
    String projection =
        switch (effectiveView) {
          case TEXT -> {
            StringBuilder text = new StringBuilder();
            selected.appendPlainText(text);
            yield text.toString();
          }
          case MARKDOWN -> {
            DocumentContent content = document.content();
            if (effectiveBlockId != null) {
              if (!(selected instanceof BlockNode)) {
                throw new BusinessException(ErrorCode.INVALID_INPUT);
              }
              DocNode selectedRoot = new DocNode(List.of(selected));
              content = new DocumentContent(content.schemaVersion(), selectedRoot);
            }
            MarkdownExportResult rendered = markdown.render(content);
            warnings = rendered.warnings();
            yield rendered.markdown();
          }
          case OUTLINE -> outline(selected);
        };

    // 2. 校验游标的字符边界；分页末端必要时后退一个单元，避免拆开代理对。
    if (offset > projection.length()
        || (offset > 0 && offset == projection.length())
        || splitsSurrogate(projection, offset)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    int end = Math.min(projection.length(), offset + effectiveLimit);
    if (splitsSurrogate(projection, end)) {
      end--;
    }
    String nextCursor = null;
    if (end < projection.length()) {
      ContentReadCursor continuation =
          new ContentReadCursor(
              1,
              documentId,
              document.revision(),
              effectiveView,
              effectiveBlockId,
              effectiveLimit,
              end);
      nextCursor = cursors.encode(continuation);
    }
    return ContentReadResult.builder()
        .documentId(documentId)
        .revision(document.revision())
        .schemaVersion(document.content().schemaVersion())
        .view(effectiveView.getCode())
        .blockId(effectiveBlockId)
        .text(projection.substring(offset, end))
        .nextCursor(nextCursor)
        .warnings(warnings)
        .build();
  }

  ContentBlockResult block(String documentId, Document document, String blockId) {
    LocatedBlock located = locate(document.content().editor(), blockId);
    return new ContentBlockResult(
        documentId,
        document.revision(),
        document.content().schemaVersion(),
        located.parentBlockId(),
        located.node());
  }

  /**
   * 显式遍历栈中的节点与直接父块信息。
   *
   * @param node          当前原生节点
   * @param parentBlockId 直接父节点块标识，根下节点为null
   */
  private record LocatedBlock(EditorNode node, String parentBlockId) {}

  /**
   * 大纲遍历的原生节点与缩进层级。
   *
   * @param node  当前原生节点
   * @param depth 当前块相对选定子树的层级
   */
  private record OutlineEntry(EditorNode node, int depth) {}
}
