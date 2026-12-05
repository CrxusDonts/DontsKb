import { documentLinkTarget, normalizeSafeLink } from '@dontskb/editor';
import { isImeComposing } from '@dontskb/editor/browser/ime';
import { Button } from '@dontskb/ui/kit/button';
import { Input } from '@dontskb/ui/kit/input';
import type { Mark } from '@tiptap/pm/model';
import type { Editor } from '@tiptap/react';
import { Check, Copy, ExternalLink, Link2, Pencil, Unlink } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

interface LinkHoverCardProps {
  editor: Editor;
  isComposing: () => boolean;
  appOrigin?: string | undefined;
  onOpenDocument?: ((id: string, block?: string) => void) | undefined;
}

interface ActiveLinkState {
  anchor: HTMLAnchorElement;
  from: number;
  to: number;
  href: string;
}

function resolveLinkRange(
  editor: Editor,
  anchor: HTMLAnchorElement,
): { from: number; to: number; href: string } | null {
  const linkType = editor.state.schema.marks.link;
  if (!linkType) return null;

  let startPos: number;
  try {
    startPos = editor.view.posAtDOM(anchor, 0);
  } catch {
    return null;
  }

  const { doc } = editor.state;
  const clampedPos = Math.min(Math.max(startPos, 0), doc.content.size);
  const $pos = doc.resolve(clampedPos);
  const parent = $pos.parent;
  if (!parent.isTextblock) return null;

  const blockStart = $pos.start();
  const targetOffset = $pos.parentOffset;
  let matchIndex = -1;
  let matchMark: Mark | null = null;
  let offset = 0;

  for (let index = 0; index < parent.childCount; index += 1) {
    const child = parent.child(index);
    const childEnd = offset + child.nodeSize;
    const mark = child.marks.find(candidate => candidate.type === linkType) ?? null;
    if (mark && targetOffset >= offset && targetOffset < childEnd) {
      matchIndex = index;
      matchMark = mark;
      break;
    }
    if (mark && targetOffset === childEnd && matchIndex === -1) {
      matchIndex = index;
      matchMark = mark;
    }
    offset = childEnd;
  }

  if (matchIndex === -1 || matchMark === null) return null;

  let startIndex = matchIndex;
  while (startIndex > 0 && parent.child(startIndex - 1).marks.some(candidate => matchMark.eq(candidate))) {
    startIndex -= 1;
  }
  let endIndex = matchIndex;
  while (
    endIndex + 1 < parent.childCount &&
    parent.child(endIndex + 1).marks.some(candidate => matchMark.eq(candidate))
  ) {
    endIndex += 1;
  }

  let fromOffset = 0;
  for (let index = 0; index < startIndex; index += 1) {
    fromOffset += parent.child(index).nodeSize;
  }
  let toOffset = fromOffset;
  for (let index = startIndex; index <= endIndex; index += 1) {
    toOffset += parent.child(index).nodeSize;
  }

  const href = typeof matchMark.attrs.href === 'string' ? matchMark.attrs.href : (anchor.getAttribute('href') ?? '');
  return { from: blockStart + fromOffset, to: blockStart + toOffset, href };
}

