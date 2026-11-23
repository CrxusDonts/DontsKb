class OutlineEntry {
  const OutlineEntry({
    required this.blockId,
    required this.title,
    required this.level,
  });
  final String blockId;
  final String title;
  final int level;
}

List<OutlineEntry> deriveDocumentOutline(Map<String, dynamic> document) {
  final result = <OutlineEntry>[];
  String text(Object? value) {
    if (value is! Map) return '';
    if (value['type'] == 'text') {
      return value['text'] is String ? value['text'] as String : '';
    }
    final children = value['content'];
    return children is List ? children.map(text).join() : '';
  }

  void visit(Object? value) {
    if (value is! Map) return;
    final attrs = value['attrs'];
    if (value['type'] == 'heading' &&
        attrs is Map &&
        attrs['blockId'] is String &&
        attrs['level'] is int) {
      final id = attrs['blockId'] as String;
      final title = text(value).trim();
      final level = attrs['level'] as int;
      if (id.isNotEmpty && title.isNotEmpty && level >= 1 && level <= 6) {
        result.add(OutlineEntry(blockId: id, title: title, level: level));
      }
    }
    final children = value['content'];
    if (children is List) {
      for (final child in children) {
        visit(child);
      }
    }
  }

  visit(document);
  return result;
}
