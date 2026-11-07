package com.donts.backend.knowledge.domain.content.edit;

import com.donts.backend.knowledge.domain.content.editor.model.EditorMark;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.editor.model.NodeRules;
import com.donts.backend.knowledge.domain.content.editor.model.layout.DetailsSummaryNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.CodeBlockNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.HeadingNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.ParagraphNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.TextNode;
import com.donts.backend.knowledge.domain.content.editor.service.EditorContent;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.IdentityHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.function.Consumer;
import java.util.function.UnaryOperator;

/**
 * 一次编辑计划的类型化暂存树。中间容器可暂时不满足子结构要求，身份、树关系与预算始终明确。
 * 每项操作先作用于独立候选，拒绝时保留先前状态；最终重建节点才检查完整局部结构。
 */
public final class EditableContent {
  /**
   * 最近一次成功操作的独立状态，不持有对原文的可变引用。
   */
  private State state;

  public EditableContent(EditorNode root) {
    EditorContent.validate(root);
    Entry stagedRoot = stage(List.of(root), null).getFirst();
    state = inspect(stagedRoot);
  }

  /**
   * 返回当前可定位子树；子树若仍处于临时非法结构，不能提前构造成具体节点。
   */
  public EditorNode node(String blockId) {
    return materialize(required(state, blockId));
  }

  public void insert(String parentBlockId, String beforeBlockId, List<EditorNode> nodes) {
    mutate(
        candidate -> {
          Entry parent =
              parentBlockId == null ? candidate.root() : required(candidate, parentBlockId);
          Entry before = anchor(candidate, parent, beforeBlockId);
          requireBlocks(nodes);
          List<Entry> inserted = stage(nodes, parent);
          int position = before == null ? parent.children.size() : parent.children.indexOf(before);
          parent.children.addAll(position, inserted);
          parent.contentPresent = true;
        });
  }

  public void replace(String blockId, EditorNode node) {
    mutate(
        candidate -> {
          Entry target = required(candidate, blockId);
          requireBlocks(node == null ? null : List.of(node));
          if (!target.blockId.equals(node.blockId())) {
            NodeRules.fail();
          }
          Entry replacement = stage(List.of(node), target.parent).getFirst();
          int position = target.parent.children.indexOf(target);
          target.parent.children.set(position, replacement);
        });
  }

  public void setContent(String blockId, List<EditorNode> content) {
    mutate(
        candidate -> {
          Entry target = required(candidate, blockId);
          List<Entry> children = stage(content == null ? List.of() : content, target);
          target.children.clear();
          target.children.addAll(children);
          target.contentPresent = content != null;
        });
  }

  /**
   * 仅变更类型化属性；回调接收保留原生有效子结构的原型，不读取或重建独立暂存的子树。
   * 身份、类型、文字、子内容和marks必须保持，修改后仍立即检查整篇暂存预算。
   */
  public void setAttributes(String blockId, UnaryOperator<EditorNode> update) {
    mutate(
        candidate -> {
          Entry target = required(candidate, blockId);
          EditorNode original = target.prototype;
          EditorNode changed = update.apply(original);
          if (changed == null
              || changed.type() != original.type()
              || !Objects.equals(changed.blockId(), original.blockId())
              || !Objects.equals(changed.text(), original.text())
              || !Objects.equals(changed.content(), original.content())
              || !Objects.equals(changed.marks(), original.marks())) {
            NodeRules.fail();
          }
          TypedNodeCopies.requireSupported(changed);
          target.prototype = changed;
        });
  }

  public void move(List<String> blockIds, String parentBlockId, String beforeBlockId) {
    mutate(
        candidate -> {
          List<Entry> selected = selection(candidate, blockIds);
          Entry parent =
              parentBlockId == null ? candidate.root() : required(candidate, parentBlockId);
          Entry before = anchor(candidate, parent, beforeBlockId);
          Set<Entry> selectedSet = new HashSet<>(selected);
          for (Entry ancestor = parent; ancestor != null; ancestor = ancestor.parent) {
            if (selectedSet.contains(ancestor)) {
              NodeRules.fail();
            }
          }
          for (Entry ancestor = before; ancestor != null; ancestor = ancestor.parent) {
            if (selectedSet.contains(ancestor)) {
              NodeRules.fail();
            }
          }

          // 锚点和环检查全部通过后，再按调用方顺序剪切、插入整棵子树。
          for (Entry entry : selected) {
            entry.parent.children.remove(entry);
          }
          int position = before == null ? parent.children.size() : parent.children.indexOf(before);
          for (Entry entry : selected) {
            entry.parent = parent;
          }
          parent.children.addAll(position, selected);
          parent.contentPresent = true;
        });
  }

