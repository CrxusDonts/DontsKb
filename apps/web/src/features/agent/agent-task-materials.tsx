import { AgentToolResult } from '@dontskb/ui/agent-tool-result';
import { useEffect, useRef, useState } from 'react';
import { Button } from '../../ui/button';
import { AgentRawResult, type ConversationPurpose } from './agent-business-result';
import { AgentMarkdown } from './agent-markdown';
import type { AgentSnapshot } from './agent-types';

type Artifact = AgentSnapshot['artifacts'][number];
export type ReadTaskArtifact = (artifact: Artifact, signal: AbortSignal) => Promise<{ content: string }>;

function captureResult(text: string) {
  try {
    const result: unknown = JSON.parse(text);
    if (!result || typeof result !== 'object') return undefined;
    const item = result as Record<string, unknown>;
    if (
      typeof item.title !== 'string' ||
      !item.title.trim() ||
      item.title.length > 300 ||
      typeof item.summary !== 'string' ||
      !item.summary.trim() ||
      item.summary.length > 2000 ||
      !Array.isArray(item.suggestions) ||
      item.suggestions.length < 1 ||
      item.suggestions.length > 5 ||
      item.suggestions.some(value => typeof value !== 'string' || !value.trim() || value.length > 500) ||
      (item.limitations !== null && (typeof item.limitations !== 'string' || item.limitations.length > 1000))
    )
      return undefined;
    return {
      title: item.title,
      summary: item.summary,
      suggestions: item.suggestions as string[],
      limitations: item.limitations as string | null,
    };
  } catch {
    return undefined;
  }
}

function MaterialBody({ content, structured }: { content: string; structured: boolean }) {
  if (!structured) return <AgentMarkdown text={content} />;
  const result = captureResult(content);
  return result ? (
    <div className="space-y-3">
      <p className="m-0 text-xs text-muted">这是整理建议，请在收集箱核对采用状态。</p>
      <h4 className="m-0 text-sm font-semibold">{result.title}</h4>
      <p className="m-0 leading-7">{result.summary}</p>
      <ul className="m-0 space-y-2 pl-5">
        {result.suggestions.map((item, index) => (
          <li key={`${index}:${item}`}>{item}</li>
        ))}
      </ul>
      {result.limitations ? <p className="text-xs text-muted">资料限制：{result.limitations}</p> : null}
      <AgentRawResult text={content} />
    </div>
  ) : (
    <>
      <p role="alert" className="text-danger">
        整理材料格式不完整，请在收集箱重试处理。
      </p>
      <AgentRawResult text={content} status="error" />
    </>
  );
}

function Material({
  artifact,
  purpose,
  loadArtifact,
}: {
  artifact: Artifact;
  purpose: ConversationPurpose;
  loadArtifact: ReadTaskArtifact;
}) {
  const [open, setOpen] = useState(false);
  const [content, setContent] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const load = async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setError(false);
    try {
      const value = await loadArtifact(artifact, controller.signal);
      if (!controller.signal.aborted) setContent(value.content);
    } catch {
      if (!controller.signal.aborted) setError(true);
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  };
  return (
    <AgentToolResult
      tool={artifact.kind === 'draft' ? '建议稿' : artifact.kind === 'evidence' ? '资料依据' : '任务笔记'}
      title={artifact.title}
      meta={`第 ${artifact.revision} 版`}
      status={loading ? 'running' : error ? 'error' : 'success'}
      open={open}
      onOpenChange={value => {
        setOpen(value);
        if (value && content === null && !loading && !error) void load();
      }}
      collapseOnComplete={false}
      maxHeight={null}
    >
      {open ? (
        loading ? (
          <p role="status">正在读取材料…</p>
        ) : error ? (
          <div role="alert">
            材料暂时无法读取，任务记录已保留。
            <Button variant="ghost" size="sm" onClick={() => void load()}>
              重试读取材料
            </Button>
          </div>
        ) : content !== null ? (
          <MaterialBody content={content} structured={purpose === 'capture_enrichment' && artifact.kind === 'draft'} />
        ) : null
      ) : null}
    </AgentToolResult>
  );
}

export function AgentTaskMaterials({
  artifacts,
  purpose = 'chat',
  loadArtifact,
}: {
  artifacts: Artifact[];
  purpose?: ConversationPurpose | undefined;
  loadArtifact: ReadTaskArtifact;
}) {
  if (!artifacts.length) return null;
  return (
    <section className="agent-task-materials my-4 space-y-2" aria-label="任务材料">
      <h3 className="m-0 mb-2 text-xs font-medium text-muted">任务材料 · {artifacts.length}</h3>
      {artifacts.map(artifact => (
        <Material
          key={`${artifact.taskId}:${artifact.id}:${artifact.revision}`}
          artifact={artifact}
          purpose={purpose}
          loadArtifact={loadArtifact}
        />
      ))}
    </section>
  );
}
