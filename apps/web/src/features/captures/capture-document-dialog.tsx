import type { EditorBlock } from '@dontskb/editor';
import { fromMarkdown } from '@dontskb/editor/markdown';
import { useRouter } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useApiClient } from '../../app/providers';
import { confirmAction } from '../../ui/confirm-action';
import { useLogoutDeparture } from '../auth/logout-button';
import type { Capture } from './capture-api';
import {
  type CaptureDocumentApi,
  createCaptureDocumentApi,
  DocumentCreateUnknown,
  type DocumentLink,
  type DocumentPreview,
  DocumentPreviewConflict,
  type DocumentReceipt,
} from './capture-document-api';
import './capture-document-dialog.css';
export function CaptureDocumentDialog({
  capture,
  mode,
  onClose,
  onCreated,
  onLinked,
  onRefresh,
  api: override,
}: {
  capture: Capture;
  mode: 'link' | 'create';
  onClose(): void;
  onCreated(receipt: DocumentReceipt, title: string): void;
  onLinked(links: DocumentLink[]): void;
  onRefresh?(): Promise<void>;
  api?: CaptureDocumentApi;
}) {
  const client = useApiClient();
  const api = useMemo(() => override ?? createCaptureDocumentApi(client), [override, client]);
  const dialog = useRef<HTMLDialogElement>(null);
  const router = useRouter({ warn: false });
  const registerLogoutDeparture = useLogoutDeparture();
  const [pages, setPages] = useState<{ id: string; title: string }[]>([]);
  const [title, setTitle] = useState(
    capture.displayTitle
      .trim()
      .slice(0, 500)
      .replace(/[\uD800-\uDBFF]$/, ''),
  );
  const [parentId, setParentId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [preview, setPreview] = useState<DocumentPreview | null>(null);
  const [receipt, setReceipt] = useState<DocumentReceipt | null>(null);
  const [busy, setBusy] = useState(false);
  const [unknown, setUnknown] = useState(false);
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState(false);
  const alive = useRef(true);
  const valid =
    preview &&
    preview.captureRevision === capture.revision &&
    preview.title === title.trim() &&
    preview.parentId === parentId;
  const closeGuard = useRef(async () => true);
  const blocked = useRef(false);
  blocked.current = busy || unknown;
  closeGuard.current = async () => {
    if (busy || unknown) {
      setError(unknown ? '请先用原预览确认创建结果，再离开。' : '正在处理，请稍后再离开。');
      return false;
    }
    const accepted =
      !!receipt ||
      !(
        preview ||
        selected.length ||
        title !==
          capture.displayTitle
            .trim()
            .slice(0, 500)
            .replace(/[\uD800-\uDBFF]$/, '') ||
        parentId
      ) ||
      (await confirmAction('离开将放弃本次整理设置，原卡片仍会保留。', {
        confirmLabel: '放弃并离开',
        cancelLabel: '继续整理',
      }));
    if (!accepted)
      requestAnimationFrame(() => {
        if (!dialog.current?.contains(document.activeElement))
          dialog.current?.querySelector<HTMLInputElement>('input')?.focus();
      });
    return accepted;
  };
  useEffect(
    () => registerLogoutDeparture(() => closeGuard.current(), { isBusy: () => blocked.current }),
    [registerLogoutDeparture],
  );
  useEffect(
    () => router?.history.block({ enableBeforeUnload: false, blockerFn: async () => !(await closeGuard.current()) }),
    [router],
  );
  useEffect(() => {
    alive.current = true;
    const previous = document.activeElement;
    dialog.current?.showModal?.();
    const before = (event: BeforeUnloadEvent) => {
      if (!receipt) {
        event.preventDefault();
      }
    };
    window.addEventListener('beforeunload', before);
    return () => {
      alive.current = false;
      window.removeEventListener('beforeunload', before);
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, [receipt]);
  async function loadPages() {
    setError('');
    try {
      const items = await api.pages();
      if (alive.current) {
        setPages(items);
        setLoaded(true);
      }
    } catch {
      if (alive.current) setError('无法加载页面，请重试。');
    }
  }
  useEffect(() => {
    void loadPages();
  }, [api]);
  async function refresh() {
    setBusy(true);
    setError('');
    try {
      const next = await api.preview(capture.id, { baseRevision: capture.revision, title, parentId });
      if (alive.current) setPreview(next);
    } catch (error) {
      if (alive.current) {
        setError(error instanceof Error ? error.message : '无法生成预览。');
        if (error instanceof DocumentPreviewConflict) {
          setPreview(null);
          await onRefresh?.();
        }
      }
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  async function submit() {
    if (busy || (!valid && !unknown)) return;
    setBusy(true);
    setError('');
    try {
      const result = await api.create(capture.id, preview!);
      if (alive.current) {
        setUnknown(false);
        setReceipt(result);
        onCreated(result, preview!.title);
      }
    } catch (error) {
      if (alive.current) {
        setUnknown(error instanceof DocumentCreateUnknown);
        setError(error instanceof Error ? error.message : '创建失败。');
        if (error instanceof DocumentPreviewConflict) {
          setPreview(null);
          await onRefresh?.();
        }
      }
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  async function link() {
    setBusy(true);
    setError('');
    try {
      const links = await api.link(capture.id, selected);
      if (alive.current) {
        onLinked(links);
        onClose();
      }
    } catch (error) {
      if (alive.current) setError(error instanceof Error ? error.message : '关联失败。');
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  async function close() {
    if (await closeGuard.current()) onClose();
  }
  return (
    <dialog
      ref={dialog}
      className="capture-document-dialog"
      aria-labelledby="capture-document-heading"
      onCancel={event => {
        event.preventDefault();
        void close();
      }}
    >
      <header>
        <h2 id="capture-document-heading">{mode === 'link' ? '关联页面' : '整理成页面'}</h2>
        <button type="button" onClick={() => void close()} disabled={busy || unknown} aria-label="关闭整理窗口">
          关闭
        </button>
      </header>
      <p>保留原卡片，让收集的内容与知识库连接。</p>
      {receipt ? (
        <div role="status">
          <p>页面已创建，卡片已保留。</p>
          <a href={receipt.webPath}>打开新页面</a>
        </div>
      ) : mode === 'create' ? (
        <>
          <label>
            页面标题
            <input
              value={title}
              maxLength={500}
              disabled={busy || unknown}
              onChange={event => setTitle(event.target.value)}
            />
          </label>
          <label>
            目标父页面
            <select
              value={parentId ?? ''}
              disabled={busy || unknown || !loaded}
              onChange={event => setParentId(event.target.value || null)}
            >
              <option value="">工作区根目录</option>
              {pages.map(page => (
                <option key={page.id} value={page.id}>
                  {page.title}
                </option>
              ))}
            </select>
          </label>
          <section aria-label="生成内容预览">
            <h3>内容预览</h3>
            {preview ? (
              <CaptureDocumentContent markdown={preview.markdown} />
            ) : (
              <p>生成预览后，审阅原始输入、备注、附件和来源。</p>
            )}
          </section>
          {preview && !valid && !unknown ? <p role="status">卡片或整理设置已变化，请重新生成预览。</p> : null}
          <footer>
            {!valid && !unknown ? (
              <button
                className="capture-primary"
                type="button"
                disabled={busy || !loaded || !title.trim()}
                onClick={() => void refresh()}
              >
                {busy ? '正在生成…' : preview ? '刷新预览' : '生成预览'}
              </button>
            ) : (
              <button className="capture-primary" type="button" disabled={busy} onClick={() => void submit()}>
                {busy ? '正在创建…' : unknown ? '重试确认创建结果' : '创建页面'}
              </button>
            )}
          </footer>
        </>
      ) : (
        <>
          <label>
            搜索页面
            <input value={query} onChange={event => setQuery(event.target.value)} disabled={busy} />
          </label>
          <div className="capture-document-options" aria-label="可关联页面">
            {pages
              .filter(page => page.title.toLocaleLowerCase().includes(query.toLocaleLowerCase()))
              .map(page => (
                <label key={page.id}>
                  <input
                    type="checkbox"
                    checked={selected.includes(page.id)}
                    disabled={busy}
                    onChange={event =>
                      setSelected(current =>
                        event.target.checked ? [...current, page.id] : current.filter(id => id !== page.id),
                      )
                    }
                  />
                  {page.title}
                </label>
              ))}
          </div>
          {loaded && !pages.length ? <p>暂时没有可关联的页面。</p> : null}
          <footer>
            <button
              className="capture-primary"
              type="button"
              disabled={busy || !selected.length || selected.length > 50}
              onClick={() => void link()}
            >
              {busy ? '正在关联…' : `关联 ${selected.length || ''} 个页面`}
            </button>
          </footer>
        </>
      )}
      {!loaded ? (
        <button type="button" onClick={() => void loadPages()}>
          重新加载页面
        </button>
      ) : null}
      {error ? <p role="alert">{error}</p> : null}
    </dialog>
  );
}

// The server emits only literal paragraphs, section headings, attachment labels and a source link.
// Parse through the same Markdown codec; never inject source HTML or load remote media in this review.
function CaptureDocumentContent({ markdown }: { markdown: string }) {
  const content = useMemo(() => fromMarkdown(markdown).content, [markdown]);
  function inline(node: EditorBlock, key: number): ReactNode {
    if (node.type === 'hardBreak') return <br key={key} />;
    if (node.type !== 'text') return node.content?.map(inline) ?? null;
    const href = node.marks?.find(mark => mark.type === 'link')?.attrs?.href;
    return typeof href === 'string' && /^https?:/.test(href) && !href.startsWith('https://capture-assets.invalid/') ? (
      <a key={key} href={href} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">
        {node.text}
      </a>
    ) : (
      node.text
    );
  }
  return (
    <div className="capture-document-content">
      {content.content?.map((block, index) =>
        block.type === 'heading' ? (
          <h4 key={index}>{block.content?.map(inline)}</h4>
        ) : (
          <p key={index}>{block.content?.map(inline)}</p>
        ),
      )}
    </div>
  );
}
