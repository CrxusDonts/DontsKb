import { type Editor, useEditorState } from '@tiptap/react';
import { autoUpdate, computePosition, flip, offset, shift } from '@floating-ui/dom';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

export function ToolbarMenu({
  editor,
  label,
  children,
}: {
  editor: Editor | null;
  label: string;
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
      className="format-menu"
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
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          ref.current!.open = false;
          ref.current?.querySelector('summary')?.focus();
        }
      }}
    >
      <summary
        aria-disabled={!editor?.isEditable}
        onPointerDown={event => event.preventDefault()}
        onClick={event => {
          if (!editor?.isEditable) event.preventDefault();
        }}
      >
        {label}
        <span aria-hidden> ▾</span>
      </summary>
      <div
        ref={panel}
        className="format-menu-panel"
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
