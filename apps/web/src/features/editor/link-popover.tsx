import { PopoverSurface } from '../../ui/popover';
import { Button } from '../../ui/button';
import { Input } from '../../ui/input';
import { normalizeSafeLink } from '@dontskb/editor';
import type { Editor } from '@tiptap/react';
import { useLayoutEffect, useRef, useState } from 'react';

interface LinkPopoverProps {
  editor: Editor;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

type SelectionBookmark = ReturnType<Editor['state']['selection']['getBookmark']>;

function activeHref(editor: Editor): string {
  const href = editor.getAttributes('link').href;
  return typeof href === 'string' ? href : '';
}

export function LinkPopover({ editor, open, onOpenChange }: LinkPopoverProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const bookmarkRef = useRef<SelectionBookmark | null>(null);
  const [value, setValue] = useState(() => activeHref(editor));
  const [error, setError] = useState<string | null>(null);

  useLayoutEffect(() => {
    if (!open) return undefined;

    bookmarkRef.current = editor.state.selection.getBookmark();
    setValue(activeHref(editor));
    setError(null);
    inputRef.current?.focus();
    inputRef.current?.select();

    const mapBookmark = ({ transaction }: { transaction: Editor['state']['tr'] }) => {
      if (bookmarkRef.current !== null) {
        bookmarkRef.current = bookmarkRef.current.map(transaction.mapping);
      }
    };
    editor.on('transaction', mapBookmark);
    return () => {
      editor.off('transaction', mapBookmark);
    };
  }, [editor, open]);

  if (!open) return null;

  const restoreSelection = (): boolean => {
    const bookmark = bookmarkRef.current;
    if (bookmark === null) return false;
    try {
      const selection = bookmark.resolve(editor.state.doc);
      editor.view.dispatch(editor.state.tr.setSelection(selection));
      return true;
    } catch {
      return false;
    }
  };

  const closeAndFocus = () => {
    restoreSelection();
    editor.view.focus();
    onOpenChange(false);
  };

  const applyLink = () => {
    const href = normalizeSafeLink(value);
    if (href === null) {
      setError('请输入有效的 HTTP、HTTPS 或邮件链接');
      inputRef.current?.focus();
      return;
    }
    if (!restoreSelection()) {
      closeAndFocus();
      return;
    }
    editor.chain().focus().setLink({ href }).run();
    editor.view.focus();
    onOpenChange(false);
  };

  const removeLink = () => {
    if (restoreSelection()) {
      editor.chain().focus().unsetLink().run();
      editor.view.focus();
    } else {
      editor.view.focus();
    }
    onOpenChange(false);
  };

  return (
    <PopoverSurface
      className="link-popover absolute top-[calc(100%+0.5rem)] right-0 z-40 w-[min(22rem,calc(var(--selection-toolbar-available-width,100vw)-1.5rem))] max-w-[calc(100vw-2rem)] rounded-xl border border-solid border-subtle bg-raised p-4 text-sm text-foreground shadow-[var(--shadow-overlay)] [&_label]:mb-2 [&_label]:block [&_label]:text-xs [&_label]:font-medium [&_label]:text-muted [&_p]:text-danger max-[700px]:[.format-toolbar_&]:fixed max-[700px]:[.format-toolbar_&]:inset-x-2 max-[700px]:[.format-toolbar_&]:top-[150px] max-[700px]:[.format-toolbar_&]:w-auto"
      role="dialog"
      aria-label="编辑链接"
      onKeyDown={event => {
        if (event.key === 'Escape') {
          event.preventDefault();
          closeAndFocus();
        }
      }}
    >
      <form
        onSubmit={event => {
          event.preventDefault();
          applyLink();
        }}
      >
        <label htmlFor="editor-link-address">链接地址</label>
        <Input
          ref={inputRef}
          id="editor-link-address"
          type="text"
          inputMode="url"
          value={value}
          aria-invalid={error === null ? undefined : true}
          aria-describedby={error === null ? undefined : 'editor-link-error'}
          placeholder="https://example.com"
          onChange={event => {
            setValue(event.currentTarget.value);
            setError(null);
          }}
        />
        {error === null ? null : (
          <p id="editor-link-error" role="alert">
            {error}
          </p>
        )}
        <div className="link-popover-actions mt-4 flex flex-wrap justify-end gap-2">
          {activeHref(editor).length > 0 ? (
            <Button
              size="sm"
              type="button"
              variant="danger"
              className="link-popover-remove mr-auto"
              onClick={removeLink}
            >
              移除链接
            </Button>
          ) : null}
          <Button size="sm" type="button" onClick={closeAndFocus}>
            取消
          </Button>
          <Button size="sm" variant="primary" type="submit">
            应用链接
          </Button>
        </div>
      </form>
    </PopoverSurface>
  );
}
