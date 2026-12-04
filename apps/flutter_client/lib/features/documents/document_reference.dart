import 'package:dio/dio.dart';

import '../../data/api_client.dart';
import 'document_content.dart';

typedef DocumentReference = ({String documentId, String? blockId});

List<Map<String, dynamic>> documentAncestors(
  List<dynamic> tree,
  String? documentId,
) {
  final byId = <String, Map<String, dynamic>>{
    for (final node in tree)
      if (node is Map && node['id'] is String)
        node['id'] as String: Map<String, dynamic>.from(node),
  };
  final ancestors = <Map<String, dynamic>>[];
  final visited = <String>{?documentId};
  var parent = byId[documentId]?['parentId'];
  while (parent is String && visited.add(parent)) {
    final node = byId[parent];
    if (node == null) break;
    ancestors.add(node);
    parent = node['parentId'];
  }
  return ancestors.reversed.toList();
}

String documentLocationLabel(List<dynamic> tree, String documentId) => [
  '个人空间',
  for (final page in documentAncestors(tree, documentId))
    switch (page['title']) {
      final String title when title.isNotEmpty => title,
      _ => '无标题',
    },
].join(' / ');

class DocumentReferenceSnapshot {
  const DocumentReferenceSnapshot(this.title, this.editor, this.updatedAt);

  final String title;
  final Map<String, dynamic> editor;
  final DateTime? updatedAt;

  static Future<DocumentReferenceSnapshot> read(
    ApiClient api,
    String id,
    CancelToken request,
  ) async {
    final raw = await api.get(
      '/api/v1/documents/${Uri.encodeComponent(id)}',
      cancelToken: request,
    );
    if (raw case {
      'title': final String title,
      'content': final Object? content,
    }) {
      if (extractEditorMap(content) case final editor?) {
        final updated = raw['updatedAt'];
        return DocumentReferenceSnapshot(
          title.isEmpty ? '无标题' : title,
          editor,
          updated is String ? DateTime.tryParse(updated)?.toLocal() : null,
        );
      }
    }
    throw const FormatException('无法读取页面预览');
  }

  String get excerpt {
    final characters = _text(editor).expand((part) => part.runes).take(240);
    final value = String.fromCharCodes(characters).trim();
    return value.isEmpty ? '此页面暂无正文' : value;
  }

  int get characterCount => _text(editor).fold(
    0,
    (count, part) => count + part.replaceAll(RegExp(r'\s'), '').runes.length,
  );

  static Iterable<String> _text(Object? value, [int depth = 0]) sync* {
    if (value is! Map || depth > 50) return;
    if (value['text'] case final String text) yield text;
    if (value case {
      'type': 'internalLink',
      'attrs': {'label': final String label},
    }) {
      yield label;
    }
    if (value['content'] case final List children) {
      for (final child in children) {
        yield* _text(child, depth + 1);
      }
      yield ' ';
    }
  }
}
