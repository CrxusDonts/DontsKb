import { Button } from '@dontskb/ui/kit/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@dontskb/ui/kit/dropdown-menu';
import { Tooltip } from '@dontskb/ui/kit/tooltip';
import { type Editor, useEditorState } from '@tiptap/react';
import { AlignCenter, AlignLeft, AlignRight, Ellipsis, Eraser } from 'lucide-react';
import { useState } from 'react';
import { isImeComposing } from '@dontskb/editor/browser/ime';
import { restoreEditorFocusOnClose } from './restore-editor-focus';

export function SelectionToolbarMore({
  editor,
  isComposing,
  onOpenChange,
}: {
  editor: Editor;
  isComposing: () => boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  useEditorState({ editor, selector: ({ editor: current }) => current.state });
  const changeOpen = (next: boolean) => {
    if (next && isComposing()) return;
    setOpen(next);
    onOpenChange(next);
  };
  const run = (command: () => unknown) => {
    if (editor.isEditable && !editor.isDestroyed && !isComposing()) command();
  };
  const item = (label: string, action: () => unknown, active = false, icon?: React.ReactNode) => (
    <DropdownMenuItem
      key={label}
      aria-label={label}
      className={active ? 'bg-kb-tint text-kb-tint-fg' : undefined}
      onSelect={() => run(action)}
    >
      {icon}
      {label}
    </DropdownMenuItem>
  );
  return (
    <DropdownMenu modal={false} open={open} onOpenChange={changeOpen}>
      <Tooltip content="更多格式">
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="sm"
            className="h-7 min-w-7 rounded-kb-menu-item px-1.5 text-[12.5px] text-kb-float-fg/80 hover:bg-kb-float-fg/12 hover:text-kb-float-fg pointer-coarse:min-w-11"
            aria-label="更多格式"
            // A tall, flipped menu can cover this button; open after the pointer is released.
            onPointerDown={event => event.preventDefault()}
            onClick={() => changeOpen(!open)}
          >
            <Ellipsis aria-hidden />
          </Button>
        </DropdownMenuTrigger>
      </Tooltip>
      <DropdownMenuContent
        aria-label="更多格式"
        className="w-44 max-w-[calc(100vw-1rem)]"
        collisionPadding={8}
        onCloseAutoFocus={event => restoreEditorFocusOnClose(event, editor, isComposing)}
        onKeyDownCapture={event => {
          if (isImeComposing(event) || isComposing()) event.stopPropagation();
        }}
      >
        {item(
          '左对齐',
          () => editor.chain().focus().setTextAlign('left').run(),
          editor.isActive({ textAlign: 'left' }),
          <AlignLeft aria-hidden />,
        )}
        {item(
          '居中对齐',
          () => editor.chain().focus().setTextAlign('center').run(),
          editor.isActive({ textAlign: 'center' }),
          <AlignCenter aria-hidden />,
        )}
        {item(
          '右对齐',
          () => editor.chain().focus().setTextAlign('right').run(),
          editor.isActive({ textAlign: 'right' }),
          <AlignRight aria-hidden />,
        )}
        <DropdownMenuSeparator />
        {item('清除文字格式', () => editor.chain().focus().unsetAllMarks().run(), false, <Eraser aria-hidden />)}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
