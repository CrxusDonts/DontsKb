import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '../../ui/button';
import { Input } from '../../ui/input';
import { LogoutButton, useLogoutDeparture } from '../auth/logout-button';
import { LoginPage } from '../auth/login-page';
import { CaptureComposer } from '../captures/capture-composer';
import { CaptureWorkbench } from '../captures/capture-workbench';
import type { CaptureApi, CaptureFilters } from '../captures/capture-api';
import { DocumentPage } from '../documents/document-page';
import { documentLinkTarget } from '../documents/document-link-target';
import type { DocumentDepartureGuard } from '../documents/document-departure';
import { PageCreation } from '../documents/page-creation';
import { createPage } from '../documents/use-create-page';
import { useDocumentApi, type DocumentApi } from '../documents/use-document';
import type { AssetApi } from '../assets/asset-api';
import type { DocumentVersionApi } from '../documents/use-document-versions';
import { useDocumentSearch } from '../search/use-document-search';
import { useDocumentTree } from '../workspace/use-document-tree';
import { DocumentChromeRenderer } from '../workspace/workspace-content';
import { useWorkspaceLiveContent } from '../workspace/workspace-live-content';
import type { WorkspaceShellProps } from '../workspace/workspace-shell';
import { DocumentTitleInput } from '../workspace/document-title-input';
import { postToolMessage, type ToolSearch } from './protocol';
import {
  clearCaptureText,
  confirmCaptureQueueDeparture,
  pendingCaptureEvent,
  takeCaptureText,
  type ToolSession,
} from './tool-bridge';
import './tool-plugin.css';

function CompactDocumentChrome(props: WorkspaceShellProps) {
  useEffect(() => {
    postToolMessage({ type: 'title', title: props.documentTitle ?? 'DontsKb' });
  }, [props.documentTitle]);
  const live = useWorkspaceLiveContent(props.currentDocumentId);
  const history = live?.history ?? props.history;
  const editor = useRef<HTMLDivElement>(null);
  const header = useRef<HTMLElement>(null);
  useEffect(() => {
    if (props.documentTitle === '未命名页面' && !props.documentEditingDisabled && !props.documentLoading)
      header.current?.querySelector<HTMLTextAreaElement>('textarea')?.focus();
  }, [props.currentDocumentId, props.documentEditingDisabled, props.documentLoading]);
  const [composing, setComposing] = useState(false);
  return (
    <section className="tool-document">
      <header ref={header} className="tool-document-header">
        <DocumentTitleInput
          title={props.documentTitle ?? ''}
          documentId={props.currentDocumentId}
          disabled={props.documentEditingDisabled || props.documentLoading}
          onChange={props.onDocumentTitleChange}
          onCompositionChange={value => {
            setComposing(value);
            props.onDocumentTitleCompositionChange?.(value);
          }}
          onEnter={() => editor.current?.querySelector<HTMLElement>('[contenteditable=true]')?.focus()}
        />
        <Button type="button" variant="ghost" title={props.saveStatusDescription} onClick={props.onSaveStatusClick}>
          {props.saveStatus === 'saved'
            ? '已保存'
            : props.saveStatus === 'conflict'
              ? '处理冲突'
              : props.saveStatus === 'offline'
                ? '重试同步'
                : props.saveStatus === 'storage-error'
                  ? '重试本地保存'
                  : '保存中…'}
        </Button>
        {props.onViewModeChange ? (
          <Button
            type="button"
            variant="ghost"
            disabled={composing || !!props.viewModeChangeDisabledReason}
            onClick={() => props.onViewModeChange?.(props.viewMode === 'edit' ? 'browse' : 'edit')}
          >
            {props.viewMode === 'edit' ? '预览' : '编辑'}
          </Button>
        ) : null}
      </header>
      {['offline', 'conflict', 'storage-error'].includes(props.saveStatus ?? '') && props.saveStatusDescription ? (
        <p role="status" className="my-3 text-sm leading-6 text-danger">
          {props.saveStatusDescription}
        </p>
      ) : null}
      <div ref={editor} className="tool-editor">
        {props.editor}
      </div>
      {history ? (
        <details className="mt-8 border-t border-subtle pt-4">
          <summary>版本历史</summary>
          {history}
        </details>
      ) : null}
    </section>
  );
}

