import { useEffect, useMemo, useRef, useState } from 'react';

import { useApiClient } from '../../app/providers';
import { createWorkspaceExportApi, type WorkspaceExportApi } from './export-api';

export type { WorkspaceExportApi } from './export-api';

interface ExportWorkspaceButtonProps {
  api?: WorkspaceExportApi | undefined;
  beforeExport?: (() => Promise<void>) | undefined;
  disabledReason?: string | undefined;
}

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message.length > 0) return error.message;
  return '导出失败，请重试。';
}

export function ExportWorkspaceButton({ api, beforeExport, disabledReason }: ExportWorkspaceButtonProps) {
  const apiClient = useApiClient();
  const defaultApi = useMemo(() => createWorkspaceExportApi(apiClient), [apiClient]);
  const exportApi = api ?? defaultApi;
  const active = useRef<AbortController | undefined>(undefined);
  const objectUrls = useRef(new Set<string>());
  const releaseTimers = useRef(new Set<ReturnType<typeof setTimeout>>());
  const busyRef = useRef(false);
  const mounted = useRef(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const releaseObjectUrl = (url: string) => {
    if (!objectUrls.current.delete(url)) return;
    URL.revokeObjectURL(url);
  };

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      active.current?.abort();
      for (const timer of releaseTimers.current) clearTimeout(timer);
      releaseTimers.current.clear();
      for (const url of objectUrls.current) URL.revokeObjectURL(url);
      objectUrls.current.clear();
    };
  }, []);

  const download = async () => {
    if (busyRef.current || disabledReason !== undefined) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    const controller = new AbortController();
    active.current = controller;
    try {
      await beforeExport?.();
      controller.signal.throwIfAborted();
      const result = await exportApi.download(controller.signal);
      controller.signal.throwIfAborted();
      if (!mounted.current) return;
      const url = URL.createObjectURL(result.blob);
      objectUrls.current.add(url);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = result.filename;
      document.body.append(anchor);
      try {
        anchor.click();
      } finally {
        anchor.remove();
        const timer = setTimeout(() => {
          releaseTimers.current.delete(timer);
          releaseObjectUrl(url);
        }, 0);
        releaseTimers.current.add(timer);
      }
    } catch (caught) {
      if (!controller.signal.aborted && mounted.current) setError(errorMessage(caught));
    } finally {
      if (active.current === controller) active.current = undefined;
      busyRef.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  return (
    <div className="workspace-export-action">
      <button
        className="save-status-trigger workspace-export-button"
        type="button"
        disabled={disabledReason !== undefined}
        aria-disabled={busy || disabledReason !== undefined}
        onClick={() => void download()}
      >
        {busy ? '正在导出…' : '导出 Markdown 与附件'}
      </button>
      {disabledReason === undefined ? null : <span className="workspace-export-message" role="status">{disabledReason}</span>}
      {error === null ? null : <span className="workspace-export-message workspace-export-error" role="alert">{error}</span>}
    </div>
  );
}