export function LinkHoverCard({ editor, isComposing, appOrigin, onOpenDocument }: LinkHoverCardProps) {
  const [activeLink, setActiveLink] = useState<ActiveLinkState | null>(null);
  const [editing, setEditing] = useState(false);
  const [draftUrl, setDraftUrl] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const editButtonRef = useRef<HTMLButtonElement>(null);
  const returnToEditButton = useRef(false);
  const inputComposing = useRef(false);
  const activeLinkRef = useRef<ActiveLinkState | null>(null);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  activeLinkRef.current = activeLink;

  const close = useCallback(
    (refocusEditor = false) => {
      clearTimeout(copyTimer.current);
      setActiveLink(null);
      setEditing(false);
      setError(null);
      setCopied(false);
      setCopyFailed(false);
      if (refocusEditor && !editor.isDestroyed && !isComposing()) {
        editor.view.focus();
      }
    },
    [editor, isComposing],
  );

  useEffect(() => {
    return () => clearTimeout(copyTimer.current);
  }, []);

  useEffect(() => {
    const root = editor.view.dom;

    const handleClick = (event: MouseEvent) => {
      if (
        !editor.isEditable ||
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey ||
        isComposing() ||
        editor.view.composing
      ) {
        return;
      }

      const target =
        event.target instanceof Element
          ? event.target.closest<HTMLAnchorElement>('a[href]:not([data-internal-link])')
          : null;
      if (!target || !root.contains(target)) {
        if (activeLinkRef.current !== null) close();
        return;
      }

      if (!editor.state.selection.empty) {
        close();
        return;
      }

      const resolved = resolveLinkRange(editor, target);
      if (resolved === null) {
        close();
        return;
      }

      clearTimeout(copyTimer.current);
      setCopied(false);
      setCopyFailed(false);
      setEditing(false);
      setError(null);
      setDraftUrl(resolved.href);
      setActiveLink({ anchor: target, ...resolved });
    };

    const handleCompositionStart = () => {
      if (activeLinkRef.current !== null) close();
    };

    root.addEventListener('click', handleClick);
    root.addEventListener('compositionstart', handleCompositionStart);
    return () => {
      root.removeEventListener('click', handleClick);
      root.removeEventListener('compositionstart', handleCompositionStart);
    };
  }, [editor, isComposing, close]);

  useEffect(() => {
    if (activeLink === null) return;

    const handleTransaction = ({ transaction }: { transaction: Editor['state']['tr'] }) => {
      if (!editor.isEditable || !editor.state.selection.empty) {
        close();
        return;
      }
      if (!transaction.docChanged) return;
      setActiveLink(current => {
        if (current === null) return null;
        const from = transaction.mapping.map(current.from, 1);
        const to = transaction.mapping.map(current.to, -1);
        if (from >= to || to > editor.state.doc.content.size) return null;
        return { ...current, from, to };
      });
    };

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (cardRef.current?.contains(target)) return;
      if (activeLinkRef.current?.anchor.contains(target)) return;
      close();
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (isImeComposing(event) || inputComposing.current || isComposing()) return;
      event.preventDefault();
      event.stopPropagation();
      close(true);
    };

    const handleViewportChange = (event: Event) => {
      if (event.target instanceof Node && cardRef.current?.contains(event.target)) return;
      close();
    };

    editor.on('transaction', handleTransaction);
    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('resize', handleViewportChange);
    window.addEventListener('scroll', handleViewportChange, true);
    return () => {
      editor.off('transaction', handleTransaction);
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('resize', handleViewportChange);
      window.removeEventListener('scroll', handleViewportChange, true);
    };
  }, [activeLink, editor, isComposing, close]);

  useLayoutEffect(() => {
    if (editing) {
      inputRef.current?.focus({ preventScroll: true });
      inputRef.current?.select();
    } else if (returnToEditButton.current) {
      returnToEditButton.current = false;
      editButtonRef.current?.focus({ preventScroll: true });
    }
  }, [editing]);

  if (activeLink === null || !editor.isEditable) return null;

  const safeHref = normalizeSafeLink(activeLink.href);
  const target = onOpenDocument && documentLinkTarget(activeLink.href, appOrigin);
  const rect = activeLink.anchor.getBoundingClientRect();
  const cardWidth = Math.min(360, window.innerWidth - 16);
  const left = Math.max(8, Math.min(rect.left, window.innerWidth - cardWidth - 8));
  const belowTop = rect.bottom + 6;
  const estimatedHeight = editing ? 132 : 84;
  const top =
    belowTop + estimatedHeight <= window.innerHeight - 8
      ? Math.max(8, belowTop)
      : Math.max(8, rect.top - estimatedHeight - 6);

  const handleCopy = async () => {
    if (isComposing()) return;
    clearTimeout(copyTimer.current);
    try {
      await navigator.clipboard.writeText(activeLink.href);
      setCopied(true);
      setCopyFailed(false);
      copyTimer.current = setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
      setCopyFailed(true);
      copyTimer.current = setTimeout(() => setCopyFailed(false), 2000);
    }
  };

  const handleUnlink = () => {
    if (!editor.isEditable || editor.isDestroyed || isComposing()) return;
    const linkType = editor.state.schema.marks.link;
    if (!linkType) return;
    const { from, to } = activeLink;
    if (from < to && to <= editor.state.doc.content.size) {
      editor.view.dispatch(editor.state.tr.removeMark(from, to, linkType));
    }
    close(true);
  };

  const handleSaveEdit = () => {
    if (!editor.isEditable || editor.isDestroyed || inputComposing.current || isComposing()) return;
    const normalized = normalizeSafeLink(draftUrl);
    if (normalized === null) {
      setError('请输入有效的 HTTP、HTTPS 或邮件链接');
      inputRef.current?.focus();
      return;
    }
    const linkType = editor.state.schema.marks.link;
    if (!linkType) return;
    const { from, to } = activeLink;
    if (from < to && to <= editor.state.doc.content.size) {
      editor.view.dispatch(
        editor.state.tr.removeMark(from, to, linkType).addMark(from, to, linkType.create({ href: normalized })),
      );
    }
    close(true);
  };

  return createPortal(
    <div
      ref={cardRef}
      role="dialog"
      aria-label="链接操作"
      className="link-hover-card fixed z-[85] box-border w-[min(360px,calc(100vw-16px))] rounded-kb-panel kb-glass-chrome [--kb-elevation:var(--kb-shadow-overlay)] p-3 font-kb-ui text-[12.5px] text-kb-ink kb-content-enter transition-none"
      style={{ left, top }}
    >
      {editing ? (
        <form
          className="kb-content-enter grid gap-2"
          onSubmit={event => {
            event.preventDefault();
            handleSaveEdit();
          }}
          onKeyDownCapture={event => {
            if (isImeComposing(event) || inputComposing.current || isComposing()) event.stopPropagation();
          }}
        >
          <label htmlFor="link-hover-card-input" className="text-[11px] font-medium text-kb-fg-muted">
            编辑链接地址
          </label>
          <Input
            ref={inputRef}
            id="link-hover-card-input"
            type="text"
            inputMode="url"
            aria-label="链接地址"
            aria-invalid={error === null ? undefined : true}
            aria-describedby={error === null ? undefined : 'link-hover-card-error'}
            placeholder="https://example.com"
            value={draftUrl}
            onCompositionStart={() => {
              inputComposing.current = true;
            }}
            onCompositionEnd={() => {
              inputComposing.current = false;
            }}
            onChange={event => {
              setDraftUrl(event.currentTarget.value);
              setError(null);
            }}
          />
          {error ? (
            <p id="link-hover-card-error" role="alert" className="m-0 text-[11.5px] text-kb-danger">
              {error}
            </p>
          ) : null}
          <div className="flex items-center justify-end gap-1.5">
            <Button
              size="sm"
              type="button"
              variant="ghost"
              className="h-7 rounded-full px-2.5 text-[12px]"
              onClick={() => {
                returnToEditButton.current = true;
                setEditing(false);
                setError(null);
                setDraftUrl(activeLink.href);
              }}
            >
              取消
            </Button>
            <Button size="sm" type="submit" variant="primary" className="h-7 rounded-full px-3 text-[12px]">
              保存
            </Button>
          </div>
        </form>
      ) : (
        <div className="grid gap-2">
          <div className="flex items-start gap-1.5 px-1">
            <Link2 aria-hidden className="mt-0.5 size-3.5 shrink-0 text-kb-fg-faint" />
            <span className="min-w-0 flex-1 break-all font-mono text-[11.5px] leading-snug text-kb-fg-muted">
              {activeLink.href}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1 border-t-[0.5px] border-kb-hairline pt-2">
            {safeHref ? (
              <a
                href={safeHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[12px] font-medium text-kb-accent-fg no-underline transition-colors hover:bg-kb-accent-soft"
                onClick={event => {
                  if (target && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
                    event.preventDefault();
                    onOpenDocument?.(target.documentId, target.block);
                  }
                  close();
                }}
              >
                <ExternalLink aria-hidden className="size-3.5" />
                打开
              </a>
            ) : null}
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-7 gap-1 rounded-full px-2.5 text-[12px] text-kb-ink-2 hover:bg-kb-well hover:text-kb-ink"
              aria-label="复制链接"
              onPointerDown={event => event.preventDefault()}
              onClick={() => void handleCopy()}
            >
              {copied ? (
                <Check aria-hidden className="size-3.5 text-kb-success" />
              ) : (
                <Copy aria-hidden className="size-3.5" />
              )}
              {copied ? '已复制' : '复制链接'}
            </Button>
            <Button
              ref={editButtonRef}
              type="button"
              size="sm"
              variant="ghost"
              className="h-7 gap-1 rounded-full px-2.5 text-[12px] text-kb-ink-2 hover:bg-kb-well hover:text-kb-ink"
              aria-label="编辑"
              onPointerDown={event => event.preventDefault()}
              onClick={() => {
                setDraftUrl(activeLink.href);
                setError(null);
                setEditing(true);
              }}
            >
              <Pencil aria-hidden className="size-3.5" />
              编辑
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="ml-auto h-7 gap-1 rounded-full px-2.5 text-[12px] text-kb-ink-2 hover:bg-kb-danger-tint hover:text-kb-danger"
              aria-label="取消链接"
              onPointerDown={event => event.preventDefault()}
              onClick={handleUnlink}
            >
              <Unlink aria-hidden className="size-3.5" />
              取消链接
            </Button>
          </div>
          {copyFailed ? (
            <span role="status" className="px-1 text-[11px] text-kb-danger">
              无法复制链接，请检查剪贴板权限
            </span>
          ) : null}
        </div>
      )}
    </div>,
    document.body,
  );
}
