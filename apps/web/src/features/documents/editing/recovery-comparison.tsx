import { type EditorDocument, extractPlainText } from '@dontskb/editor';
import { Segmented } from '@dontskb/ui/kit/segmented';
import { Spinner } from '@dontskb/ui/kit/spinner';
import { useState } from 'react';
import { DocumentEditor } from '../../editor/document-editor';
import { VersionComparison } from '../history/version-comparison';

export interface RecoveryVersion {
  title: string;
  content: EditorDocument;
  updatedAt: string | number;
}
function VersionSummary({ label, version }: { label: string; version: RecoveryVersion }) {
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
    <article className="recovery-version min-w-0 rounded-kb-tile border-[0.5px] border-kb-hairline bg-kb-reading-surface-solid p-4">
      <h3 className="m-0 text-sm font-semibold text-kb-ink">{label}</h3>
      <p className="my-1 text-[0.8125rem] tabular-nums text-kb-ink-2">
        <time {...(Number.isNaN(date.getTime()) ? {} : { dateTime: date.toISOString() })}>{timestamp}</time> ·{' '}
        {Array.from(text.replace(/\s/g, '')).length} 字
      </p>
      <p className="my-2 break-words text-sm font-medium text-kb-ink">{version.title || '未命名页面'}</p>
      <DocumentEditor
        content={version.content}
        editable={false}
        onChange={() => undefined}
        ariaLabel={`${label}只读预览`}
      />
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
  const [view, setView] = useState<'diff' | 'full'>('full');
  return (
    <section role="region" aria-label="本机与服务器版本对比" className="recovery-comparison my-4 min-w-0 text-kb-fg">
      <Segmented
        aria-label="草稿查看方式"
        value={view}
        onValueChange={setView}
        options={[
          { value: 'diff', label: '差异' },
          { value: 'full', label: '全文' },
        ]}
      />
      {view === 'diff' && local && server ? (
        <VersionComparison current={server} target={local} purpose="recovery" />
      ) : (
        <div className="mt-4 grid min-w-0 gap-4 md:grid-cols-2">
          {local ? (
            <VersionSummary label="本设备未同步的修改" version={local} />
          ) : (
            <p className="text-sm text-kb-fg-muted">
              {loading && <Spinner className="me-1.5 align-middle" />}
              {loading ? '正在读取本机草稿…' : '本机草稿暂不可预览，内容仍会保留。'}
            </p>
          )}
          {server ? (
            <VersionSummary label="服务器已保存版本" version={server} />
          ) : (
            <p className="text-sm text-kb-fg-muted">
              {loading && <Spinner className="me-1.5 align-middle" />}
              {loading ? '正在读取服务器版本…' : (error ?? '服务器版本暂不可用；本机草稿仍会保留。')}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
