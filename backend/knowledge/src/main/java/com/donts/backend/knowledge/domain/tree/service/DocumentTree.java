package com.donts.backend.knowledge.domain.tree.service;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.domain.tree.model.NavigationEntry;
import com.donts.backend.knowledge.domain.tree.model.NavigationNode;
import java.util.*;

public final class DocumentTree {
  /**
   * 首版个人页面树允许的最大文档数量，超过后拒绝读取和修改。
   */
  public static final int MAX_DOCUMENTS = 10_000;

  /**
   * 仅包含当前账号的文档快照，保留创建时间、标识对应的输入顺序。
   */
  private final Map<String, NavigationEntry> documents = new LinkedHashMap<>();

  /**
   * 按父文档分组的有序子节点标识，null 键表示根节点组。
   */
  private final Map<String, List<String>> children = new LinkedHashMap<>();

  public DocumentTree(List<NavigationEntry> entries) {
    // 1. 先检查总量并建立归属索引，禁止在截断的快照上组织页面。
    requireCapacity(entries.size());
    for (NavigationEntry entry : entries) {
      if (documents.putIfAbsent(entry.id(), entry) != null) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
    }

    // 2. 已保存的位置优先；未组织的文档保持输入的稳定顺序，作为末尾根节点。
    for (NavigationEntry entry : entries) {
      if (entry.parentId() != null && !documents.containsKey(entry.parentId())) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
      children.computeIfAbsent(entry.parentId(), ignored -> new ArrayList<>()).add(entry.id());
    }
    Comparator<String> byStoredPosition =
        Comparator.comparing(
            (String id) -> documents.get(id).position(),
            Comparator.nullsLast(Comparator.naturalOrder()));
    for (List<String> siblings : children.values()) {
      siblings.sort(byStoredPosition);
    }
  }

  public static void requireCapacity(long activeAfterChange) {
    if (activeAfterChange > MAX_DOCUMENTS) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  /** 对比数据库原始位置，不能拿规范化后的序号比较，否则会漏掉隐式根和删除留下的空位。 */
  public static List<NavigationNode> changedPositions(
      List<NavigationEntry> stored, List<NavigationNode> normalized) {
    Map<String, NavigationEntry> original = HashMap.newHashMap(stored.size());
    for (NavigationEntry entry : stored) {
      original.put(entry.id(), entry);
    }
    List<NavigationNode> changes = new ArrayList<>();
    for (NavigationNode node : normalized) {
      NavigationEntry entry = original.get(node.id());
      if (entry == null
          || !Objects.equals(entry.parentId(), node.parentId())
          || !Objects.equals(entry.position(), node.position())) {
        changes.add(node);
      }
    }
    return changes;
  }

  /** 创建时可省略位置，表示追加到同级末尾。 */
  public List<NavigationNode> move(String documentId, String parentId, Integer position) {
    // 1. 只能引用归属快照内的文档与父节点，缺失和其他账号资源统一返回不存在。
    NavigationEntry current = documents.get(documentId);
    if (current == null || (parentId != null && !documents.containsKey(parentId))) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }

    // 2. 沿目标父链检查自己与后代；额外检测既有坏环，避免无限遍历。
    Set<String> ancestors = new HashSet<>();
    String ancestorId = parentId;
    while (ancestorId != null) {
      if (ancestorId.equals(documentId) || !ancestors.add(ancestorId)) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
      ancestorId = documents.get(ancestorId).parentId();
    }
    List<String> previousSiblings = children.get(current.parentId());
    List<String> nextSiblings = children.getOrDefault(parentId, List.of());
    int availablePositions = nextSiblings.size();
    if (previousSiblings == nextSiblings) {
      availablePositions--;
    }
    int destination = position == null ? availablePositions : position;
    if (destination < 0 || destination > availablePositions) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }

    // 3. 校验全部通过后才调整同级顺序，后代仍跟随原文档，不改变其正文。
    previousSiblings.remove(documentId);
    nextSiblings = children.computeIfAbsent(parentId, ignored -> new ArrayList<>());
    nextSiblings.add(destination, documentId);
    documents.put(
        documentId,
        new NavigationEntry(current.id(), current.title(), parentId, current.position()));
    return nodes();
  }

  public List<NavigationNode> nodes() {
    // 逐层输出平铺节点并生成连续位置，不递归，避免深层个人树耗尽调用栈。
    List<NavigationNode> result = new ArrayList<>(documents.size());
    ArrayDeque<NavigationNode> pending = new ArrayDeque<>();
    List<String> roots = children.getOrDefault(null, List.of());
    for (int position = 0; position < roots.size(); position++) {
      NavigationEntry entry = documents.get(roots.get(position));
      pending.addLast(new NavigationNode(entry.id(), entry.title(), null, position));
    }
    while (!pending.isEmpty()) {
      NavigationNode parent = pending.removeFirst();
      result.add(parent);
      List<String> siblings = children.getOrDefault(parent.id(), List.of());
      for (int position = 0; position < siblings.size(); position++) {
        NavigationEntry entry = documents.get(siblings.get(position));
        pending.addLast(new NavigationNode(entry.id(), entry.title(), parent.id(), position));
      }
    }
    if (result.size() != documents.size()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return List.copyOf(result);
  }
}
