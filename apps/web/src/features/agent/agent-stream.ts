import { documentLinkTarget } from '../documents/document-link-target';

/** Incremental SSE decoder. The caller owns authorization, reconnects and sequence deduplication. */
export async function readAgentStream(response: Response, onEvent: (value: unknown) => void, signal: AbortSignal) {
  if (!response.ok || !response.body) throw new Error('无法连接助手事件流');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    while (!signal.aborted) {
      const { value, done } = await reader.read();
      buffer = (buffer + decoder.decode(value, { stream: !done })).replace(/\r\n/g, '\n');
      let boundary: number;
      while ((boundary = buffer.indexOf('\n\n')) >= 0) {
        const frame = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        const data = frame
          .split('\n')
          .filter(line => line.startsWith('data:'))
          .map(line => line.slice(5).trimStart())
          .join('\n');
        if (data) onEvent(JSON.parse(data) as unknown);
      }
      if (done) break;
    }
  } finally {
    reader.releaseLock();
  }
}

export const agentDocumentTarget = documentLinkTarget;
export function safeAgentUrl(value: string): string {
  if (agentDocumentTarget(value)) return value;
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) ? url.href : '';
  } catch {
    return '';
  }
}
