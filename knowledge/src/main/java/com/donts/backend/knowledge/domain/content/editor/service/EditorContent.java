package com.donts.backend.knowledge.domain.content.editor.service;

import com.donts.backend.knowledge.domain.content.editor.model.EditorAssetReference;
import com.donts.backend.knowledge.domain.content.editor.model.EditorMark;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNodeType;
import com.donts.backend.knowledge.domain.content.editor.model.layout.ColumnsNode;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;

/**
 * 原生树的整体预算、身份与祖先约束；节点负责自身规则和局部投影。
 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
public final class EditorContent {
  /**
   * 根为零的最大原生树深度。
   */
  public static final int MAX_DEPTH = 64;

  /**
   * 能容纳 100×100 带文字表格的节点预算。
   */
  public static final int MAX_NODES = 50_000;

  /**
   * 文字与属性字符串的全篇 UTF-16 预算，避免布局属性成为额外无界载荷。
   */
  public static final int MAX_TEXT_LENGTH = 1_048_576;

  /**
   * 正文可引用的不同私有资源数量上限；重复用途仍保留各次引用。
   */
  private static final int MAX_ASSETS = 100;

  public static void validate(EditorNode root) {
    if (root == null || root.type() != EditorNodeType.DOC) {
      EditorSchema.fail();
    }
    ArrayDeque<Frame> pending = new ArrayDeque<>();
    pending.push(new Frame(root, 0, false));
    Set<String> blockIds = new HashSet<>();
    Set<String> assetIds = new HashSet<>();
    int nodes = 0;
    int length = 0;
    while (!pending.isEmpty()) {
      Frame frame = pending.pop();
      EditorNode node = frame.node();
      if (++nodes > MAX_NODES || frame.depth() > MAX_DEPTH) {
        EditorSchema.fail();
      }
      if (node.blockId() != null && !blockIds.add(node.blockId())) {
        EditorSchema.fail();
      }
      int ownTextLength = node.ownTextLength();
      for (EditorMark mark : node.styles()) {
        ownTextLength += mark.ownTextLength();
      }
      if (ownTextLength > MAX_TEXT_LENGTH - length) {
        EditorSchema.fail();
      }
      length += ownTextLength;
      for (EditorAssetReference reference : node.localAssetReferences()) {
        assetIds.add(reference.assetId());
        if (assetIds.size() > MAX_ASSETS) {
          EditorSchema.fail();
        }
      }

      // 分栏的直接结构由节点保证，此处只检查跨任意中间容器的祖先状态。
      boolean columns = node instanceof ColumnsNode;
      if (columns && frame.insideColumns()) {
        EditorSchema.fail();
      }
      List<EditorNode> children = node.children();
      for (int index = children.size() - 1; index >= 0; index--) {
        if (nodes + pending.size() >= MAX_NODES || frame.depth() >= MAX_DEPTH) {
          EditorSchema.fail();
        }
        pending.push(
            new Frame(children.get(index), frame.depth() + 1, frame.insideColumns() || columns));
      }
    }
  }

  public static List<EditorAssetReference> assetReferences(EditorNode root) {
    List<EditorAssetReference> references = new ArrayList<>();
    ArrayDeque<EditorNode> pending = new ArrayDeque<>();
    pending.push(root);
    while (!pending.isEmpty()) {
      EditorNode node = pending.pop();
      references.addAll(node.localAssetReferences());
      for (EditorNode child : node.children().reversed()) {
        pending.push(child);
      }
    }
    return List.copyOf(references);
  }

  public static String plainText(EditorNode root) {
    StringBuilder text = new StringBuilder();
    root.appendPlainText(text);
    return text.toString();
  }

  /**
   * 显式预算栈帧，同时携带禁止分栏嵌套的祖先状态。
   *
   * @param node 当前节点
   * @param depth 根为零的深度
   * @param insideColumns 是否位于分栏内部
   */
  private record Frame(EditorNode node, int depth, boolean insideColumns) {}
}
