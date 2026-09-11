/** UI records are bounded projections, separate from raw provider/observer payloads. */
const fields = [
  'query',
  'documentId',
  'contextId',
  'proposalId',
  'blockId',
  'title',
  'view',
  'revision',
  'baseRevision',
  'limit',
  'offset',
  'maxCharacters',
  'action',
  'status',
  'summary',
  'totalCharacters',
  'totalBlocks',
  'toolCallCount',
  'stopReason',
] as const;
function object(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}
function text(value: string, length = 240) {
  return value.replace(/\b(?:sk-[\w-]{16,}|tvly-[\w-]{16,}|Bearer\s+[\w.+/-]+=*)/gi, '[redacted]').slice(0, length);
}
/** Whitelisted scalar facts only; shared by the audit timeline and context compaction so one rule bounds both. */
export function projectSafeFacts(value: unknown) {
  const source = object(value);
  const result: Record<string, unknown> = {};
  if (!source) return result;
  for (const field of fields) {
    const value = source[field];
    if (typeof value === 'string') result[field] = text(value);
    else if (typeof value === 'number' && Number.isFinite(value)) result[field] = value;
  }
  if (typeof source.url === 'string') {
    try {
      const url = new URL(source.url);
      if (['http:', 'https:'].includes(url.protocol)) result.url = text(`${url.origin}${url.pathname}`);
    } catch {
      /* No unvalidated URLs in summaries. */
    }
  }
  if (Array.isArray(source.blockIds)) {
    result.blockCount = source.blockIds.length;
    result.blockIds = source.blockIds
      .slice(0, 8)
      .filter(v => typeof v === 'string')
      .map(v => text(v, 80));
  }
  return result;
}
const editTargets = ['blockId', 'afterBlockId', 'beforeBlockId', 'parentBlockId', 'find'] as const;
function summarizeEdit(value: unknown) {
  const source = object(value);
  const result: Record<string, unknown> = {};
  if (!source) return result;
  if (typeof source.type === 'string') result.type = text(source.type, 40);
  for (const field of editTargets)
    if (typeof source[field] === 'string') result[field] = text(source[field] as string, 80);
  if (typeof source.at === 'string') result.at = text(source.at, 10);
  if (typeof source.replaceAll === 'boolean') result.replaceAll = source.replaceAll;
  if (Array.isArray(source.blockIds)) result.blockIds = source.blockIds.length;
  // Fragment sizes identify a runaway write; their bodies stay out of the audit record.
  if (typeof source.markdown === 'string') result.markdownCharacters = source.markdown.length;
  if (Array.isArray(source.blocks)) result.blocks = source.blocks.length;
  return result;
}
export function summarizeToolInput(value: unknown) {
  const result = projectSafeFacts(value);
  const source = object(value);
  if (source?.cursor) result.continuation = true;
  if (typeof source?.markdown === 'string') result.markdownCharacters = source.markdown.length;
  if (Array.isArray(source?.edits)) {
    result.editCount = source.edits.length;
    result.edits = source.edits.slice(0, 8).map(summarizeEdit);
    result.editsTruncated = source.edits.length > 8;
  }
  return result;
}
export function summarizeToolResult(value: unknown) {
  const result = projectSafeFacts(value);
  const source = object(value);
  const body = typeof value === 'string' ? value : typeof source?.text === 'string' ? source.text : undefined;
  if (body !== undefined) {
    result.excerpt = text(body, 1200);
    result.truncated = body.length > 1200;
  }
  const items = Array.isArray(value)
    ? value
    : Array.isArray(source?.items)
      ? source.items
      : Array.isArray(source?.sources)
        ? source.sources
        : undefined;
  if (items) {
    result.itemCount = items.length;
    result.items = items.slice(0, 5).map(item => {
      const row = projectSafeFacts(item);
      const source = object(item);
      const excerpt = source?.snippet ?? source?.text ?? source?.excerpt;
      if (typeof excerpt === 'string') row.excerpt = text(excerpt, 300);
      return row;
    });
    result.itemsTruncated = items.length > 5;
  }
  if (source && 'nextCursor' in source) result.hasMore = Boolean(source.nextCursor);
  return result;
}
