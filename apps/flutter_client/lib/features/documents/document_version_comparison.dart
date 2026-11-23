import 'dart:convert';

class VersionBlockChange {
  const VersionBlockChange({
    required this.kind,
    this.before,
    this.after,
    this.moved = false,
    this.beforePosition,
    this.afterPosition,
  });
  final String kind;
  final Map<String, dynamic>? before;
  final Map<String, dynamic>? after;
  final bool moved;
  final int? beforePosition;
  final int? afterPosition;
}

class VersionAssetChange {
  const VersionAssetChange({
    required this.assetId,
    required this.blockId,
    required this.label,
  });
  final String assetId;
  final String blockId;
  final String label;
}

class VersionAssetChanges {
  const VersionAssetChanges({required this.added, required this.removed});
  final List<VersionAssetChange> added;
  final List<VersionAssetChange> removed;
}

Object? _canonical(Object? value) {
  if (value is Map) {
    final keys = value.keys.whereType<String>().toList()..sort();
    return {for (final key in keys) key: _canonical(value[key])};
  }
  if (value is List) return value.map(_canonical).toList();
  return value;
}

String _serialize(Object? value) => jsonEncode(_canonical(value));
List<Map<String, dynamic>> _children(Map<dynamic, dynamic> value) =>
    value['content'] is List
    ? (value['content'] as List)
          .whereType<Map>()
          .map((e) => Map<String, dynamic>.from(e))
          .toList()
    : [];
String? _blockId(Map<dynamic, dynamic> block) =>
    block['attrs'] is Map && (block['attrs'] as Map)['blockId'] is String
    ? (block['attrs'] as Map)['blockId'] as String
    : null;
String? _identity(Map<String, dynamic> node) {
  final direct = _blockId(node);
  if (direct != null) return direct;
  for (final child in _children(node)) {
    final identity = _identity(child);
    if (identity != null) return 'container:${node['type']}:$identity';
  }
  return null;
}

Set<String> _descendants(Map<String, dynamic> node) {
  final result = <String>{};
  final stack = <Map<String, dynamic>>[node];
  while (stack.isNotEmpty) {
    final current = stack.removeLast();
    final id = _blockId(current);
    if (id != null) result.add(id);
    stack.addAll(_children(current));
  }
  return result;
}

Set<int> _stablePositions(List<int> sequence) {
  final tails = <int>[];
  final previous = List<int>.filled(sequence.length, -1);
  for (var index = 0; index < sequence.length; index++) {
    var low = 0;
    var high = tails.length;
    while (low < high) {
      final middle = (low + high) >> 1;
      if (sequence[tails[middle]] < sequence[index]) {
        low = middle + 1;
      } else {
        high = middle;
      }
    }
    previous[index] = low == 0 ? -1 : tails[low - 1];
    if (low == tails.length) {
      tails.add(index);
    } else {
      tails[low] = index;
    }
  }
  final stable = <int>{};
  var index = tails.isEmpty ? -1 : tails.last;
  while (index != -1) {
    stable.add(sequence[index]);
    index = previous[index];
  }
  return stable;
}

