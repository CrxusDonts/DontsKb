import { type EditorDocument, extractPlainText } from '@dontskb/editor';
import { useState } from 'react';
import { DocumentEditor } from '../editor/document-editor';

export interface RecoveryVersion {
  title: string;
  content: EditorDocument;
  updatedAt: string | number;
}
function VersionSummary({ label, version }: { label: string; version: RecoveryVersion }) {
  const [expanded, setExpanded] = useState(false);
  const text = extractPlainText(version.content);
  const date = new Date(version.updatedAt);
  const timestamp = Number.isNaN(date.getTime())
    ? '修改时间未知'
    : date.toLocaleString('zh-CN', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      });
  return (
    <article className="recovery-version min-w-0 rounded-xl border border-subtle bg-surface p-3">
      <h3 className="m-0 text-sm font-semibold">{label}</h3>
      <p className="my-1 text-[0.8125rem] text-muted">
        <time {...(Number.isNaN(date.getTime()) ? {} : { dateTime: date.toISOString() })}>{timestamp}</time> ·{' '}
        {Array.from(text.replace(/\s/g, '')).length} 字
      </p>
      <p className="my-2 break-words text-sm font-medium">{version.title || '未命名页面'}</p>
      <p className="my-2 line-clamp-3 break-words whitespace-pre-wrap text-sm leading-6 text-muted">
        {text.slice(0, 180) || '正文为空'}
      </p>
      <details onToggle={event => setExpanded(event.currentTarget.open)}>
        <summary className="cursor-pointer text-[0.8125rem] text-accent focus-visible:outline-2 focus-visible:outline-focus">
          查看完整版本
        </summary>
        {expanded ? (
          <DocumentEditor
            content={version.content}
            editable={false}
            onChange={() => undefined}
            ariaLabel={`${label}只读预览`}
          />
        ) : null}
      </details>
    </article>
  );
}
export function RecoveryComparison({
  local,
  server,
  loading = false,
  error,
}: {
  local: RecoveryVersion | null;
  server: RecoveryVersion | null;
  loading?: boolean;
  error?: string | undefined;
}) {
  return (
    <section
      role="region"
      aria-label="本机与服务器版本对比"
      className="recovery-comparison my-4 grid gap-3 sm:grid-cols-2"
    >
      {local ? (
        <VersionSummary label="本设备未同步的修改" version={local} />
      ) : (
        <p className="text-sm text-muted">{loading ? '正在读取本机草稿…' : '本机草稿暂不可预览，内容仍会保留。'}</p>
      )}
      {server ? (
        <VersionSummary label="服务器已保存版本" version={server} />
      ) : (
        <p className="text-sm text-muted">
          {loading ? '正在读取服务器版本…' : (error ?? '服务器版本暂不可用；本机草稿仍会保留。')}
        </p>
      )}
    </section>
  );
}
