import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';

import { useApiClient } from '../../app/providers';
import { queryKeys } from '../../app/query-keys';
import { containModalFocus } from '../workspace/modal-focus';
import { documentTreeQueryKey } from '../workspace/use-document-tree';
import {
  createWorkspaceImportApi,
  type ImportedDocument,
  ImportOutcomeUnknownError,
  type ImportPreview,
  type WorkspaceImportApi,
} from './import-api';

export type { WorkspaceImportApi } from './import-api';
export { ImportOutcomeUnknownError } from './import-api';

const maxInputBytes = 20 * 1024 * 1024;

function selectedFilesError(files: readonly File[]): string | null {
  if (files.length === 0) return '请选择要导入的 Markdown 或 ZIP 文件。';
  if (files.length > 100) return '一次最多导入 100 个 Markdown 页面。';
  if (files.reduce((size, file) => size + file.size, 0) > maxInputBytes) return '选择的文件总计超过 20 MiB。';
  const zipFiles = files.filter(file => file.name.toLocaleLowerCase().endsWith('.zip'));
  const markdownOnly = files.every(file => file.name.toLocaleLowerCase().endsWith('.md'));
  if (!markdownOnly && !(files.length === 1 && zipFiles.length === 1)) return '请选择一份 ZIP，或多份 Markdown 文件。';
  return null;
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message.length > 0 ? error.message : fallback;
}