export function ToolPage({
  search,
  onNavigate,
  session,
  documentApi,
  captureApi,
  assetApi,
  versionApi,
}: {
  search: ToolSearch;
  onNavigate: (search: ToolSearch) => Promise<void>;
  session: ToolSession;
  documentApi?: DocumentApi | undefined;
  captureApi?: CaptureApi | undefined;
  assetApi?: AssetApi | undefined;
  versionApi?: DocumentVersionApi | undefined;
}) {
  const [authenticated, setAuthenticated] = useState<boolean | null>(null);
  const [connectionError, setConnectionError] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let alive = true;
    setConnectionError(false);
    void session
      .hasSession()
      .then(value => {
        if (alive) setAuthenticated(value);
      })
      .catch(() => {
        if (alive) setConnectionError(true);
      });
    const unsubscribe = session.subscribe?.(event => {
      if (event === 'signed-out') setAuthenticated(false);
    });
    return () => {
      alive = false;
      unsubscribe?.();
    };
  }, [session, retry]);
  if (connectionError)
    return (
      <div className="tool-search">
        <p role="alert">无法连接知识库，请检查网络后重试。</p>
        <Button type="button" onClick={() => setRetry(value => value + 1)}>
          重试连接
        </Button>
      </div>
    );
  if (authenticated === null) return <p role="status">正在连接知识库…</p>;
  if (!authenticated) return <LoginPage redirectTo={window.location.pathname + window.location.search} />;
  return (
    <AuthenticatedToolPage
      search={search}
      onNavigate={onNavigate}
      documentApi={documentApi}
      captureApi={captureApi}
      assetApi={assetApi}
      versionApi={versionApi}
    />
  );
}
function AuthenticatedToolPage({
  search,
  onNavigate,
  documentApi,
  captureApi,
  assetApi,
  versionApi,
}: Omit<Parameters<typeof ToolPage>[0], 'session'>) {
  const api = useDocumentApi(documentApi);
  const tree = useDocumentTree(api);
  const results = useDocumentSearch(search.q ?? '', undefined, { scope: 'documents' });
  const cache = useQueryClient();
  const router = useRouter();
  const guard = useRef<DocumentDepartureGuard | undefined>(undefined);
  const documentDepartureAccepted = useRef(false);
  const setGuard = useCallback((value: DocumentDepartureGuard | undefined) => {
    guard.current = value;
  }, []);
  const registerLogout = useLogoutDeparture();
  useEffect(() => registerLogout(confirmCaptureQueueDeparture), [registerLogout]);
  useEffect(
    () => registerLogout(() => guard.current?.({ waitForCheckpoint: true }) ?? Promise.resolve(true)),
    [registerLogout],
  );
  useEffect(
    () =>
      router.history.block({
        enableBeforeUnload: false,
        blockerFn: async ({ currentLocation, nextLocation }) => {
          if (
            !documentDepartureAccepted.current &&
            !(await (guard.current?.({ waitForCheckpoint: true }) ?? Promise.resolve(true)))
          )
            return true;
          const current = new URLSearchParams(currentLocation.search);
          const next = new URLSearchParams(nextLocation.search);
          const leavesSurface =
            currentLocation.pathname !== nextLocation.pathname ||
            (current.get('mode') ?? 'search') !== (next.get('mode') ?? 'search') ||
            current.get('documentId') !== next.get('documentId');
          return leavesSurface && !(await confirmCaptureQueueDeparture());
        },
      }),
    [router],
  );
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const intent = useRef(new PageCreation('tool:new:root'));
  const [filters, setFilters] = useState<CaptureFilters>({});
  const [composer, setComposer] = useState(search.mode === 'capture');
  const [pendingText, setPendingText] = useState(takeCaptureText);
  useEffect(() => {
    if (search.mode === 'capture') setComposer(true);
  }, [search.mode]);
  useEffect(() => {
    const update = () => {
      const text = takeCaptureText();
      setPendingText(text);
      if (text) setComposer(true);
    };
    window.addEventListener(pendingCaptureEvent, update);
    return () => window.removeEventListener(pendingCaptureEvent, update);
  }, []);
  useEffect(() => {
    if (search.mode !== 'editor')
      postToolMessage({
        type: 'title',
        title: search.mode === 'inbox' ? '收集箱' : search.mode === 'capture' ? '快速收集' : '搜索知识库',
      });
  }, [search.mode]);
  const openDocument = (documentId: string, blockId?: string) =>
    onNavigate({ mode: 'editor', documentId, ...(search.q ? { q: search.q } : {}), ...(blockId ? { blockId } : {}) });
  // DocumentPage already obtained permission for its links (including explicit
  // discard). Do not ask for the same unprotected draft a second time in history.
  const openAcceptedDocument = async (documentId: string, blockId?: string) => {
    documentDepartureAccepted.current = true;
    try {
      await openDocument(documentId, blockId);
    } finally {
      documentDepartureAccepted.current = false;
    }
  };
  const openDocumentWindow = (documentId: string, title?: string, blockId?: string) => {
    if (
      postToolMessage({
        type: 'openDocument',
        documentId,
        ...(title ? { title } : {}),
        ...(blockId ? { blockId } : {}),
      })
    )
      return;
    const target = new URL('/tool', window.location.origin);
    target.searchParams.set('mode', 'editor');
    target.searchParams.set('documentId', documentId);
    if (blockId) target.searchParams.set('blockId', blockId);
    window.open(target.href, '_blank', 'noopener,noreferrer');
  };
  const returnToSearch = () => onNavigate({ mode: 'search', ...(search.q ? { q: search.q } : {}) });
  const create = async () => {
    if (creating) return;
    setCreating(true);
    setError('');
    try {
      if (!(await (guard.current?.() ?? Promise.resolve(true)))) return;
      await createPage({
        api,
        queryClient: cache,
        parentId: null,
        intent: intent.current,
        navigate: async documentId => {
          await openDocument(documentId);
        },
      });
    } catch {
      setError(intent.current.confirmed ? '页面已创建，请重试打开。' : '创建结果尚未确认，请重试。');
    } finally {
      setCreating(false);
    }
  };
  const items = search.q?.trim()
    ? results.items.flatMap(item =>
        item.type === 'capture' ? [] : [{ id: item.documentId, title: item.title, excerpt: item.snippet }],
      )
    : tree.items.map(item => ({ id: item.id, title: item.title, excerpt: '' }));
  return (
    <main
      className="tool-plugin"
      onClickCapture={event => {
        if (
          search.mode !== 'inbox' ||
          event.button !== 0 ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey
        )
          return;
        const anchor = event.target instanceof Element ? event.target.closest('a[href]') : null;
        if (!(anchor instanceof HTMLAnchorElement)) return;
        const target = documentLinkTarget(anchor.href, window.location.origin);
        if (!target) return;
        event.preventDefault();
        event.stopPropagation();
        void openDocument(target.documentId, target.block);
      }}
    >
      {search.mode === 'editor' ? (
        <div className="tool-document-navigation" aria-label="文章操作">
          <Button variant="ghost" type="button" onClick={() => void returnToSearch()}>
            返回搜索
          </Button>
          <Button
            variant="ghost"
            type="button"
            disabled={!search.documentId}
            onClick={() => {
              if (search.documentId) openDocumentWindow(search.documentId, undefined, search.blockId);
            }}
          >
            新窗口打开
          </Button>
        </div>
      ) : (
        <nav className="tool-navigation" aria-label="知识库工具">
          <Button variant="ghost" type="button" onClick={() => void returnToSearch()}>
            文章
          </Button>
          <Button variant="ghost" type="button" onClick={() => void onNavigate({ mode: 'inbox' })}>
            收集箱
          </Button>
          <Button variant="ghost" type="button" onClick={() => setComposer(true)}>
            快速收集
          </Button>
          <Button type="button" disabled={creating} onClick={() => void create()}>
            {creating ? '正在创建…' : '新建文章'}
          </Button>
          <LogoutButton />
        </nav>
      )}
      {error ? <p role="alert">{error}</p> : null}
      {search.mode === 'editor' && search.documentId ? (
        <DocumentChromeRenderer.Provider value={CompactDocumentChrome}>
          <DocumentPage
            documentId={search.documentId}
            api={api}
            initialViewMode="edit"
            assetApi={assetApi}
            versionApi={versionApi}
            targetBlockId={search.blockId}
            blockNavigationToken={search.blockId}
            onDepartureGuardChange={setGuard}
            onOpenDocument={openAcceptedDocument}
            onCreatePage={() => void create()}
            onTrashed={() => void returnToSearch()}
          />
        </DocumentChromeRenderer.Provider>
      ) : search.mode === 'inbox' ? (
        <CaptureWorkbench inlineNavigation api={captureApi} filters={filters} onFiltersChange={setFilters} />
      ) : (
        <section className="tool-search" aria-label="搜索知识库">
          <Input
            aria-label="搜索文章"
            value={search.q ?? ''}
            placeholder="搜索文章…"
            autoFocus
            onChange={event => void onNavigate({ mode: 'search', q: event.target.value })}
          />
          {(search.q?.trim() ? results.isPending : tree.isPending) ? <p role="status">正在查找文章…</p> : null}
          {(search.q?.trim() ? results.error : tree.error) ? (
            <p role="alert">
              暂时无法读取文章。
              <Button type="button" onClick={() => (search.q?.trim() ? results.retry() : tree.retry())}>
                重试
              </Button>
            </p>
          ) : null}
          <ul>
            {items.map(item => (
              <li key={item.id}>
                <button
                  className="tool-result-open"
                  type="button"
                  onClick={event => {
                    if (event.metaKey || event.ctrlKey) openDocumentWindow(item.id, item.title);
                    else void openDocument(item.id);
                  }}
                >
                  <span>{item.title || '未命名页面'}</span>
                  {item.excerpt ? <small>{item.excerpt}</small> : null}
                </button>
                <Button
                  className="tool-result-window"
                  variant="ghost"
                  type="button"
                  aria-label={`在新窗口打开：${item.title || '未命名页面'}`}
                  onClick={() => openDocumentWindow(item.id, item.title)}
                >
                  新窗口打开
                </Button>
              </li>
            ))}
          </ul>
          {!items.length && !(search.q?.trim() ? results.isPending : tree.isPending) ? (
            <p className="text-muted">{search.q?.trim() ? '未找到匹配文章' : '还没有文章，写下第一个想法。'}</p>
          ) : null}
        </section>
      )}
      <CaptureComposer
        open={composer}
        onClose={() => setComposer(false)}
        pendingText={
          pendingText
            ? {
                text: pendingText,
                onApplied: () => {
                  clearCaptureText();
                  setPendingText('');
                },
              }
            : undefined
        }
      />
    </main>
  );
}
