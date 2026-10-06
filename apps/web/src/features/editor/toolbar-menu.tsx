import { autoUpdate, computePosition, flip, offset, shift } from '@floating-ui/dom';
import { type Editor, useEditorState } from '@tiptap/react';
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';

export function ToolbarMenu({
  editor,
  label,
  icon,
  children,
}: {
  editor: Editor | null;
  label: string;
  icon?: ReactNode;
  children: () => ReactNode;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  useLayoutEffect(() => {
    if (ref.current) ref.current.open = false;
    setOpen(false);
  }, [editor]);
  useEditorState({ editor, selector: ({ transactionNumber }) => (open ? transactionNumber : 0) });
  useEffect(() => {
    const anchor = ref.current?.querySelector('summary');
    const floating = panel.current;
    if (!open || !anchor || !floating) return;
    let active = true;
    const cleanup = autoUpdate(anchor, floating, () => {
      void computePosition(anchor, floating, {
        strategy: 'fixed',
        placement: 'bottom-start',
        middleware: [offset(8), flip({ padding: 8 }), shift({ padding: 8 })],
      }).then(({ x, y }) => {
        if (active) Object.assign(floating.style, { left: `${x}px`, top: `${y}px` });
      });
    });
    const outside = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) ref.current!.open = false;
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      const focusIsInside = ref.current?.contains(document.activeElement);
      ref.current!.open = false;
      if (focusIsInside) ref.current?.querySelector('summary')?.focus();
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      active = false;
      cleanup();
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);
  return (
    <details
      ref={ref}
      className="format-menu relative"
      onToggle={event => {
        setOpen(event.currentTarget.open);
        if (event.currentTarget.open) {
          for (const other of event.currentTarget
            .closest('.format-toolbar')
            ?.querySelectorAll<HTMLDetailsElement>('.format-menu[open]') ?? []) {
            if (other !== event.currentTarget) other.open = false;
          }
        }
      }}
      onKeyDown={event => {
        if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
          event.preventDefault();
          event.stopPropagation();
          ref.current!.open = false;
          ref.current?.querySelector('summary')?.focus();
        }
      }}
    >
      <summary
        className="inline-flex min-h-9 min-w-9 list-none items-center justify-center gap-1.5 rounded-md px-2 py-1.5 whitespace-nowrap text-muted transition-colors hover:bg-hover hover:text-foreground pointer-coarse:min-h-11 pointer-coarse:min-w-11 [&::-webkit-details-marker]:hidden"
        aria-disabled={!editor?.isEditable}
        aria-label={label}
        title={label}
        onPointerDown={event => event.preventDefault()}
        onClick={event => {
          if (!editor?.isEditable) event.preventDefault();
        }}
      >
        {icon ?? label}
        {icon ? <span className="sr-only">{label}</span> : <span aria-hidden> ▾</span>}
      </summary>
      <div
        ref={panel}
        className="format-menu-panel fixed z-30 grid w-max max-h-[min(70vh,460px)] min-w-48 max-w-[calc(100vw-16px)] overflow-auto rounded-xl border border-solid border-subtle bg-raised p-1.5 shadow-[var(--shadow-float)] [&>button]:w-full [&>button]:justify-start [&>span>button]:w-full [&>span>button]:justify-start"
        onClick={event => {
          if ((event.target as Element).closest('button') && !(event.target as Element).closest('button:disabled'))
            ref.current!.open = false;
        }}
      >
        {open && editor?.isEditable ? children() : null}
      </div>
    </details>
  );
}
