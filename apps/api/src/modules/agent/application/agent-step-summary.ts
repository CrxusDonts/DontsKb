/** UI records are bounded projections, separate from raw provider/observer payloads. */
const fields = ['query', 'documentId', 'contextId', 'proposalId', 'blockId', 'title', 'view', 'revision', 'baseRevision', 'limit', 'offset', 'maxCharacters', 'action', 'status', 'summary', 'totalCharacters', 'totalBlocks', 'baseProposalId', 'toolCallCount', 'stopReason'] as const;
function object(value: unknown): Record<string, unknown> | undefined {
 return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}
function text(value: string, length = 240) {
 return value.replace(/\b(?:sk-[\w-]{16,}|tvly-[\w-]{16,}|Bearer\s+[\w.+/-]+=*)/gi, '[redacted]').slice(0, length);
}
function projection(value: unknown) {
 const source = object(value); const result: Record<string, unknown> = {};
 if (!source) return result;
 for (const field of fields) {
  const value = source[field];
  if (typeof value === 'string') result[field] = text(value);
  else if (typeof value === 'number' && Number.isFinite(value)) result[field] = value;
 }
 if (typeof source.url === 'string') {
  try { const url = new URL(source.url); if (['http:', 'https:'].includes(url.protocol)) result.url = text(`${url.origin}${url.pathname}`); } catch { /* No unvalidated URLs in summaries. */ }
 }
 if (Array.isArray(source.blockIds)) { result.blockCount = source.blockIds.length; result.blockIds = source.blockIds.slice(0, 8).filter(v => typeof v === 'string').map(v => text(v, 80)); }
 return result;
}
export function summarizeToolInput(value: unknown) {
 const result = projection(value); const source = object(value);
 if (source?.cursor) result.continuation = true;
 let request = source;
 if (typeof source?.requestJson === 'string' && source.requestJson.length <= 150000) {
  try { request = object(JSON.parse(source.requestJson)); } catch { result.requestParseStatus = 'invalid'; }
 }
 if (request && request !== source) Object.assign(result, projection(request));
 if (Array.isArray(request?.operations)) result.operationCount = request.operations.length;
 return result;
}
export function summarizeToolResult(value: unknown) {
 const result = projection(value); const source = object(value);
 const body = typeof value === 'string' ? value : typeof source?.text === 'string' ? source.text : undefined;
 if (body !== undefined) { result.excerpt = text(body, 1200); result.truncated = body.length > 1200; }
 const items = Array.isArray(value) ? value : Array.isArray(source?.items) ? source.items : Array.isArray(source?.sources) ? source.sources : undefined;
 if (items) { result.itemCount = items.length; result.items = items.slice(0, 5).map(item => {
  const row = projection(item); const source = object(item);
  const excerpt = source?.snippet ?? source?.text ?? source?.excerpt;
  if (typeof excerpt === 'string') row.excerpt = text(excerpt, 300);
  return row;
 }); result.itemsTruncated = items.length > 5; }
 if (source && 'nextCursor' in source) result.hasMore = Boolean(source.nextCursor);
 return result;
}
