import { Button } from '@dontskb/ui/kit/button';
import type { Editor } from '@tiptap/react';
import { ArrowDown, ArrowUp, GripVertical } from 'lucide-react';

export function MediaBlockActions({
  editor,
  getPos,
  label,
  mode = 'move',
}: {
  editor: Editor;
  getPos: () => number | undefined;
  label: string;
  mode?: 'drag' | 'move';
}) {
  const move = (direction: 'up' | 'down') => {
    const position = getPos();
    if (typeof position !== 'number' || !editor.isEditable || editor.view.composing) return;
    editor.chain().setNodeSelection(position).moveSelectedBlocks(direction).run();
  };
  return mode === 'drag' ? (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className="size-7 rounded-kb-menu-item p-0 text-kb-float-fg/80 hover:bg-kb-float-fg/12 hover:text-kb-float-fg pointer-coarse:size-11"
      draggable
      data-media-drag-handle
      aria-label={`拖动移动${label}`}
      title={`拖动移动${label}`}
    >
      <GripVertical size={18} aria-hidden="true" />
    </Button>
  ) : (
    <>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        aria-label={`${label}上移`}
        onPointerDown={event => {
          if (event.button === 0) event.preventDefault();
        }}
        onClick={() => move('up')}
      >
        <ArrowUp size={16} aria-hidden="true" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        aria-label={`${label}下移`}
        onPointerDown={event => {
          if (event.button === 0) event.preventDefault();
        }}
        onClick={() => move('down')}
      >
        <ArrowDown size={16} aria-hidden="true" />
      </Button>
    </>
  );
}
