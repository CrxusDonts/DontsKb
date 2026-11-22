import { backendData } from '@dontskb/api-client';
import { Button } from '@dontskb/ui/kit/button';
import { QueryClientContext } from '@tanstack/react-query';
import type { Editor } from '@tiptap/react';
import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useBackendClient } from '../../app/providers';
import { queryKeys } from '../../app/query-keys';
import { LoadingPlaceholder } from '../../ui/loading-placeholder';
import { authSession } from '../auth/auth-client';
import type { DocumentSnapshot } from '../documents/document-contract';
import { PeekDocumentContext } from '../documents/peek-document-context';

type PreviewDocument = { title: string; content: unknown };
type Props = {
  editor: Editor;
  onOpenDocument?: (documentId: string, blockId?: string) => void;
  onPeekDocument?: (documentId: string, blockId?: string) => void;
  loadDocument?: (documentId: string, signal: AbortSignal) => Promise<PreviewDocument>;
};

function summary(content: unknown): string {
  let text = '';
  function visit(value: unknown, depth: number) {
    if (text.length >= 240 || depth > 50 || !value || typeof value !== 'object') return;
    const node = value as { text?: unknown; content?: unknown };
    if (typeof node.text === 'string') text += node.text.slice(0, 240 - text.length);
    if (Array.isArray(node.content)) {
      for (const child of node.content) {
        visit(child, depth + 1);
        if (text.length >= 240) break;
      }
      if (text && text.length < 240) text += ' ';
    }
  }
  visit(content, 0);
  return text.trim() || '此页面暂无正文';
}

