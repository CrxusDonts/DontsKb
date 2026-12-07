import { normalizeSafeLink } from '@dontskb/editor';
import { isImeComposing } from '@dontskb/editor/browser/ime';
import { Button } from '@dontskb/ui/kit/button';
import { Input } from '@dontskb/ui/kit/input';
import { Popover, PopoverContent, PopoverTrigger } from '@dontskb/ui/kit/popover';
import { Tooltip } from '@dontskb/ui/kit/tooltip';
import type { Editor } from '@tiptap/react';
import { type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import { restoreEditorFocusOnClose } from './restore-editor-focus';

interface LinkPopoverProps {
  editor: Editor;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children?: ReactNode;
  isComposing?: () => boolean;
  portalContainer?: HTMLElement | null | undefined;
}

type SelectionBookmark = ReturnType<Editor['state']['selection']['getBookmark']>;

function activeHref(editor: Editor): string {
  const href = editor.getAttributes('link').href;
  return typeof href === 'string' ? href : '';
}

export function LinkPopover({
  editor,
  open,
  onOpenChange,
  children,
  isComposing = () => false,
  portalContainer,
}: LinkPopoverProps) {
  const inputComposing = useRef(false);
  const composing = () => inputComposing.current || isComposing();
  const inputRef = useRef<HTMLInputElement>(null);
  const bookmarkRef = useRef<SelectionBookmark | null>(null);
  const [value, setValue] = useState(() => activeHref(editor));
  const [error, setError] = useState<string | null>(null);

  useLayoutEffect(() => {
    if (!open) return undefined;

    bookmarkRef.current = editor.state.selection.getBookmark();
    setValue(activeHref(editor));
    setError(null);
    inputRef.current?.focus({ preventScroll: true });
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
    if (composing()) return;
    restoreSelection();
    editor.view.focus();
    onOpenChange(false);
  };

  const applyLink = () => {
    if (!editor.isEditable || composing()) return;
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
    if (!editor.isEditable || composing()) return;
    if (restoreSelection()) {
      editor.chain().focus().unsetLink().run();
      editor.view.focus();
    } else {
      editor.view.focus();
    }
    onOpenChange(false);
  };

  return (
    <Popover
      open={open}
      onOpenChange={next => {
        if (!composing()) onOpenChange(next);
      }}
    >
      {children ? (
        <Tooltip content={activeHref(editor) ? '编辑链接' : '添加链接'}>
          <PopoverTrigger asChild>{children}</PopoverTrigger>
        </Tooltip>
      ) : null}
      <PopoverContent
        className="w-80 p-4 [&_label]:mb-2 [&_label]:block [&_label]:text-xs [&_label]:font-medium [&_label]:text-kb-fg-muted [&_p]:text-kb-danger"
        aria-label="编辑链接"
        collisionPadding={8}
        portalContainer={portalContainer}
        data-selection-toolbar-overlay=""
        onOpenAutoFocus={event => {
          event.preventDefault();
          inputRef.current?.focus({ preventScroll: true });
          inputRef.current?.select();
        }}
        onCloseAutoFocus={event => restoreEditorFocusOnClose(event, editor, isComposing)}
        onEscapeKeyDown={event => {
          if (isImeComposing(event) || composing()) {
            event.preventDefault();
            return;
          }
          event.preventDefault();
          closeAndFocus();
        }}
        onKeyDownCapture={event => {
          if (isImeComposing(event) || composing()) event.stopPropagation();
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
            onCompositionStart={() => {
              inputComposing.current = true;
            }}
            onCompositionEnd={() => {
              inputComposing.current = false;
            }}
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
      </PopoverContent>
    </Popover>
  );
}
