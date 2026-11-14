import { isImeComposing } from '../../../ui/ime';
import type { EditorBlock, EditorDocument } from '@dontskb/editor';
import { fromMarkdown } from '@dontskb/editor/markdown';
import { Button } from '@dontskb/ui/kit/button';
import { Checkbox } from '@dontskb/ui/kit/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@dontskb/ui/kit/dialog';
import { Input } from '@dontskb/ui/kit/input';
import { useRouter } from '@tanstack/react-router';
import { CheckCircle as CheckCircleIcon, FileText as FileTextIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { useBackendClient } from '../../../app/providers';
import { confirmAction } from '../../../ui/confirm-action';
import { PagePicker } from '../../../ui/page-picker';
import { useLogoutDeparture } from '../../auth/logout-button';
import type { Capture } from '../capture-api';
import {
  type CaptureDocumentApi,
  createCaptureDocumentApi,
  DocumentCreateUnknown,
  type DocumentLink,
  type DocumentPreview,
  DocumentPreviewConflict,
  type DocumentReceipt,
} from './capture-document-api';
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
  const client = useBackendClient();
  const api = useMemo(() => override ?? createCaptureDocumentApi(client), [override, client]);
  const dialog = useRef<HTMLDivElement>(null);
  const router = useRouter({ warn: false });
  const registerLogoutDeparture = useLogoutDeparture();
  const [pages, setPages] = useState<{ id: string; title: string }[]>([]);
  const [title, setTitle] = useState(
    capture.displayTitle
      .trim()
      .slice(0, 200)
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
            .slice(0, 200)
            .replace(/[\uD800-\uDBFF]$/, '') ||
        parentId
      ) ||
      (await confirmAction('离开将放弃本次整理设置，原卡片仍会保留。', {
        title: '整理设置尚未保存',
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
    <Dialog
      open
      onOpenChange={open => {
        if (!open) void close();
      }}
    >
      <DialogContent
        ref={dialog}
        size="lg"
        className="capture-document-dialog max-w-[720px] max-md:h-dvh max-md:max-h-dvh max-md:w-full max-md:rounded-none max-md:content-start"
        onEscapeKeyDown={event => {
          event.preventDefault();
          if (!isImeComposing(event)) void close();
        }}
        onPointerDownOutside={event => {
          event.preventDefault();
          const target = event.detail.originalEvent.target;
          if (
            !(target instanceof Element && target.closest('.brand-confirm')) &&
            !document.querySelector('.brand-confirm[open]')
          )
            void close();
        }}
      >
        <DialogTitle>{mode === 'link' ? '关联页面' : '整理成页面'}</DialogTitle>
        <DialogDescription>保留原卡片，让收集的内容与知识库连接。</DialogDescription>
        {receipt ? (
          <div role="status" className="rounded-xl bg-kb-tint p-5 text-sm text-kb-fg">
            <CheckCircleIcon size={28} className="text-kb-tint-fg" aria-hidden="true" />
            <p>页面已创建，卡片已保留。</p>
            <a className="inline-flex min-h-11 items-center text-kb-tint-fg" href={receipt.webPath}>
              打开新页面
            </a>
          </div>
        ) : mode === 'create' ? (
          <>
            <label className="my-4 grid gap-2 text-sm font-medium">
              页面标题
              <Input
                className="text-base sm:text-sm"
                value={title}
                maxLength={200}
                disabled={busy || unknown}
                onChange={event => setTitle(event.target.value)}
              />
            </label>
            <label className="my-4 grid gap-2 text-sm font-medium">
              目标父页面
              <PagePicker
                aria-label="目标父页面"
                value={parentId ?? ''}
                disabled={busy || unknown || !loaded}
                onValueChange={value => setParentId(value || null)}
              >
                <option value="">工作区根目录</option>
                {pages.map(page => (
                  <option key={page.id} value={page.id}>
                    {page.title}
                  </option>
                ))}
              </PagePicker>
            </label>
            <section className="mt-6" aria-label="生成内容预览">
              <div className="mb-3 flex items-center gap-2 text-kb-fg-muted">
                <FileTextIcon size={18} aria-hidden="true" />
                <h3 className="m-0 text-sm font-medium">内容预览</h3>
              </div>
              {preview ? (
                <CaptureDocumentContent
                  {...(preview.content ? { content: preview.content } : { markdown: preview.markdown ?? '' })}
                />
              ) : (
                <p className="m-0 rounded-xl border border-dashed border-kb-line bg-kb-subtle px-4 py-8 text-center text-sm leading-6 text-kb-fg-muted">
                  生成预览后，审阅原始输入、备注、附件和来源。
                </p>
              )}
            </section>
            {preview && !valid && !unknown ? (
              <p className="text-sm leading-6 text-kb-warning" role="status">
                卡片或整理设置已变化，请重新生成预览。
              </p>
            ) : null}
            <footer className="mt-6 flex flex-wrap justify-end gap-3 border-0 border-t border-solid border-kb-line pt-4">
              {!valid && !unknown ? (
                <Button
                  variant="primary"
                  type="button"
                  disabled={busy || !loaded || !title.trim()}
                  onClick={() => void refresh()}
                >
                  {busy ? '正在生成…' : preview ? '刷新预览' : '生成预览'}
                </Button>
              ) : (
                <Button variant="primary" type="button" disabled={busy} onClick={() => void submit()}>
                  {busy ? '正在创建…' : unknown ? '重试确认创建结果' : '创建页面'}
                </Button>
              )}
            </footer>
          </>
        ) : (
          <>
            <label className="my-4 grid gap-2 text-sm font-medium">
              搜索页面
              <Input
                className="text-base sm:text-sm"
                value={query}
                onChange={event => setQuery(event.target.value)}
                disabled={busy}
              />
            </label>
            <div
              className="capture-document-options max-h-[40dvh] overflow-y-auto rounded-xl border border-solid border-kb-line p-2"
              aria-label="可关联页面"
            >
              {pages
                .filter(page => page.title.toLocaleLowerCase().includes(query.toLocaleLowerCase()))
                .map(page => (
                  <label
                    key={page.id}
                    className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm hover:bg-kb-subtle has-[[data-state=checked]]:bg-kb-tint"
                  >
                    <Checkbox
                      checked={selected.includes(page.id)}
                      disabled={busy}
                      onCheckedChange={checked =>
                        setSelected(current =>
                          checked === true ? [...current, page.id] : current.filter(id => id !== page.id),
                        )
                      }
                    />
                    <span className="min-w-0 [overflow-wrap:anywhere]">{page.title}</span>
                  </label>
                ))}
            </div>
            {loaded && !pages.length ? <p>暂时没有可关联的页面。</p> : null}
            <footer className="mt-6 flex flex-wrap justify-end gap-3 border-0 border-t border-solid border-kb-line pt-4">
              <Button
                variant="primary"
                type="button"
                disabled={busy || !selected.length || selected.length > 50}
                onClick={() => void link()}
              >
                {busy ? '正在关联…' : `关联 ${selected.length || ''} 个页面`}
              </Button>
            </footer>
          </>
        )}
        {!loaded ? (
          <Button type="button" onClick={() => void loadPages()}>
            重新加载页面
          </Button>
        ) : null}
        {error ? (
          <p
            className="mb-0 mt-4 rounded-lg border border-solid border-kb-danger/30 px-3 py-3 text-sm leading-6 text-kb-danger"
            role="alert"
          >
            {error}
          </p>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

// Originals are literal; AI drafts may contain lists, code and tables. Review stays static.
// Parse through the same Markdown codec; never inject source HTML or load remote media in this review.
export function CaptureDocumentContent({ markdown, content: native }: { markdown?: string; content?: EditorDocument }) {
  const content = useMemo(() => native ?? fromMarkdown(markdown ?? '').content, [native, markdown]);
  function inline(node: EditorBlock, key: number): ReactNode {
    if (node.type === 'hardBreak') return <br key={key} />;
    if (node.type !== 'text') return node.content?.map(inline) ?? null;
    let value: ReactNode = node.text;
    for (const mark of node.marks ?? []) {
      if (mark.type === 'bold') value = <strong>{value}</strong>;
      if (mark.type === 'italic') value = <em>{value}</em>;
      if (mark.type === 'strike') value = <s>{value}</s>;
      if (mark.type === 'code') value = <code>{value}</code>;
      if (mark.type === 'link' && typeof mark.attrs?.href === 'string') {
        try {
          const url = new URL(mark.attrs.href);
          if (
            /^https?:$/.test(url.protocol) &&
            !url.username &&
            !url.password &&
            url.hostname !== 'capture-assets.invalid'
          )
            value = (
              <a href={url.href} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">
                {value}
              </a>
            );
        } catch {
          /* Keep malformed and private asset links as readable labels. */
        }
      }
    }
    return <Fragment key={key}>{value}</Fragment>;
  }
  function block(node: EditorBlock, key: number): ReactNode {
    const children = node.content?.map(block);
    if (node.type === 'text' || node.type === 'hardBreak') return inline(node, key);
    if (node.type === 'heading') return <h4 key={key}>{node.content?.map(inline)}</h4>;
    if (node.type === 'paragraph') return <p key={key}>{node.content?.map(inline)}</p>;
    if (node.type === 'bulletList') return <ul key={key}>{children}</ul>;
    if (node.type === 'orderedList')
      return (
        <ol key={key} start={typeof node.attrs?.start === 'number' ? node.attrs.start : 1}>
          {children}
        </ol>
      );
    if (node.type === 'listItem') return <li key={key}>{children}</li>;
    if (node.type === 'blockquote') return <blockquote key={key}>{children}</blockquote>;
    if (node.type === 'codeBlock')
      return (
        <pre key={key} className="max-w-full overflow-x-auto rounded bg-kb-subtle p-3">
          <code>{node.content?.map(inline)}</code>
        </pre>
      );
    if (node.type === 'horizontalRule') return <hr key={key} />;
    if (node.type === 'table')
      return (
        <div key={key} className="max-w-full overflow-x-auto">
          <table>
            <tbody>{children}</tbody>
          </table>
        </div>
      );
    if (node.type === 'tableRow') return <tr key={key}>{children}</tr>;
    if (node.type === 'tableCell') return <td key={key}>{children}</td>;
    if (node.type === 'tableHeader') return <th key={key}>{children}</th>;
    if (node.type === 'attachment') return <p key={key}>[附件：{String(node.attrs?.filename ?? '附件')}]</p>;
    if (node.type === 'image') return <p key={key}>[图片：{String(node.attrs?.alt ?? '预览中不加载外部图片')}]</p>;
    return <div key={key}>{children}</div>;
  }
  return (
    <div className="capture-document-content max-h-[40dvh] overflow-y-auto rounded-xl border border-solid border-kb-line bg-kb-surface p-5 text-sm leading-7 [overflow-wrap:anywhere] [&_p]:whitespace-pre-wrap [&_p]:my-3 [&_h4]:mb-2 [&_h4]:mt-5 [&_h4]:text-base [&_h4:first-child]:mt-0 [&_a]:text-kb-tint-fg [&_ul]:list-disc [&_ol]:list-decimal [&_li]:ml-5 [&_blockquote]:border-l-2 [&_blockquote]:border-kb-line [&_blockquote]:pl-3 [&_td]:border [&_td]:border-kb-line [&_td]:p-2 [&_th]:border [&_th]:border-kb-line [&_th]:p-2">
      {content.content?.map(block)}
    </div>
  );
}