  public void delete(List<String> blockIds) {
    mutate(
        candidate -> {
          List<Entry> selected = selection(candidate, blockIds);
          for (Entry entry : selected) {
            entry.parent.children.remove(entry);
          }
        });
  }

  public void replaceText(
      String blockId, String text, String replacement, int expectedOccurrences) {
    NodeRules.unicode(text);
    NodeRules.unicode(replacement);
    if (text.isEmpty()
        || expectedOccurrences < 1
        || expectedOccurrences > 100
        || text.length() > EditorContent.MAX_TEXT_LENGTH
        || replacement.length() > EditorContent.MAX_TEXT_LENGTH) {
      NodeRules.fail();
    }
    mutate(
        candidate -> {
          Entry target = required(candidate, blockId);
          if (!(target.prototype instanceof ParagraphNode)
              && !(target.prototype instanceof HeadingNode)
              && !(target.prototype instanceof CodeBlockNode)
              && !(target.prototype instanceof DetailsSummaryNode)) {
            NodeRules.fail();
          }

          // 1. 仅拼接相邻文字，先核对所有非重叠命中。非文字节点始终是匹配边界。
          List<TextRun> runs = matchingTextRuns(target, text, expectedOccurrences);
          long projectedLength =
              candidate.textLength()
                  + (long) expectedOccurrences * (replacement.length() - text.length());
          if (projectedLength > EditorContent.MAX_TEXT_LENGTH) {
            NodeRules.fail();
          }

          // 2. 保留未命中的原节点；拆分的边缘与替换文本继承其起点节点的字段和marks。
          for (TextRun run : runs.reversed()) {
            if (run.matches().isEmpty()) {
              continue;
            }
            List<Entry> source = new ArrayList<>(target.children.subList(run.start(), run.end()));
            List<Entry> rewritten = new ArrayList<>();
            int consumed = 0;
            for (int match : run.matches()) {
              appendTextRange(source, consumed, match, target, rewritten);
              if (!replacement.isEmpty()) {
                int offset = 0;
                for (Entry entry : source) {
                  TextNode node = (TextNode) entry.prototype;
                  if (match < offset + node.text().length()) {
                    TextNode inserted =
                        new TextNode(node.attributes(), replacement, node.content(), node.marks());
                    rewritten.add(new Entry(inserted, target));
                    break;
                  }
                  offset += node.text().length();
                }
              }
              consumed = match + text.length();
            }
            appendTextRange(source, consumed, Integer.MAX_VALUE, target, rewritten);
            target.children.subList(run.start(), run.end()).clear();
            target.children.addAll(run.start(), rewritten);
          }
        });
  }

  /**
   * 在相邻文字组内定位全部非重叠命中，数量不符时在生成替换片段前拒绝。
   */
  private static List<TextRun> matchingTextRuns(
      Entry target, String text, int expectedOccurrences) {
    List<TextRun> runs = new ArrayList<>();
    int occurrences = 0;
    for (int start = 0; start < target.children.size(); ) {
      if (!(target.children.get(start).prototype instanceof TextNode)) {
        start++;
        continue;
      }
      int end = start;
      StringBuilder combined = new StringBuilder();
      while (end < target.children.size()
          && target.children.get(end).prototype instanceof TextNode node) {
        combined.append(node.text());
        end++;
      }
      String runText = combined.toString();
      List<Integer> matches = new ArrayList<>();
      int from = 0;
      int match;
      while ((match = runText.indexOf(text, from)) >= 0) {
        matches.add(match);
        if (++occurrences > expectedOccurrences) {
          NodeRules.fail();
        }
        from = match + text.length();
      }
      runs.add(new TextRun(start, end, matches));
      start = end;
    }
    if (occurrences != expectedOccurrences) {
      NodeRules.fail();
    }
    return runs;
  }

  public EditorNode finish() {
    EditorNode result = materialize(state.root());
    EditorContent.validate(result);
    return result;
  }

  private void mutate(Consumer<State> operation) {
    // 候选复制只复制暂存条目，复用不可变具体节点；任何失败均不污染已接受的编辑。
    State candidate = inspect(copy(state.root()));
    operation.accept(candidate);
    state = inspect(candidate.root());
  }

