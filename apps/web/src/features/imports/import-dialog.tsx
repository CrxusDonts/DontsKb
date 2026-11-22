import { isImeComposing } from '../../ui/ime';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useBackendClient } from '../../app/providers';
import { queryKeys } from '../../app/query-keys';
import { Button } from '@dontskb/ui/kit/button';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@dontskb/ui/kit/dialog';
import { detachNotificationRetry, dismissNotification, notify } from '../../ui/notifications';
import { documentTreeQueryKey } from '../workspace/tree/use-document-tree';
import {
  createWorkspaceImportApi,
  type ImportedDocument,
  ImportOutcomeUnknownError,
  type ImportPreview,
  type ImportResult,
  type WorkspaceImportApi,
} from './import-api';

import { createImportPendingStore } from './import-storage';

export type { WorkspaceImportApi } from './import-api';
export { ImportOutcomeUnknownError } from './import-api';

const maxInputBytes = 6 * 1024 * 1024;

function selectedFilesError(files: readonly File[]): string | null {
  if (files.length === 0) return '请选择要导入的 Markdown、HTML 或 ZIP 文件。';
  if (files.length > 100) return '一次最多导入 100 个 Markdown 页面。';
  if (files.reduce((size, file) => size + file.size, 0) > maxInputBytes) return '选择的文件总计超过 6 MiB。';
  const zipFiles = files.filter(file => file.name.toLocaleLowerCase().endsWith('.zip'));
  const markdownOnly = files.every(file => /\.(md|html?)$/i.test(file.name));
  if (!markdownOnly && !(files.length === 1 && zipFiles.length === 1))
    return '请选择一份 ZIP，或多份 Markdown / HTML 文件。';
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
  const apiClient = useBackendClient();
  const importApi = useMemo(
    () => api ?? createWorkspaceImportApi(apiClient, { pendingStore: createImportPendingStore() }),
    [api, apiClient],
  );
  const queryClient = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const chooseButton = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const previousFocus = useRef(document.activeElement);
  const previewAbort = useRef<AbortController | null>(null);
  const previewGeneration = useRef(0);
  const onCloseRef = useRef(onClose);
  const busyRef = useRef<'preview' | 'import' | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [busy, setBusy] = useState<'preview' | 'import' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  useEffect(() => {
    try {
      setPending(Boolean(importApi.pendingOperation?.()));
    } catch (error) {
      setError(error instanceof Error ? error.message : '无法读取导入状态。');
    }
  }, [importApi]);
  const mounted = useRef(true);
  const confirmedImport = useRef<ImportResult | null>(null);
  const errorNotification = useRef<string | undefined>(undefined);
  const resumePreview = useRef<() => Promise<void>>(async () => {});
  const resumeCommit = useRef<() => Promise<void>>(async () => {});
  const dismissError = () => {
    if (errorNotification.current) dismissNotification('workspace-import', errorNotification.current);
    errorNotification.current = undefined;
  };
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      previewGeneration.current += 1;
      previewAbort.current?.abort();
      if (errorNotification.current) detachNotificationRetry('workspace-import', errorNotification.current);
    };
  }, []);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) {
      previewGeneration.current += 1;
      previewAbort.current?.abort();
      confirmedImport.current = null;
      dismissError();
      setFiles([]);
      setPreview(null);
      setError(null);
      return;
    }
    chooseButton.current?.focus({ preventScroll: true });
    return () => {
      previewAbort.current?.abort();
    };
  }, [open]);

  if (!open) return null;

  const select = (selected: File[]) => {
    previewGeneration.current += 1;
    previewAbort.current?.abort();
    confirmedImport.current = null;
    dismissError();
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
      if (mounted.current && !controller.signal.aborted && previewGeneration.current === generation) {
        setPreview(result);
        dismissError();
      }
    } catch (caught) {
      if (mounted.current && !controller.signal.aborted && previewGeneration.current === generation) {
        const message = errorMessage(caught, '无法预览导入内容，请重试。');
        setError(message);
        errorNotification.current = notify({
          topic: 'workspace-import',
          tone: 'error',
          message,
          retryLabel: '重试预览',
          onRetry: () => resumePreview.current(),
        });
      }
    } finally {
      if (previewAbort.current === controller) previewAbort.current = null;
      busyRef.current = null;
      if (mounted.current) setBusy(null);
    }
  };

  const commit = async () => {
    if (busyRef.current !== null || (preview === null && confirmedImport.current === null)) return;
    busyRef.current = 'import';
    dialog.current?.focus({ preventScroll: true });
    setBusy('import');
    setError(null);
    const invalidateWorkspace = () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: documentTreeQueryKey }, { throwOnError: true }),
        queryClient.invalidateQueries({ queryKey: queryKeys.search.root }, { throwOnError: true }),
        queryClient.invalidateQueries({ queryKey: queryKeys.workspaceTags.root }, { throwOnError: true }),
        queryClient.invalidateQueries({ queryKey: queryKeys.documents.tagsRoot }, { throwOnError: true }),
        queryClient.invalidateQueries({ queryKey: queryKeys.documents.backlinksRoot }, { throwOnError: true }),
      ]);
    try {
      const result = confirmedImport.current ?? (await importApi.importWorkspace(files));
      // A confirmed server receipt is the only authority for success. Retrying
      // local refresh/callback failures must never create the same pages again.
      confirmedImport.current = result;
      if (!mounted.current) return;
      await invalidateWorkspace();
      if (!mounted.current) return;
      onImported?.(result.documents);
      notify({ topic: 'workspace-import', tone: 'success', message: `已导入 ${result.documents.length} 个页面。` });
      onCloseRef.current();
    } catch (caught) {
      if (!mounted.current) return;
      if (caught instanceof ImportOutcomeUnknownError) {
        setPreview(null);
        setPending(Boolean(importApi.pendingOperation?.()));
        await invalidateWorkspace().catch(() => undefined);
      }
      if (!mounted.current) return;
      const message =
        confirmedImport.current !== null
          ? `已导入 ${confirmedImport.current.documents.length} 个页面，界面更新未完成。重试只会刷新结果，不会重复导入。`
          : errorMessage(caught, '导入失败，请检查文件后重试。');
      setError(message);
      errorNotification.current = notify({
        topic: 'workspace-import',
        tone: 'error',
        message,
        ...(caught instanceof ImportOutcomeUnknownError
          ? {}
          : { retryLabel: confirmedImport.current ? '重试刷新' : '重试导入', onRetry: () => resumeCommit.current() }),
      });
      /* Existing unknown-outcome policy keeps the input and requires inspection. */
    } finally {
      busyRef.current = null;
      if (mounted.current) setBusy(null);
    }
  };

  resumePreview.current = requestPreview;
  resumeCommit.current = commit;

  const recoverImport = async () => {
    if (busyRef.current !== null || !importApi.recover) return;
    busyRef.current = 'import';
    setBusy('import');
    setError(null);
    try {
      const result = await importApi.recover();
      setPending(false);
      if (result) {
        confirmedImport.current = result;
        busyRef.current = null;
        await commit();
      }
    } catch (caught) {
      setError(errorMessage(caught, '无法核对导入状态，请重试。'));
      setPending(Boolean(importApi.pendingOperation?.()));
      setPreview(null);
    } finally {
      busyRef.current = null;
      if (mounted.current) setBusy(null);
    }
  };

  const cancel = () => {
    if (busyRef.current === 'import') return;
    dismissError();
    previewGeneration.current += 1;
    previewAbort.current?.abort();
    onCloseRef.current();
  };

  return (
    <Dialog
      modal={false}
      open={open}
      onOpenChange={next => {
        if (!next) cancel();
      }}
    >
      <div
        aria-hidden="true"
        className="kb-modal-scrim fixed inset-0 z-50 bg-(--kb-scrim) backdrop-blur-(--kb-blur-scrim)"
      />
      <DialogContent
        aria-modal="true"
        ref={dialog}
        size="md"
        className="import-dialog block [&>[data-slot=dialog-close]]:hidden"
        onKeyDown={event => {
          if (event.key !== 'Tab' || event.nativeEvent.isComposing) return;
          // The footer owns cancellation; exclude kit's hidden convenience close button.
          const controls = Array.from(
            event.currentTarget.querySelectorAll<HTMLElement>(
              'button:not(:disabled):not([data-slot="dialog-close"]), input:not(:disabled):not([hidden]), [href]',
            ),
          );
          const first = controls[0],
            last = controls.at(-1);
          if (busyRef.current === 'import' || !first || !last) {
            event.preventDefault();
            event.currentTarget.focus({ preventScroll: true });
          } else if (
            event.shiftKey &&
            (document.activeElement === first || document.activeElement === event.currentTarget)
          ) {
            event.preventDefault();
            last.focus({ preventScroll: true });
          } else if (
            !event.shiftKey &&
            (document.activeElement === last || document.activeElement === event.currentTarget)
          ) {
            event.preventDefault();
            first.focus({ preventScroll: true });
          }
        }}
        onCloseAutoFocus={event => {
          event.preventDefault();
          if (previousFocus.current instanceof HTMLElement && previousFocus.current.isConnected)
            previousFocus.current.focus({ preventScroll: true });
        }}
        onEscapeKeyDown={event => {
          if (isImeComposing(event) || busyRef.current === 'import') event.preventDefault();
        }}
        onInteractOutside={event => event.preventDefault()}
        onOpenAutoFocus={event => {
          event.preventDefault();
          chooseButton.current?.focus({ preventScroll: true });
        }}
      >
        <div className="mb-2 text-xs font-medium text-kb-fg-muted">Markdown 交换格式</div>
        <DialogTitle>导入 Markdown 与 HTML</DialogTitle>
        <DialogDescription className="mt-3 leading-7">
          选择多份 .md / .html 文件，或一份包含原生正文与附件的 ZIP。预览不会写入工作区，确认导入后只会新建页面。
        </DialogDescription>
        {pending && (
          <div
            role="status"
            className="my-4 rounded-kb-card border border-kb-warning/30 bg-kb-warning-tint p-4 text-[13px] text-kb-fg"
          >
            <p className="mt-0 mb-2">上次导入结果尚未确认。先核对服务器状态，再开始新的导入。</p>
            <Button disabled={busy !== null} onClick={() => void recoverImport()}>
              核对导入结果
            </Button>
          </div>
        )}
        <div className="import-file-field my-6 grid gap-3 rounded-kb-surface border border-dashed border-kb-control bg-kb-panel p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="m-0 text-sm font-medium">选择导入文件</p>
              <p id="import-file-help" className="mt-1 mb-0 text-xs leading-6 text-kb-fg-muted">
                多份 .md / .html 或一份 ZIP，总计不超过 6 MiB
              </p>
            </div>
            <Button
              ref={chooseButton}
              type="button"
              disabled={busy !== null || pending}
              aria-describedby="import-file-help"
              onClick={() => input.current?.click()}
            >
              {files.length === 0 ? '选择文件' : '重新选择'}
            </Button>
          </div>
          <input
            ref={input}
            hidden
            type="file"
            accept=".md,.html,.htm,.zip,text/markdown,text/html,application/zip"
            multiple
            disabled={busy !== null || pending}
            aria-label="选择 Markdown 或 ZIP 文件"
            onChange={event => {
              const selected = Array.from(event.currentTarget.files ?? []);
              event.currentTarget.value = '';
              if (selected.length > 0) select(selected);
            }}
          />
          {files.length > 0 && (
            <ul
              aria-label="已选择的导入文件"
              className="m-0 grid max-h-32 list-none gap-1 overflow-y-auto p-0 font-kb-mono text-xs leading-6 text-kb-fg-muted"
            >
              {files.map((file, index) => (
                <li key={`${file.name}:${index}`} className="truncate" title={file.name}>
                  {file.name}
                </li>
              ))}
            </ul>
          )}
        </div>
        {files.length === 0 ? null : (
          <p className="import-selection my-3 text-xs text-kb-fg-muted" role="status">
            已选择 {files.length} 个文件
          </p>
        )}
        {error === null ? null : (
          <p
            className="dialog-error my-3 rounded-kb-card border border-kb-danger/25 bg-kb-danger-tint px-3.5 py-2.5 text-sm leading-6 !text-kb-danger"
            role="alert"
          >
            {error}
          </p>
        )}
        {preview === null ? null : (
          <div className="import-preview mt-5 min-w-0">
            <div className="import-preview-summary mb-3 flex flex-wrap items-center gap-3 text-sm [&>span]:text-kb-fg-muted">
              <strong>{preview.documents.length} 个页面</strong>
              <span>{preview.assetCount} 个附件</span>
            </div>
            <ul
              className="import-document-list m-0 grid max-h-64 list-none gap-0 overflow-y-auto rounded-kb-card border border-kb-line bg-kb-paper px-4 py-1 [&>li]:grid [&>li]:min-w-0 [&>li]:gap-1 [&>li]:border-b [&>li]:border-kb-line [&>li]:py-3 [&>li:last-child]:border-b-0 [&_strong]:break-words [&_strong]:text-sm [&_span]:break-all [&_span]:text-xs [&_span]:text-kb-fg-muted"
              role="tree"
              aria-label="导入页面预览"
            >
              {preview.documents.map(document => (
                <li key={document.path} role="treeitem">
                  <span className="import-document-path font-kb-mono text-xs text-kb-fg-faint">{document.path}</span>
                  <strong>{document.title}</strong>
                  {document.parentPath === null ? null : <span>上级：{document.parentPath}</span>}
                  {document.tags.length === 0 ? null : (
                    <span className="import-tags flex flex-wrap gap-1 [&>span]:rounded-kb-menu-item [&>span]:border [&>span]:border-kb-primary/20 [&>span]:bg-kb-tint [&>span]:px-2 [&>span]:py-0.5 [&>span]:text-kb-tint-fg">
                      {document.tags.map(tag => (
                        <span key={tag}>{tag}</span>
                      ))}
                    </span>
                  )}
                </li>
              ))}
            </ul>
            {preview.warnings.length === 0 ? null : (
              <section
                className="import-warnings mt-4 rounded-kb-card border border-kb-warning/30 bg-kb-warning-tint/60 p-4 text-xs leading-6 text-kb-fg-muted [&_h3]:m-0 [&_h3]:mb-2 [&_h3]:text-sm [&_h3]:text-kb-fg [&_ul]:m-0 [&_ul]:pl-5 [&_li]:break-all"
                aria-labelledby="import-warning-title"
              >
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
        <div className="document-dialog-actions sticky -bottom-6 -mx-6 -mb-6 mt-6 flex flex-wrap justify-end gap-2 border-t border-kb-line bg-kb-surface px-6 py-4 max-sm:-bottom-5 max-sm:-mx-5 max-sm:-mb-5 max-sm:px-5">
          <Button type="button" variant="ghost" disabled={busy === 'import'} onClick={cancel}>
            取消
          </Button>
          <Button
            type="button"
            variant={preview === null ? 'primary' : 'secondary'}
            disabled={busy !== null || pending || files.length === 0}
            onClick={() => void requestPreview()}
          >
            {busy === 'preview' ? '正在预览…' : '预览导入'}
          </Button>
          {preview === null ? null : (
            <Button
              variant="primary"
              className="primary-button"
              type="button"
              disabled={busy !== null || pending}
              onClick={() => void commit()}
            >
              {busy === 'import' ? '正在导入…' : confirmedImport.current ? '完成导入' : '确认导入'}
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
