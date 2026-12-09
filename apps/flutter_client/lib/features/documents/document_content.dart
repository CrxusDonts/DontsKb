import 'package:uuid/uuid.dart';

import '../../data/document_content_schema.dart';

export '../../data/document_content_schema.dart'
    show kDocumentSchemaVersion, isSupportedDocumentContent;

/// Extracts the `editor` map from a valid v4 document [content] envelope.
Map<String, dynamic>? extractEditorMap(Object? content) {
  if (!isSupportedDocumentContent(content)) return null;
  return Map<String, dynamic>.from((content as Map)['editor'] as Map);
}

/// Extracts a v4 Tiptap `'doc'` node map from [content], or `null` if invalid.
Map<String, dynamic>? extractEditorDoc(Object? content) {
  final editor = extractEditorMap(content);
  if (editor == null || editor['type'] != 'doc') return null;
  return editor;
}

/// Wraps a serialized Tiptap [editor] map in the v4 document content envelope.
Map<String, dynamic> wrapDocumentContent(Map<String, dynamic> editor) => {
  'schemaVersion': kDocumentSchemaVersion,
  'editor': editor,
};

/// Creates a minimal empty v4 document content envelope with one paragraph block.
Map<String, dynamic> createEmptyDocumentContent({String? blockId}) =>
    wrapDocumentContent({
      'type': 'doc',
      'content': [
        {
          'type': 'paragraph',
          'attrs': {'blockId': blockId ?? const Uuid().v4()},
        },
      ],
    });