export function ImportDialog({
  open,
  api,
  onClose,
  onImported,
}: {
  open: boolean;
  api?: WorkspaceImportApi;
  onClose: () => void;
  onImported?: (documents: ImportedDocument[]) => void;
}) {
  const apiClient = useApiClient();
  const importApi = useMemo(() => api ?? createWorkspaceImportApi(apiClient), [api, apiClient]);
  const queryClient = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLElement>(null);
  const previewAbort = useRef<AbortController | null>(null);
  const previewGeneration = useRef(0);
  const onCloseRef = useRef(onClose);
  const busyRef = useRef<'preview' | 'import' | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [busy, setBusy] = useState<'preview' | 'import' | null>(null);
  const [error, setError] = useState<string | null>(null);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) {
      previewGeneration.current += 1;
      previewAbort.current?.abort();
      setFiles([]);
      setPreview(null);
      setError(null);
      return;
    }
    input.current?.focus({ preventScroll: true });
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || busyRef.current === 'import') return;
      event.preventDefault();
      previewAbort.current?.abort();
      onCloseRef.current();
    };
    window.addEventListener('keydown', escape);
    return () => {
      previewAbort.current?.abort();
      window.removeEventListener('keydown', escape);
    };
  }, [open]);

  if (!open) return null;

  const select = (selected: File[]) => {
    previewGeneration.current += 1;
    previewAbort.current?.abort();
    setFiles(selected);
    setPreview(null);
    setError(selectedFilesError(selected));
  };

  const requestPreview = async () => {
    if (busyRef.current !== null) return;
    const validation = selectedFilesError(files);
    if (validation !== null) {
      setError(validation);
      return;
    }
    const controller = new AbortController();
    const generation = ++previewGeneration.current;
    previewAbort.current = controller;
    busyRef.current = 'preview';
    setBusy('preview');
    setError(null);
    try {
      const result = await importApi.preview(files, controller.signal);
      if (!controller.signal.aborted && previewGeneration.current === generation) setPreview(result);
    } catch (caught) {
      if (!controller.signal.aborted) setError(errorMessage(caught, '无法预览导入内容，请重试。'));
    } finally {
      if (previewAbort.current === controller) previewAbort.current = null;
      busyRef.current = null;
      setBusy(null);
    }
  };

  const commit = async () => {
    if (busyRef.current !== null || preview === null) return;
    busyRef.current = 'import';
    dialog.current?.focus({ preventScroll: true });
    setBusy('import');
    setError(null);
    const invalidateWorkspace = () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: documentTreeQueryKey }),
        queryClient.invalidateQueries({ queryKey: queryKeys.search.root }),
        queryClient.invalidateQueries({ queryKey: queryKeys.workspaceTags.root }),
        queryClient.invalidateQueries({ queryKey: queryKeys.documents.tagsRoot }),
        queryClient.invalidateQueries({ queryKey: queryKeys.documents.backlinksRoot }),
      ]);
    try {
      const result = await importApi.importWorkspace(files);
      await invalidateWorkspace();
      onImported?.(result.documents);
      onCloseRef.current();
    } catch (caught) {
      if (caught instanceof ImportOutcomeUnknownError) {
        setPreview(null);
        await invalidateWorkspace();
      }
      setError(
        caught instanceof ImportOutcomeUnknownError
          ? caught.message
          : errorMessage(caught, '导入失败，请检查文件后重试。'),
      );
    } finally {
      busyRef.current = null;
      setBusy(null);
    }
  };

  const cancel = () => {
    if (busyRef.current === 'import') return;
    previewGeneration.current += 1;
    previewAbort.current?.abort();
    onCloseRef.current();
  };

  return (
    <div className="document-dialog-backdrop">
      <section
        ref={dialog}
        className="document-dialog import-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="import-dialog-title"
        tabIndex={-1}
        onKeyDown={containModalFocus}
      >
        <div className="document-dialog-kicker">Markdown 交换格式</div>
        <h2 id="import-dialog-title">导入 Markdown</h2>
        <p>选择多份 .md 文件，或一份包含 Markdown 与附件的 ZIP。预览不会写入工作区，确认导入后只会新建页面。</p>
        <label className="import-file-field">
          <span>文件</span>
          <input
            ref={input}
            type="file"
            accept=".md,.zip,text/markdown,application/zip"
            multiple
            disabled={busy !== null}
            aria-label="选择 Markdown 或 ZIP 文件"
            onChange={event => select(Array.from(event.currentTarget.files ?? []))}
          />
        </label>
        {files.length === 0 ? null : (
          <p className="import-selection" role="status">
            已选择 {files.length} 个文件
          </p>
        )}
        {error === null ? null : (
          <p className="dialog-error" role="alert">
            {error}
          </p>
        )}
        {preview === null ? null : (
          <div className="import-preview">
            <div className="import-preview-summary">
              <strong>{preview.documents.length} 个页面</strong>
              <span>{preview.assetCount} 个附件</span>
            </div>
            <ul className="import-document-list" role="tree" aria-label="导入页面预览">
              {preview.documents.map(document => (
                <li key={document.path} role="treeitem">
                  <span className="import-document-path">{document.path}</span>
                  <strong>{document.title}</strong>
                  {document.parentPath === null ? null : <span>上级：{document.parentPath}</span>}
                  {document.tags.length === 0 ? null : (
                    <span className="import-tags">
                      {document.tags.map(tag => (
                        <span key={tag}>{tag}</span>
                      ))}
                    </span>
                  )}
                </li>
              ))}
            </ul>
            {preview.warnings.length === 0 ? null : (
              <section className="import-warnings" aria-labelledby="import-warning-title">
                <h3 id="import-warning-title">导入提醒</h3>
                <ul>
                  {preview.warnings.map((warning, index) => (
                    <li key={`${warning.path}:${index}`}>
                      <strong>{warning.path}</strong>：{warning.message}
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        )}
        <div className="document-dialog-actions">
          <button type="button" disabled={busy === 'import'} onClick={cancel}>
            取消
          </button>
          <button type="button" disabled={busy !== null || files.length === 0} onClick={() => void requestPreview()}>
            {busy === 'preview' ? '正在预览…' : '预览导入'}
          </button>
          {preview === null ? null : (
            <button className="primary-button" type="button" disabled={busy !== null} onClick={() => void commit()}>
              {busy === 'import' ? '正在导入…' : '确认导入'}
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
