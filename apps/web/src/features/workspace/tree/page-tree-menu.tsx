import { isImeComposing } from '@dontskb/editor/browser/ime';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  DropdownMenuItem as MenuItem,
} from '@dontskb/ui/kit/dropdown-menu';
import { useLayoutEffect, useRef, useState } from 'react';
import { copyDocumentPageLink, type DocumentTreeNode } from './document-tree';
import { pageLabel } from './optimistic-tree';

export interface PageMenuState {
  item: DocumentTreeNode;
  anchor: HTMLElement;
  x: number;
  y: number;
}

export function PageTreeMenu({
  state,
  createPageBusy,
  onClose,
  onOpen,
  onCreate,
  moveTargets,
  onMove,
}: {
  state: PageMenuState;
  createPageBusy?: boolean | undefined;
  onClose: (restoreFocus?: boolean) => void;
  moveTargets: readonly DocumentTreeNode[];
  onMove: (parentId: string | null) => void;
  onOpen?: ((documentId: string) => void | Promise<void>) | undefined;
  onCreate?: ((parentId: string | null) => void) | undefined;
}) {
  const returnFocusRef = useRef<HTMLElement | null>(state.anchor);
  returnFocusRef.current = state.anchor;
  const menuRef = useRef<HTMLDivElement>(null);
  const restoreMenuFocus = useRef(true);
  const [copyStatus, setCopyStatus] = useState('');
  const [choosingDestination, setChoosingDestination] = useState(false);
  useLayoutEffect(() => {
    const frame = requestAnimationFrame(() =>
      menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]:not([data-disabled])')?.focus(),
    );
    return () => cancelAnimationFrame(frame);
  }, [choosingDestination]);
  return (
    <DropdownMenu
      open
      modal={false}
      onOpenChange={open => {
        if (!open) onClose(false);
      }}
    >
      <DropdownMenuTrigger asChild>
        <button
          tabIndex={-1}
          aria-hidden="true"
          className="pointer-events-none fixed size-0 border-0 p-0"
          style={{ left: state.x, top: state.y }}
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        ref={menuRef}
        sideOffset={0}
        align="start"
        collisionPadding={8}
        className="min-w-[210px] max-w-[min(300px,calc(100vw-16px))]"
        aria-labelledby={undefined}
        aria-label={`页面操作：${pageLabel(state.item)}`}
        onEscapeKeyDown={event => {
          if (isImeComposing(event)) event.preventDefault();
        }}
        onCloseAutoFocus={event => {
          event.preventDefault();
          if (restoreMenuFocus.current) returnFocusRef.current?.focus({ preventScroll: true });
        }}
      >
        <p className="page-tree-menu-title m-0 truncate px-[9px] pt-[7px] pb-1.5 text-[13px] leading-[1.35] text-kb-fg-muted">
          {pageLabel(state.item)}
        </p>
        {choosingDestination ? (
          <>
            <MenuItem
              role="menuitem"
              onSelect={event => {
                event.preventDefault();
                setChoosingDestination(false);
              }}
            >
              返回页面操作
            </MenuItem>
            <MenuItem role="menuitem" disabled={state.item.parentId === null} onClick={() => onMove(null)}>
              工作区顶层
            </MenuItem>
            {moveTargets.map(target => (
              <MenuItem
                key={target.id}
                role="menuitem"
                aria-label={`移动到：${pageLabel(target)}`}
                title={pageLabel(target)}
                disabled={target.id === state.item.parentId}
                onClick={() => onMove(target.id)}
                style={{ paddingInlineStart: 9 + Math.min(target.depth, 6) * 12 }}
              >
                {pageLabel(target)}
              </MenuItem>
            ))}
          </>
        ) : (
          <>
            <MenuItem
              role="menuitem"
              onClick={() => {
                restoreMenuFocus.current = false;
                onClose(false);
                void onOpen?.(state.item.id);
              }}
            >
              打开页面
            </MenuItem>
            {onCreate ? (
              <MenuItem
                role="menuitem"
                disabled={createPageBusy}
                onClick={() => {
                  restoreMenuFocus.current = false;
                  onClose(false);
                  onCreate(state.item.id);
                }}
              >
                新建子页面
              </MenuItem>
            ) : null}
            <MenuItem
              role="menuitem"
              onSelect={event => {
                event.preventDefault();
                setChoosingDestination(true);
              }}
            >
              移动页面
            </MenuItem>
            <MenuItem
              role="menuitem"
              onSelect={event => {
                event.preventDefault();
                void copyDocumentPageLink(state.item.id)
                  .then(() => setCopyStatus('页面链接已复制'))
                  .catch(() => setCopyStatus('无法复制链接，请检查浏览器剪贴板权限'));
              }}
            >
              复制页面链接
            </MenuItem>
          </>
        )}
        {copyStatus ? (
          <p
            className="page-tree-menu-status mx-[9px] mt-1 mb-[5px] text-[13px] leading-[1.4] text-kb-fg-muted"
            role={copyStatus.startsWith('无法') ? 'alert' : 'status'}
          >
            {copyStatus}
          </p>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
