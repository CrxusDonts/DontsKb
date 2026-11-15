import type { EditorDocument } from './content-schema';
import { parseValidatedDocument } from './content-validation';
export {
  CURRENT_CONTENT_SCHEMA_VERSION,
  SUPPORTED_CONTENT_SCHEMA_VERSIONS,
  requireSupportedContentSchemaVersion,
  type ContentSchemaVersion,
} from './content-schema-version';

export function parseVersionedDocument(input: unknown, version: number): EditorDocument {
  return parseValidatedDocument(input, version);
}
