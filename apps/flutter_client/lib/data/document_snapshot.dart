Map<String, dynamic> _freezeMap(Map<dynamic, dynamic> value) =>
    Map.unmodifiable({
      for (final e in value.entries) e.key as String: _freeze(e.value),
    });

Object? _freeze(Object? value) => switch (value) {
  Map() => _freezeMap(value),
  List() => List<dynamic>.unmodifiable(value.map(_freeze)),
  _ => value,
};

bool _equal(Object? a, Object? b) {
  if (identical(a, b)) return true;
  if (a is Map && b is Map) {
    return a.length == b.length &&
        a.keys.every((k) => b.containsKey(k) && _equal(a[k], b[k]));
  }
  if (a is List && b is List) {
    if (a.length != b.length) return false;
    for (var i = 0; i < a.length; i++) {
      if (!_equal(a[i], b[i])) return false;
    }
    return true;
  }
  return a == b;
}

/// Immutable title and body shared by the editor, save attempts and local drafts.
final class DocumentSnapshot {
  DocumentSnapshot({required this.title, required Map<String, dynamic> content})
    : content = _freezeMap(content);

  DocumentSnapshot._(this.title, this.content);

  DocumentSnapshot updated({String? title, Map<String, dynamic>? editor}) =>
      DocumentSnapshot._(
        title ?? this.title,
        editor == null
            ? content
            : Map.unmodifiable({...content, 'editor': _freezeMap(editor)}),
      );
  final String title;
  final Map<String, dynamic> content;
  bool same(DocumentSnapshot other) =>
      title == other.title && _equal(content, other.content);
}
