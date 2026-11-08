import { EDITOR_COLORS } from '@dontskb/editor';
import { Button } from '@dontskb/ui/kit/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@dontskb/ui/kit/dropdown-menu';
import { Tooltip } from '@dontskb/ui/kit/tooltip';
import { type Editor, useEditorState } from '@tiptap/react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Code,
  Ellipsis,
  Eraser,
  Highlighter,
  Strikethrough,
  Underline,
} from 'lucide-react';
import { useState } from 'react';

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
    <DropdownMenu
      modal={false}
      open={open}
      onOpenChange={changeOpen}
    >
      <Tooltip content="更多格式">
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="sm"
            className="h-7 min-w-7 rounded-[7px] px-1.5 text-[12.5px] text-kb-fg-muted pointer-coarse:min-w-11"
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
        className="w-56 max-w-[calc(100vw-1rem)]"
        collisionPadding={8}
        onCloseAutoFocus={event => {
          event.preventDefault();
          if (!editor.isDestroyed && !isComposing()) editor.view.focus();
        }}
        onKeyDownCapture={event => {
          if (event.nativeEvent.isComposing || event.keyCode === 229 || isComposing()) event.stopPropagation();
        }}
      >
        {item(
          '下划线',
          () => editor.chain().focus().toggleUnderline().run(),
          editor.isActive('underline'),
          <Underline aria-hidden />,
        )}
        {item(
          '删除线',
          () => editor.chain().focus().toggleStrike().run(),
          editor.isActive('strike'),
          <Strikethrough aria-hidden />,
        )}
        {item(
          '行内代码',
          () => editor.chain().focus().toggleCode().run(),
          editor.isActive('code'),
          <Code aria-hidden />,
        )}
        {item(
          '高亮',
          () => editor.chain().focus().toggleHighlight().run(),
          editor.isActive('highlight'),
          <Highlighter aria-hidden />,
        )}
        {item('清除文字格式', () => editor.chain().focus().unsetAllMarks().run(), false, <Eraser aria-hidden />)}
        <DropdownMenuSeparator />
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
        <DropdownMenuLabel>文字颜色</DropdownMenuLabel>
        {item('默认文字色', () => editor.chain().focus().unsetMark('textColor').run())}
        <div className="grid grid-cols-3">
          {EDITOR_COLORS.map(color =>
            item(
              `文字色：${color.name}`,
              () => editor.chain().focus().setMark('textColor', { color: color.text }).run(),
              editor.isActive('textColor', { color: color.text }),
              <span aria-hidden style={{ color: color.text }}>
                A
              </span>,
            ),
          )}
        </div>
        <DropdownMenuLabel>背景高亮</DropdownMenuLabel>
        {item('无背景高亮', () => editor.chain().focus().unsetHighlight().run())}
        <div className="grid grid-cols-3">
          {EDITOR_COLORS.map(color =>
            item(
              `高亮：${color.name}`,
              () => editor.chain().focus().setHighlight({ color: color.background }).run(),
              editor.isActive('highlight', { color: color.background }),
              <span aria-hidden style={{ backgroundColor: color.background }} className="rounded px-1 text-kb-fg">
                A
              </span>,
            ),
          )}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