List<VersionBlockChange> compareDocumentBlocks(
  Map<String, dynamic> current,
  Map<String, dynamic> target,
) {
  final before = _children(current);
  final after = _children(target);
  final beforeIds = before.map(_identity).toList();
  final afterIds = after.map(_identity).toList();
  final matched = <int, int>{};
  final used = <int>{};
  final indicesById = <String, List<int>>{};
  for (var i = 0; i < beforeIds.length; i++) {
    final id = beforeIds[i];
    if (id != null) indicesById.putIfAbsent(id, () => []).add(i);
  }
  final offsets = <String, int>{};
  for (var j = 0; j < after.length; j++) {
    final id = afterIds[j];
    if (id == null) continue;
    final candidates = indicesById[id];
    final offset = offsets[id] ?? 0;
    if (candidates != null && offset < candidates.length) {
      final index = candidates[offset];
      offsets[id] = offset + 1;
      matched[j] = index;
      used.add(index);
    }
  }
  final descendantsByType = <String, List<int>>{};
  for (var i = 0; i < before.length; i++) {
    if (_blockId(before[i]) != null) continue;
    for (final id in _descendants(before[i])) {
      descendantsByType
          .putIfAbsent('${before[i]['type']}:$id', () => [])
          .add(i);
    }
  }
  for (var j = 0; j < after.length; j++) {
    final node = after[j];
    if (matched.containsKey(j) || _blockId(node) != null) continue;
    int? earliest;
    for (final id in _descendants(node)) {
      for (final candidate
          in descendantsByType['${node['type']}:$id'] ?? const <int>[]) {
        if (!used.contains(candidate)) {
          if (earliest == null || candidate < earliest) earliest = candidate;
          break;
        }
      }
    }
    if (earliest != null) {
      matched[j] = earliest;
      used.add(earliest);
    }
  }
  for (final exact in [true, false]) {
    final candidates = <String, List<int>>{};
    for (var i = 0; i < before.length; i++) {
      if (beforeIds[i] != null || used.contains(i)) continue;
      final key = exact ? _serialize(before[i]) : '${before[i]['type']}';
      candidates.putIfAbsent(key, () => []).add(i);
    }
    final offsets = <String, int>{};
    for (var j = 0; j < after.length; j++) {
      if (matched.containsKey(j) || afterIds[j] != null) continue;
      final key = exact ? _serialize(after[j]) : '${after[j]['type']}';
      final choices = candidates[key];
      final offset = offsets[key] ?? 0;
      if (choices != null && offset < choices.length) {
        final index = choices[offset];
        offsets[key] = offset + 1;
        matched[j] = index;
        used.add(index);
      }
    }
  }
  final stable = _stablePositions([
    for (var j = 0; j < after.length; j++)
      if (matched.containsKey(j)) matched[j]!,
  ]);
  final changes = <VersionBlockChange>[];
  for (var j = 0; j < after.length; j++) {
    final i = matched[j];
    final old = i == null ? null : before[i];
    final moved = i != null && !stable.contains(i);
    final kind = old == null
        ? '新增'
        : _serialize(old) != _serialize(after[j])
        ? '修改'
        : moved
        ? '移动'
        : null;
    if (kind != null) {
      changes.add(
        VersionBlockChange(
          kind: kind,
          before: old,
          after: after[j],
          moved: moved,
          beforePosition: i == null ? null : i + 1,
          afterPosition: j + 1,
        ),
      );
    }
  }
  for (var i = 0; i < before.length; i++) {
    if (!used.contains(i)) {
      changes.add(
        VersionBlockChange(
          kind: '移除',
          before: before[i],
          beforePosition: i + 1,
        ),
      );
    }
  }
  return changes;
}

Map<String, VersionAssetChange> _assetReferences(
  Map<String, dynamic> document,
) {
  final result = <String, VersionAssetChange>{};
  void visit(Map<String, dynamic> node, String path) {
    final attrs = node['attrs'] is Map ? node['attrs'] as Map : const {};
    final blockId = attrs['blockId'] is String
        ? attrs['blockId'] as String
        : path;
    final keys = node['type'] == 'diagram'
        ? ['sourceAssetId', 'previewAssetId']
        : node['type'] == 'attachment' || node['type'] == 'assetImage'
        ? ['assetId']
        : <String>[];
    for (final key in keys) {
      final id = attrs[key];
      if (id is String) {
        final label = attrs['filename'] is String
            ? attrs['filename'] as String
            : node['type'] == 'diagram'
            ? (key == 'sourceAssetId' ? '图表源文件' : '图表预览图')
            : '图片';
        result['$blockId:$key:$id'] = VersionAssetChange(
          assetId: id,
          blockId: blockId,
          label: label,
        );
      }
    }
    final children = _children(node);
    for (var i = 0; i < children.length; i++) {
      visit(children[i], '$path/$i');
    }
  }

  visit(document, 'doc');
  return result;
}

VersionAssetChanges compareVersionAssets(
  Map<String, dynamic> current,
  Map<String, dynamic> target,
) {
  final old = _assetReferences(current);
  final next = _assetReferences(target);
  return VersionAssetChanges(
    added: [
      for (final key in next.keys)
        if (!old.containsKey(key)) next[key]!,
    ],
    removed: [
      for (final key in old.keys)
        if (!next.containsKey(key)) old[key]!,
    ],
  );
}

String versionBlockText(Object? value) {
  if (value is! Map) return '';
  if (value['text'] is String) return value['text'] as String;
  if (value['content'] is List && (value['content'] as List).isNotEmpty) {
    return (value['content'] as List).map(versionBlockText).join();
  }
  final attrs = value['attrs'];
  if (attrs is Map) {
    for (final key in ['filename', 'title', 'code']) {
      if (attrs[key] is String && (attrs[key] as String).isNotEmpty) {
        return attrs[key] as String;
      }
    }
  }
  return switch (value['type']) {
    'paragraph' => '空段落',
    'heading' => '空标题',
    'horizontalRule' => '分隔线',
    'assetImage' => '图片',
    'attachment' => '附件',
    'diagram' => '图表',
    _ => '内容块',
  };
}
