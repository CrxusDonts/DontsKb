import { type BlockCitation, parseBlockCitation } from './agent-citation';
import { safeAgentUrl } from './agent-stream';

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}
export function sourcesFrom(steps: Record<string, unknown>[]) {
  const sources = new Map<string, { title: string; url: string; documentId: string; citation: BlockCitation | null }>();
  for (const step of steps) {
    if (!Array.isArray(step.sources)) continue;
    for (const value of step.sources) {
      const source = record(value);
      if (!source) continue;
      const url = typeof source.url === 'string' ? safeAgentUrl(source.url) : '';
      const documentId =
        typeof source.documentId === 'string' ? source.documentId : typeof source.id === 'string' ? source.id : '';
      if (!url && !documentId) continue;
      const citation = parseBlockCitation(source);
      sources.set(citation?.citationId ?? (url || documentId), {
        title: String(source.title ?? '参考来源'),
        url,
        documentId,
        citation,
      });
    }
  }
  return [...sources.values()];
}