  private static Entry required(State candidate, String blockId) {
    Entry entry = blockId == null ? null : candidate.blocks().get(blockId);
    if (entry == null || entry.parent == null) {
      NodeRules.fail();
    }
    return entry;
  }

  private static Entry anchor(State candidate, Entry parent, String beforeBlockId) {
    if (beforeBlockId == null) {
      return null;
    }
    Entry before = required(candidate, beforeBlockId);
    if (before.parent != parent) {
      NodeRules.fail();
    }
    return before;
  }

  private static List<Entry> selection(State candidate, List<String> blockIds) {
    if (blockIds == null || blockIds.isEmpty() || blockIds.size() > EditorContent.MAX_NODES) {
      NodeRules.fail();
    }
    List<Entry> selected = new ArrayList<>();
    Set<Entry> identities = new HashSet<>();
    for (String blockId : blockIds) {
      Entry entry = required(candidate, blockId);
      if (!identities.add(entry)) {
        NodeRules.fail();
      }
      selected.add(entry);
    }
    for (Entry entry : selected) {
      for (Entry ancestor = entry.parent; ancestor != null; ancestor = ancestor.parent) {
        if (identities.contains(ancestor)) {
          NodeRules.fail();
        }
      }
    }
    return selected;
  }

  private static void requireBlocks(List<EditorNode> nodes) {
    if (nodes == null || nodes.isEmpty() || nodes.size() > EditorContent.MAX_NODES) {
      NodeRules.fail();
    }
    for (EditorNode node : nodes) {
      if (node == null || node.blockId() == null) {
        NodeRules.fail();
      }
    }
  }

  /**
   * 不递归遍历外部树；先限制深度、待处理节点和文字，再允许其进入暂存树。
   */
  private static List<Entry> stage(List<EditorNode> nodes, Entry parent) {
    if (nodes.size() > EditorContent.MAX_NODES) {
      NodeRules.fail();
    }
    List<Entry> roots = new ArrayList<>();
    ArrayDeque<Incoming> pending = new ArrayDeque<>();
    for (EditorNode node : nodes.reversed()) {
      if (node == null) {
        NodeRules.fail();
      }
      pending.push(new Incoming(node, parent, 0));
    }
    int count = 0;
    long length = 0;
    while (!pending.isEmpty()) {
      Incoming frame = pending.pop();
      EditorNode node = frame.node();
      if (++count > EditorContent.MAX_NODES || frame.depth() > EditorContent.MAX_DEPTH) {
        NodeRules.fail();
      }
      TypedNodeCopies.requireSupported(node);
      length += node.ownTextLength();
      for (EditorMark mark : node.styles()) {
        length += mark.ownTextLength();
      }
      if (length > EditorContent.MAX_TEXT_LENGTH) {
        NodeRules.fail();
      }
      Entry entry = new Entry(node, frame.parent());
      if (frame.parent() == parent) {
        roots.add(entry);
      } else {
        frame.parent().children.add(entry);
      }
      List<EditorNode> children = node.children();
      if (count + pending.size() + children.size() > EditorContent.MAX_NODES
          || (!children.isEmpty() && frame.depth() >= EditorContent.MAX_DEPTH)) {
        NodeRules.fail();
      }
      for (EditorNode child : children.reversed()) {
        if (child == null) {
          NodeRules.fail();
        }
        pending.push(new Incoming(child, entry, frame.depth() + 1));
      }
    }
    return roots;
  }

  private static Entry copy(Entry root) {
    Entry copiedRoot = new Entry(root.prototype, null);
    copiedRoot.contentPresent = root.contentPresent;
    ArrayDeque<CopyFrame> pending = new ArrayDeque<>();
    pending.push(new CopyFrame(root, copiedRoot));
    while (!pending.isEmpty()) {
      CopyFrame frame = pending.pop();
      for (Entry child : frame.original().children) {
        Entry copied = new Entry(child.prototype, frame.copied());
        copied.contentPresent = child.contentPresent;
        frame.copied().children.add(copied);
        pending.push(new CopyFrame(child, copied));
      }
    }
    return copiedRoot;
  }

