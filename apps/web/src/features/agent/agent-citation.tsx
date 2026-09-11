import { Button } from '../../ui/button';
import { useEffect, useRef, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useApiClient } from '../../app/providers';

export type BlockCitation = {
  citationId: string;
  documentId: string;
  title: string;
  blockId: string;
  revision: number;
  excerpt: string;
};
export function parseBlockCitation(value: Record<string, unknown>): BlockCitation | null {
  if (
    typeof value.citationId !== 'string' ||
    typeof value.documentId !== 'string' ||
    typeof value.title !== 'string' ||
    typeof value.blockId !== 'string' ||
    typeof value.revision !== 'number' ||
    !Number.isSafeInteger(value.revision) ||
    value.revision < 1 ||
    typeof value.excerpt !== 'string' ||
    !value.excerpt.trim() ||
    value.excerpt.length > 600
  )
    return null;
  return {
    citationId: value.citationId,
    documentId: value.documentId,
    title: value.title,
    blockId: value.blockId,
    revision: value.revision,
    excerpt: value.excerpt,
  };
}

export function AgentCitation({ source }: { source: BlockCitation }) {
  const api = useApiClient();
  const active = useRef<AbortController | null>(null);
  const [status, setStatus] = useState('');
  useEffect(() => () => active.current?.abort(), []);

  async function check() {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    setStatus('正在核对来源版本…');
    try {
      const result = await api.GET('/api/v1/documents/{id}', {
        params: { path: { id: source.documentId } },
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      setStatus(
        !result.data
          ? '来源目前不可访问，以下为回答时的引用。'
          : result.data.revision === source.revision
            ? '与当前文章版本一致'
            : '文章已更新，以下片段来自回答时的版本。',
      );
    } catch {
      if (!controller.signal.aborted) setStatus('暂时无法核对来源版本，可稍后重试。');
    }
  }

  return (
    <details
      className="agent-citation w-full rounded-lg border border-subtle px-3 py-1"
      onToggle={event => {
        if (event.currentTarget.open) void check();
        else active.current?.abort();
      }}
    >
      <summary className="cursor-pointer rounded py-2 leading-relaxed [overflow-wrap:anywhere] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]">
        {source.title} · 区块引用
      </summary>
      <blockquote>{source.excerpt}</blockquote>
      <p>引用版本 {source.revision}</p>
      <p role="status">{status}</p>
      <Link
        className="text-accent underline focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]"
        to="/documents/$documentId"
        params={{ documentId: source.documentId }}
        search={{ block: source.blockId }}
      >
        定位原文区块
      </Link>
      <Button variant="ghost" onClick={() => void check()}>
        重新核对版本
      </Button>
    </details>
  );
}
