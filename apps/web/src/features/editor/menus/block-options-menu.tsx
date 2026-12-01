import { isImeComposing } from '@dontskb/editor/browser/ime';
import { Button } from '@dontskb/ui/kit/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@dontskb/ui/kit/dropdown-menu';
import { Ellipsis } from 'lucide-react';
import { type ReactNode, useRef, useState } from 'react';

export function BlockOptionsMenu({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  return (
    <DropdownMenu modal={false} open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <Button
          ref={trigger}
          variant="ghost"
          size="sm"
          className="block-options-trigger size-7 shrink-0 rounded-kb-menu-item p-0 pointer-coarse:size-11"
          aria-label={label}
          title={label}
          contentEditable={false}
          onKeyDownCapture={event => {
            if (isImeComposing(event)) {
              event.preventDefault();
              event.stopPropagation();
            }
          }}
          onMouseDown={event => {
            event.preventDefault();
            event.stopPropagation();
          }}
        >
          <Ellipsis size={18} aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        ref={panel}
        // Preview dialogs restore their focus asynchronously after closing.
        onFocusOutside={event => event.preventDefault()}
        onFocusCapture={event => {
          if (event.target !== event.currentTarget) return;
          panel.current?.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled):not([data-disabled])')?.focus();
        }}
        onKeyDownCapture={event => {
          if (isImeComposing(event)) {
            event.preventDefault();
            event.stopPropagation();
            return;
          }
          const items = Array.from(
            event.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled):not([data-disabled])'),
          );
          if (items.length && ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
            event.preventDefault();
            event.stopPropagation();
            const index = items.indexOf(document.activeElement as HTMLElement);
            const next =
              event.key === 'Home'
                ? 0
                : event.key === 'End'
                  ? items.length - 1
                  : (index + (event.key === 'ArrowUp' ? -1 : 1) + items.length) % items.length;
            items[next]?.focus();
          }
        }}
        align="end"
        aria-label={label}
        className="max-w-[calc(100vw-1rem)]"
        onCloseAutoFocus={event => {
          event.preventDefault();
          // A source-reveal action may already have focused the editor.
          if (document.activeElement === document.body || panel.current?.contains(document.activeElement)) {
            trigger.current?.focus();
          }
        }}
        onClick={event => {
          if (
            event.target instanceof Element &&
            event.target.closest('[role="menuitem"]:not(:disabled):not([data-disabled])')
          )
            setOpen(false);
        }}
      >
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
