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
    <div
      className="link-popover"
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
        <input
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
        <div className="link-popover-actions">
          {activeHref(editor).length > 0 ? (
            <button type="button" className="link-popover-remove" onClick={removeLink}>
              移除链接
            </button>
          ) : null}
          <button type="button" onClick={closeAndFocus}>
            取消
          </button>
          <button type="submit">应用链接</button>
        </div>
      </form>
    </div>
  );
}
