/// Current Tiptap document content schema version shared with the backend.
const int kDocumentSchemaVersion = 4;

/// Returns whether [content] is a supported v4 document content envelope.
bool isSupportedDocumentContent(Object? content) =>
    content is Map &&
    content['schemaVersion'] == kDocumentSchemaVersion &&
    content['editor'] is Map;