  private static State inspect(Entry root) {
    Map<String, Entry> blocks = new HashMap<>();
    ArrayDeque<StagedFrame> pending = new ArrayDeque<>();
    pending.push(new StagedFrame(root, 0));
    int nodes = 0;
    long length = 0;
    while (!pending.isEmpty()) {
      StagedFrame frame = pending.pop();
      Entry entry = frame.entry();
      if (++nodes > EditorContent.MAX_NODES
          || frame.depth() > EditorContent.MAX_DEPTH
          || (entry.blockId != null && blocks.putIfAbsent(entry.blockId, entry) != null)) {
        NodeRules.fail();
      }
      length += entry.prototype.ownTextLength();
      for (EditorMark mark : entry.prototype.styles()) {
        length += mark.ownTextLength();
      }
      if (length > EditorContent.MAX_TEXT_LENGTH
          || nodes + pending.size() + entry.children.size() > EditorContent.MAX_NODES) {
        NodeRules.fail();
      }
      for (Entry child : entry.children) {
        pending.push(new StagedFrame(child, frame.depth() + 1));
      }
    }
    return new State(root, blocks, length);
  }

  private static EditorNode materialize(Entry root) {
    Map<Entry, EditorNode> built = new IdentityHashMap<>();
    ArrayDeque<Entry> pending = new ArrayDeque<>();
    List<Entry> order = new ArrayList<>();
    pending.push(root);
    while (!pending.isEmpty()) {
      Entry entry = pending.pop();
      order.add(entry);
      for (Entry child : entry.children) {
        pending.push(child);
      }
    }
    for (Entry entry : order.reversed()) {
      List<EditorNode> content = entry.contentPresent ? new ArrayList<>() : null;
      boolean unchanged =
          entry.contentPresent == (entry.prototype.content() != null)
              && entry.children.size() == entry.prototype.children().size();
      for (int index = 0; index < entry.children.size(); index++) {
        EditorNode child = built.get(entry.children.get(index));
        if (content == null) {
          NodeRules.fail();
        }
        content.add(child);
        unchanged &=
            index < entry.prototype.children().size()
                && entry.prototype.children().get(index) == child;
      }
      built.put(
          entry, unchanged ? entry.prototype : TypedNodeCopies.copy(entry.prototype, content));
    }
    return built.get(root);
  }

  private static void appendTextRange(
      List<Entry> source, int from, int to, Entry parent, List<Entry> result) {
    int offset = 0;
    for (Entry entry : source) {
      TextNode node = (TextNode) entry.prototype;
      int end = offset + node.text().length();
      int left = Math.max(from, offset);
      int right = Math.min(to, end);
      if (left < right) {
        if (left == offset && right == end) {
          result.add(entry);
        } else {
          TextNode fragment =
              new TextNode(
                  node.attributes(),
                  node.text().substring(left - offset, right - offset),
                  node.content(),
                  node.marks());
          result.add(new Entry(fragment, parent));
        }
      }
      offset = end;
    }
  }

  /**
   * 暂存条目仅保存结构变动，属性与marks始终留在不可变的具体节点上。
   */
  private static final class Entry {
    /**
     * 提供具体类型、属性、文字与marks的不可变节点。
     */
    private EditorNode prototype;

    /**
     * 当前父节点；唯一根为null。
     */
    private Entry parent;

    /**
     * 暂存子节点的有序集合。
     */
    private final List<Entry> children = new ArrayList<>();

    /**
     * 块的稳定身份，始终来自具体节点原型。
     */
    private final String blockId;

    /**
     * 区分原生content缺省与显式空集合。
     */
    private boolean contentPresent;

    private Entry(EditorNode prototype, Entry parent) {
      this.prototype = prototype;
      this.parent = parent;
      blockId = prototype.blockId();
      contentPresent = prototype.content() != null;
    }
  }

  /**
   * @param root 独立暂存根
   * @param blocks 当前块身份索引
   * @param textLength 包含属性和marks的累计文字预算
   */
  private record State(Entry root, Map<String, Entry> blocks, long textLength) {}

  /**
   * @param node 尚待有界读取的具体节点
   * @param parent 暂存目标父节点
   * @param depth 输入子树内深度
   */
  private record Incoming(EditorNode node, Entry parent, int depth) {}

  /**
   * @param original 原暂存条目
   * @param copied 对应独立副本
   */
  private record CopyFrame(Entry original, Entry copied) {}

  /**
   * @param entry 暂存条目
   * @param depth 整篇深度
   */
  private record StagedFrame(Entry entry, int depth) {}

  /**
   * @param start 相邻文字组起始子节点序号
   * @param end 相邻文字组结束位置，不包含
   * @param matches 从左至右的非重叠命中位置
   */
  private record TextRun(int start, int end, List<Integer> matches) {}
}
