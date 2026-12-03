import { Spinner } from '@dontskb/ui/kit/spinner';
import { Button } from '@dontskb/ui/kit/button';
import { Kbd } from '@dontskb/ui/kit/kbd';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  ChevronRight,
  Download,
  FolderInput,
  History,
  Keyboard,
  Link,
  Redo2,
  Search,
  Undo2,
} from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import { notify } from '../../ui/notifications';
import type { DocumentApi } from '../documents/use-document';
import type { ToolbarBinding } from '../editor/toolbars/format-toolbar';
import { documentPageMenuItemClass } from '../shell/page-action-slot';
import { copyDocumentPageLink, documentMoveTargets } from './tree/document-tree';
import { documentTreeQueryKey } from './tree/use-document-tree';

export function DocumentPageMoreMenu({
  documentId,
  api,
  workspaceId,
  onMoveDocument,
  binding,
  onHistory,
  onExport,
  onShortcuts,
  close,
  publishContainer,
  trashContainer,
  mobileActions,
}: {
  documentId?: string | undefined;
  api: DocumentApi;
  workspaceId?: string | undefined;
  onMoveDocument?: DocumentApi['moveDocument'] | undefined;
  binding: ToolbarBinding | null;
  onHistory: () => void;
  onExport: () => void;
  onShortcuts: () => void;
  close: (transferFocus?: boolean) => void;
  publishContainer: (element: HTMLDivElement | null) => void;
  trashContainer: (element: HTMLDivElement | null) => void;
  mobileActions: ReactNode;
}) {
  const client = useQueryClient();
  const [choosingDestination, setChoosingDestination] = useState(false);
  const [moving, setMoving] = useState(false);
  const [desktop, setDesktop] = useState(() => window.matchMedia?.('(min-width: 768px)').matches ?? true);
  const tree = useQuery({ queryKey: documentTreeQueryKey, queryFn: () => api.listDocumentTree(), staleTime: 30_000 });
  const items = (tree.data ?? []).filter(
    item => workspaceId === undefined || item.ownerId === undefined || item.ownerId === workspaceId,
  );
  const current = items.find(item => item.id === documentId);
  useEffect(() => {
    const media = window.matchMedia?.('(min-width: 768px)');
    if (!media) return;
    const update = () => setDesktop(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  const run = (action: () => void, transferFocus = false) => {
    if (binding?.isComposing()) return;
    close(transferFocus);
    action();
  };
  const move = async (targetParentId: string | null) => {
    if (!documentId || !current || moving || binding?.isComposing()) return;
    setMoving(true);
    try {
      const result = await (onMoveDocument ?? api.moveDocument)({
        documentId,
        targetParentId,
        beforeDocumentId: null,
      });
      client.setQueryData(documentTreeQueryKey, result);
      void client.invalidateQueries({ queryKey: documentTreeQueryKey });
      close();
    } catch {
      notify({ topic: 'page-move', tone: 'error', message: '无法移动页面，请重试' });
    } finally {
      setMoving(false);
    }
  };
  if (choosingDestination)
    return (
      <div className="grid max-h-[60dvh] gap-0.5 overflow-y-auto">
        <Button variant="ghost" className={documentPageMenuItemClass} onClick={() => setChoosingDestination(false)}>
          <ArrowLeft aria-hidden="true" />
          返回页面操作
        </Button>
        {tree.isPending ? (
          <p className="px-2 text-xs text-kb-fg-muted" role="status">
            <Spinner className="me-1.5 align-middle" />
            正在加载页面…
          </p>
        ) : tree.error ? (
          <Button variant="ghost" className={documentPageMenuItemClass} onClick={() => void tree.refetch()}>
            重试加载页面
          </Button>
        ) : (
          <>
            <Button
              variant="ghost"
              className={documentPageMenuItemClass}
              disabled={!current || current.parentId === null || moving}
              onClick={() => void move(null)}
            >
              工作区顶层
            </Button>
            {documentId &&
              documentMoveTargets(items, documentId).map(target => (
                <Button
                  key={target.id}
                  variant="ghost"
                  className={documentPageMenuItemClass}
                  aria-label={`移动到：${target.displayTitle ?? (target.title || '未命名页面')}`}
                  disabled={target.id === current?.parentId || moving}
                  style={{ paddingInlineStart: 8 + Math.min(target.depth, 6) * 12 }}
                  onClick={() => void move(target.id)}
                >
                  <span className="truncate">{target.displayTitle ?? (target.title || '未命名页面')}</span>
                </Button>
              ))}
          </>
        )}
      </div>
    );
  return (
    <div className="grid gap-0.5">
      {mobileActions}
      <div ref={publishContainer} className="grid gap-0.5" />
      <Button
        variant="ghost"
        className={documentPageMenuItemClass}
        disabled={!documentId}
        onClick={() => run(onHistory, true)}
      >
        <History aria-hidden="true" />
        历史版本
      </Button>
      <Button
        variant="ghost"
        className={documentPageMenuItemClass}
        disabled={!documentId}
        onClick={() => run(onExport, true)}
      >
        <Download aria-hidden="true" />
        导出此页
      </Button>
      <Button
        variant="ghost"
        className={documentPageMenuItemClass}
        disabled={!documentId}
        onClick={() => {
          if (!binding?.isComposing()) setChoosingDestination(true);
        }}
      >
        <FolderInput aria-hidden="true" />
        移动到…
        <ChevronRight aria-hidden="true" className="ml-auto" />
      </Button>
      <Button
        variant="ghost"
        className={documentPageMenuItemClass}
        disabled={!documentId}
        onClick={() =>
          run(() => {
            void copyDocumentPageLink(documentId!)
              .then(() => notify({ topic: 'page-link', tone: 'success', message: '页面链接已复制' }))
              .catch(() =>
                notify({ topic: 'page-link', tone: 'error', message: '无法复制链接，请检查浏览器剪贴板权限' }),
              );
          })
        }
      >
        <Link aria-hidden="true" />
        复制页面链接
      </Button>
      <div role="separator" className="my-1 h-px bg-kb-line" />
      <Button
        variant="ghost"
        className={documentPageMenuItemClass}
        disabled={!binding}
        onClick={() => run(() => binding?.openFind(), true)}
      >
        <Search aria-hidden="true" />
        查找与替换<Kbd className="ml-auto">⌘F</Kbd>
      </Button>
      {!desktop && (
        <>
          <Button
            variant="ghost"
            className={documentPageMenuItemClass}
            disabled={!binding?.editor.can().undo()}
            onClick={() =>
              run(() => {
                binding?.editor.chain().focus().undo().run();
              }, true)
            }
          >
            <Undo2 aria-hidden="true" />
            撤销
          </Button>
          <Button
            variant="ghost"
            className={documentPageMenuItemClass}
            disabled={!binding?.editor.can().redo()}
            onClick={() =>
              run(() => {
                binding?.editor.chain().focus().redo().run();
              }, true)
            }
          >
            <Redo2 aria-hidden="true" />
            重做
          </Button>
        </>
      )}
      <div role="separator" className="my-1 h-px bg-kb-line" />
      <Button variant="ghost" className={documentPageMenuItemClass} onClick={() => run(onShortcuts, true)}>
        <Keyboard aria-hidden="true" />
        键盘快捷键
      </Button>
      <div role="separator" className="my-1 h-px bg-kb-line" />
      <div ref={trashContainer} className="grid gap-0.5" />
    </div>
  );
}
