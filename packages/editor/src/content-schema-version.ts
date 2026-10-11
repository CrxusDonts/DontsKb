/** Persisted format identifiers; intentionally independent of Tiptap and validation. */
export const SUPPORTED_CONTENT_SCHEMA_VERSIONS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;
export type ContentSchemaVersion = (typeof SUPPORTED_CONTENT_SCHEMA_VERSIONS)[number];
export const CURRENT_CONTENT_SCHEMA_VERSION = 10 as const;

export function requireSupportedContentSchemaVersion(version: number): ContentSchemaVersion {
  if (!SUPPORTED_CONTENT_SCHEMA_VERSIONS.some(supported => supported === version)) {
    throw new Error(`Unsupported editor content schema version: ${version}.`);
  }
  return version as ContentSchemaVersion;
}
