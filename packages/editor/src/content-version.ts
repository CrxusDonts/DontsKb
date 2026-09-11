import type { EditorDocument } from './content-schema';
import { parseValidatedDocument } from './content-validation';
import { CURRENT_CONTENT_SCHEMA_VERSION } from './content-schema-version';
export {
  CURRENT_CONTENT_SCHEMA_VERSION,
  SUPPORTED_CONTENT_SCHEMA_VERSIONS,
  requireSupportedContentSchemaVersion,
  type ContentSchemaVersion,
} from './content-schema-version';

export function parseVersionedDocument(input: unknown, version: number): EditorDocument {
  return parseValidatedDocument(input, version);
}

export function migrateEditorDocument(
  input: unknown,
  fromVersion: number,
): {
  content: EditorDocument;
  contentSchemaVersion: typeof CURRENT_CONTENT_SCHEMA_VERSION;
} {
  const content = parseVersionedDocument(input, fromVersion);
  return {
    content:
      fromVersion === CURRENT_CONTENT_SCHEMA_VERSION
        ? content
        : parseVersionedDocument(content, CURRENT_CONTENT_SCHEMA_VERSION),
    contentSchemaVersion: CURRENT_CONTENT_SCHEMA_VERSION,
  };
}
