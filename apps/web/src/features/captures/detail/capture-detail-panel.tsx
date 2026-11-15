import { isImeComposing } from '../../../ui/ime';
import { IconButton } from '@dontskb/ui/kit/button';
import { ArrowLeft, ArrowUpRight, X } from 'lucide-react';
import { type ReactNode, useContext, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CollectionPanelPortal,
  type CollectionPanelRequest,
  CollectionPanelSlotContext,
} from '../../shell/collection-panel-slot';
import type { Capture } from '../capture-api';
import { captureKindLabels } from '../listing/capture-copy';
import { captureStateNames } from '../listing/capture-filter-model';

export function CaptureDetailPanel({
  id,
  capture,
  onClose,
  fullPage = false,
  disabled = false,
  landmark = true,
  children,
}: {
  id: string;
  capture?: Capture | undefined;
  onClose: () => void;
  fullPage?: boolean;
  disabled?: boolean;
  landmark?: boolean;
  children: ReactNode;
}) {
  return (
    <section
      role={landmark ? 'complementary' : undefined}
      aria-label={landmark ? '收集详情' : undefined}
      className="flex min-h-0 flex-1 flex-col text-kb-fg"
      onKeyDown={event => {
        if (event.key !== 'Escape' || isImeComposing(event)) return;
        if (
          event.target instanceof Element &&
          event.target
            .closest('[role="dialog"], dialog, [role="menu"], [role="listbox"]')
            ?.getAttribute('data-slot') !== 'sheet-content' &&
          event.target.closest('[role="dialog"], dialog, [role="menu"], [role="listbox"]')
        )
          return;
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }}
    >
      <header className="flex h-[46px] shrink-0 items-center gap-2 border-b border-kb-line px-3.5">
        {fullPage && (
          <IconButton
            variant="ghost"
            label="返回收集箱"
            icon={<ArrowLeft size={18} />}
            disabled={disabled}
            onClick={onClose}
          />
        )}
        <span className="text-[13px] font-semibold">{capture ? captureKindLabels[capture.kind] : '收集详情'}</span>
        {capture && (
          <span className="text-xs text-kb-fg-faint">
            · {capture.trashedAt ? '收集回收站' : captureStateNames[capture.organizationState]}
          </span>
        )}
        <a
          className="ml-auto inline-flex size-8 items-center justify-center rounded-full text-kb-fg-muted hover:bg-kb-subtle pointer-coarse:size-11"
          aria-disabled={disabled || undefined}
          tabIndex={disabled ? -1 : undefined}
          onClick={event => {
            if (disabled) event.preventDefault();
          }}
          href={`/captures/${id}`}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="在新页面打开"
        >
          <ArrowUpRight size={18} aria-hidden="true" />
        </a>
        {!fullPage && (
          <IconButton variant="ghost" label="关闭详情" icon={<X size={18} />} disabled={disabled} onClick={onClose} />
        )}
      </header>
      <div
        key={id}
        className="flex min-h-0 flex-1 flex-col overflow-auto text-[13px] motion-safe:animate-[kb-overlay-in_var(--kb-dur-overlay)_var(--kb-ease-out)]"
      >
        {children}
      </div>
    </section>
  );
}

/** Move a stable portal host between the shell slot and full-page body. The form
 * stays in the workbench React tree and never loses its dirty/departure state. */
export function CaptureDetailSurface({
  inPanel,
  request,
  children,
}: {
  inPanel: boolean;
  request: CollectionPanelRequest | null;
  children: ReactNode;
}) {
  const [host] = useState(() => {
    const node = document.createElement('div');
    node.className = 'flex min-h-0 flex-1 flex-col';
    return node;
  });
  const [ready, setReady] = useState(false);
  const slot = useContext(CollectionPanelSlotContext);
  const inlineAnchor = useRef<HTMLDivElement>(null);
  const open = Boolean(request);
  const focusAfterMove = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (!open) {
      setReady(false);
      return;
    }
    const sync = () => {
      const target = inPanel ? slot?.container : inlineAnchor.current;
      if (!target) return;
      // Reparent before Sheet opens: its aria-hidden pass must see the form
      // inside the modal, including the form's aria-live status region.
      if (host.parentElement !== target) {
        const active = document.activeElement;
        focusAfterMove.current =
          active instanceof HTMLElement && host.contains(active)
            ? active
            : host.querySelector<HTMLElement>('h1[tabindex="-1"]');
        target.appendChild(host);
      }
      if (host.isConnected) {
        if (focusAfterMove.current && !focusAfterMove.current.closest('[inert]')) {
          focusAfterMove.current.focus({ preventScroll: true });
          focusAfterMove.current = null;
        }
        setReady(true);
      }
    };
    // Sheet and inline layout commit independently. Observe connection of the
    // shell's stable container instead of moving through transient React anchors.
    const observer = new MutationObserver(sync);
    observer.observe(document.body, { childList: true, subtree: true });
    sync();
    return () => observer.disconnect();
  }, [inPanel, open, slot?.container, host]);
  return (
    <>
      <CollectionPanelPortal request={inPanel ? request : null}>{null}</CollectionPanelPortal>
      <div ref={inlineAnchor} hidden={inPanel} className={inPanel ? 'hidden' : 'flex min-h-0 flex-1 flex-col'} />
      {open && ready ? createPortal(children, host) : null}
    </>
  );
}
