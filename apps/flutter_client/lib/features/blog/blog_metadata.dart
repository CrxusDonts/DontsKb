import 'dart:convert';

bool validBlogSlug(String value) =>
    value.length <= 100 &&
    RegExp(r'^[a-z0-9]+(?:-[a-z0-9]+)*$').hasMatch(value);

List<Map<String, String>> collectPublishableAttachments(Object? editor) {
  final result = <String, Map<String, String>>{};
  void visit(Object? node) {
    if (node is! Map) return;
    final attrs = node['attrs'];
    if (node['type'] == 'attachment' &&
        attrs is Map &&
        attrs['assetId'] is String &&
        attrs['filename'] is String) {
      final id = attrs['assetId'] as String;
      result.putIfAbsent(
        id,
        () => {'id': id, 'filename': attrs['filename'] as String},
      );
    }
    final children = node['content'];
    if (children is List) {
      for (final child in children) {
        visit(child);
      }
    }
  }

  visit(editor);
  return result.values.toList();
}

Object? _canonical(Object? value) {
  if (value is Map) {
    final keys = value.keys.whereType<String>().toList()..sort();
    return {for (final key in keys) key: _canonical(value[key])};
  }
  if (value is List) return value.map(_canonical).toList();
  return value;
}

bool blogValuesEqual(Object? a, Object? b) =>
    jsonEncode(_canonical(a)) == jsonEncode(_canonical(b));

enum DraftReconciliation { confirmed, retry, conflict }

DraftReconciliation reconcileBlogDraft({
  required int baseRevision,
  required int remoteRevision,
  required Object? submitted,
  required Object? remoteValue,
}) {
  if (remoteRevision == baseRevision + 1 &&
      blogValuesEqual(submitted, remoteValue)) {
    return DraftReconciliation.confirmed;
  }
  if (remoteRevision == baseRevision) return DraftReconciliation.retry;
  return DraftReconciliation.conflict;
}