export function PagePreview({ editor, onOpenDocument, onPeekDocument, loadDocument }: Props) {
  const client = useBackendClient();
  const queryClient = useContext(QueryClientContext);
  const peekContext = useContext(PeekDocumentContext);
  const peekDocument = onPeekDocument ?? peekContext?.openPeek;
  const peekRef = useRef(peekDocument);
  peekRef.current = peekDocument;
  const loader = useMemo(
    () =>
      loadDocument ??
      (async (id: string, signal: AbortSignal) => {
        const cached = queryClient?.getQueryData<DocumentSnapshot>(queryKeys.documents.detail(id));
        if (cached) return { title: cached.title, content: cached.content };
        const result = await client.GET('/api/v1/documents/{id}', { params: { path: { id } }, signal });
        const data = backendData(result);
        return { title: data.title, content: data.content.editor };
      }),
    [client, loadDocument, queryClient],
  );
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [result, setResult] = useState<PreviewDocument | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const card = useRef<HTMLDivElement>(null);
  const suppressed = useRef<HTMLElement | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const cancelTimer = () => {
    clearTimeout(timer.current);
  };
  const dismiss = () => {
    cancelTimer();
    setAnchor(null);
    setResult(null);
  };

  useEffect(() => {
    const root = editor.view.dom;
    let touch = false;
    const link = (event: Event) =>
      event.target instanceof Element
        ? event.target.closest<HTMLElement>('[data-internal-link][data-target-document-id]')
        : null;
    const show = (target: HTMLElement) => {
      cancelTimer();
      setAnchor(target);
    };
    const over = (event: MouseEvent) => {
      const target = link(event);
      if (!target || target.contains(event.relatedTarget as Node | null)) return;
      suppressed.current = null;
      cancelTimer();
      timer.current = setTimeout(() => show(target), 300);
    };
    const leave = (event: MouseEvent | FocusEvent) => {
      if (card.current?.contains(event.relatedTarget as Node | null)) {
        cancelTimer();
        return;
      }
      cancelTimer();
      timer.current = setTimeout(dismiss, 180);
    };
    const focus = (event: FocusEvent) => {
      const target = link(event);
      if (target && suppressed.current !== target) show(target);
    };
    const pointer = (event: PointerEvent) => {
      touch = event.pointerType === 'touch';
    };
    const click = (event: MouseEvent) => {
      const target = link(event);
      if (target && event.altKey && peekRef.current) {
        event.preventDefault();
        event.stopImmediatePropagation();
        dismiss();
        peekRef.current(target.dataset.targetDocumentId ?? '', target.dataset.targetBlockId || undefined);
        return;
      }
      if (target && touch) {
        event.preventDefault();
        event.stopImmediatePropagation();
        show(target);
        touch = false;
      }
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setAnchor(current => {
        if (current) {
          suppressed.current = current;
          current.focus();
        }
        return null;
      });
      cancelTimer();
      setResult(null);
    };
    root.addEventListener('mouseover', over);
    root.addEventListener('mouseout', leave);
    root.addEventListener('focusin', focus);
    root.addEventListener('focusout', leave);
    root.addEventListener('pointerdown', pointer, true);
    root.addEventListener('click', click, true);
    document.addEventListener('keydown', escape);
    const unsubscribe = authSession.subscribe(event => {
      if (event === 'signed-out') dismiss();
    });
    return () => {
      cancelTimer();
      unsubscribe();
      root.removeEventListener('mouseover', over);
      root.removeEventListener('mouseout', leave);
      root.removeEventListener('focusin', focus);
      root.removeEventListener('focusout', leave);
      root.removeEventListener('pointerdown', pointer, true);
      root.removeEventListener('click', click, true);
      document.removeEventListener('keydown', escape);
    };
  }, [editor]);

  useEffect(() => {
    if (!anchor) return;
    const controller = new AbortController();
    setResult(null);
    setFailed(false);
    void loader(anchor.dataset.targetDocumentId ?? '', controller.signal).then(
      data => {
        if (!controller.signal.aborted) setResult(data);
      },
      () => {
        if (!controller.signal.aborted) setFailed(true);
      },
    );
    const unsubscribe = authSession.subscribe(event => {
      if (event === 'signed-out') controller.abort();
    });
    return () => {
      controller.abort();
      unsubscribe();
    };
  }, [anchor, loader, attempt]);

  useEffect(() => {
    if (!anchor) return;
    const hide = (event: Event) => {
      if (!(event.target instanceof Node) || !card.current?.contains(event.target)) dismiss();
    };
    window.addEventListener('resize', hide);
    window.addEventListener('scroll', hide, true);
    return () => {
      window.removeEventListener('resize', hide);
      window.removeEventListener('scroll', hide, true);
    };
  }, [anchor]);
  if (!anchor) return null;
  const rect = anchor.getBoundingClientRect();
  return createPortal(
    <div
      ref={card}
      className="page-preview fixed z-[90] box-border max-h-[min(260px,calc(100dvh-16px))] w-[min(320px,calc(100vw-16px))] overflow-auto rounded-kb-card border border-kb-line dark:border-kb-line-strong bg-kb-surface p-4 font-kb-ui text-[13px] text-kb-fg shadow-kb-overlay motion-safe:animate-[kb-overlay-in_var(--kb-dur-overlay)_var(--kb-ease-out)] wrap-anywhere [&_p]:my-2.5 [&_p]:whitespace-pre-wrap [&_p]:leading-relaxed"
      role="dialog"
      aria-label="页面预览"
      style={{
        left: Math.max(8, Math.min(rect.left, window.innerWidth - 336)),
        top: Math.max(8, Math.min(rect.bottom + 6, window.innerHeight - 270)),
      }}
      onMouseEnter={cancelTimer}
      onMouseLeave={() => {
        timer.current = setTimeout(dismiss, 180);
      }}
      onFocus={cancelTimer}
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) dismiss();
      }}
    >
      <div aria-live="polite">
        {result ? (
          <>
            <strong>{result.title || '无标题'}</strong>
            <p>{summary(result.content)}</p>
          </>
        ) : failed ? (
          <>
            <p>无法预览此页面，可能已删除、无访问权限或网络不可用。</p>
            <Button type="button" onClick={() => setAttempt(value => value + 1)}>
              重试
            </Button>
          </>
        ) : (
          <LoadingPlaceholder compact label="正在加载页面…" />
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        {peekDocument && (
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={() => {
              peekDocument(anchor.dataset.targetDocumentId ?? '', anchor.dataset.targetBlockId || undefined);
              dismiss();
            }}
          >
            就地预览
          </Button>
        )}
        {onOpenDocument && (
          <Button
            type="button"
            size="sm"
            onClick={() => {
              onOpenDocument?.(anchor.dataset.targetDocumentId ?? '', anchor.dataset.targetBlockId || undefined);
              dismiss();
            }}
          >
            打开页面
          </Button>
        )}
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => {
            suppressed.current = anchor;
            anchor.focus();
            dismiss();
          }}
        >
          关闭预览
        </Button>
      </div>
    </div>,
    document.body,
  );
}
