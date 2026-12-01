enum TreeDropKind { before, after, inside, root }

class TreeDropIntent {
  const TreeDropIntent({
    required this.documentId,
    required this.kind,
    this.targetId,
  });
  final String documentId;
  final TreeDropKind kind;
  final String? targetId;
}

class TreeMovePlan {
  const TreeMovePlan({required this.parentId, required this.position});
  final String? parentId;
  final int position;
}

typedef DocumentTreeItem = ({
  String id,
  String title,
  String? parentId,
  int depth,
  bool hasChildren,
});

List<DocumentTreeItem> flattenDocumentTree(
  List<dynamic> rawTree, {
  Set<String>? expanded,
  bool filtered = false,
}) {
  final groups = <String?, List<Map>>{};
  for (final raw in rawTree.whereType<Map>()) {
    if (raw['id'] is! String ||
        raw['title'] is! String ||
        (raw['parentId'] != null && raw['parentId'] is! String)) {
      continue;
    }
    final parent = filtered ? null : raw['parentId'] as String?;
    groups.putIfAbsent(parent, () => []).add(raw);
  }
  if (!filtered) {
    for (final siblings in groups.values) {
      siblings.sort((a, b) {
        final position = (a['position'] as int? ?? 0).compareTo(
          b['position'] as int? ?? 0,
        );
        return position == 0
            ? (a['id'] as String).compareTo(b['id'] as String)
            : position;
      });
    }
  }
  final visible = <DocumentTreeItem>[];
  final visited = <String>{};
  void append(String? parent, int depth) {
    for (final row in groups[parent] ?? const <Map>[]) {
      final id = row['id'] as String;
      if (!visited.add(id)) continue;
      final title = row['title'] as String;
      final hasChildren = groups[id]?.isNotEmpty ?? false;
      visible.add((
        id: id,
        title: title.isEmpty ? '无标题' : title,
        parentId: parent,
        depth: depth,
        hasChildren: hasChildren,
      ));
      if (hasChildren && (expanded == null || expanded.contains(id))) {
        append(id, depth + 1);
      }
    }
  }

  append(null, 0);
  return visible;
}

/// Candidates that would create a cycle, including descendants hidden in the UI.
Set<String> excludedTreeParents(List<dynamic> rawTree, String documentId) {
  final children = <String, List<String>>{};
  for (final raw in rawTree) {
    if (raw is Map && raw['id'] is String && raw['parentId'] is String) {
      children
          .putIfAbsent(raw['parentId'] as String, () => [])
          .add(raw['id'] as String);
    }
  }
  final excluded = <String>{documentId};
  final pending = <String>[documentId];
  while (pending.isNotEmpty) {
    for (final child in children[pending.removeLast()] ?? const <String>[]) {
      if (excluded.add(child)) pending.add(child);
    }
  }
  return excluded;
}

/// Resolves an intent against a fresh server tree. Null means invalid or unchanged.
TreeMovePlan? resolveTreeMove(List<dynamic> rawTree, TreeDropIntent intent) {
  final byId = <String, Map<String, dynamic>>{};
  for (final raw in rawTree) {
    if (raw is! Map ||
        raw['id'] is! String ||
        raw['position'] is! int ||
        (raw['parentId'] != null && raw['parentId'] is! String)) {
      return null;
    }
    final id = raw['id'] as String;
    if (byId.containsKey(id)) return null;
    byId[id] = Map<String, dynamic>.from(raw);
  }
  final active = byId[intent.documentId];
  if (active == null) return null;
  Map<String, dynamic>? target;
  if (intent.kind != TreeDropKind.root) {
    if (intent.targetId == null || intent.targetId == intent.documentId) {
      return null;
    }
    target = byId[intent.targetId];
    if (target == null) return null;
  }
  final String? parent = switch (intent.kind) {
    TreeDropKind.root => null,
    TreeDropKind.inside => intent.targetId,
    TreeDropKind.before || TreeDropKind.after => target!['parentId'] as String?,
  };
  // Check the entire tree, not just expanded or visible rows.
  final seen = <String>{};
  var ancestor = parent;
  while (ancestor != null) {
    if (ancestor == intent.documentId || !seen.add(ancestor)) return null;
    final node = byId[ancestor];
    if (node == null) return null;
    ancestor = node['parentId'] as String?;
  }
  List<Map<String, dynamic>> siblings(
    String? parentId, {
    bool excludeActive = false,
  }) {
    final result = byId.values
        .where(
          (node) =>
              node['parentId'] == parentId &&
              (!excludeActive || node['id'] != intent.documentId),
        )
        .toList();
    result.sort((a, b) {
      final compared = (a['position'] as int).compareTo(b['position'] as int);
      return compared != 0
          ? compared
          : (a['id'] as String).compareTo(b['id'] as String);
    });
    return result;
  }

  final destination = siblings(parent, excludeActive: true);
  var position = destination.length;
  if (intent.kind == TreeDropKind.before || intent.kind == TreeDropKind.after) {
    final index = destination.indexWhere(
      (node) => node['id'] == intent.targetId,
    );
    if (index < 0) return null;
    position = index + (intent.kind == TreeDropKind.after ? 1 : 0);
  }
  final originalParent = active['parentId'] as String?;
  final originalPosition = siblings(originalParent)
      .indexWhere((node) => node['id'] == intent.documentId);
  if (parent == originalParent && position == originalPosition) return null;
  return TreeMovePlan(parentId: parent, position: position);
}
