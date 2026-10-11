import { ArrowDownIcon, ArrowUpIcon, DotsSixVerticalIcon } from '@phosphor-icons/react';
import type { Editor } from '@tiptap/react';
import { Button } from '../../ui/button';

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
      size="icon"
      className="size-7 p-0 pointer-coarse:size-11"
      draggable
      data-media-drag-handle
      aria-label={`拖动移动${label}`}
      title={`拖动移动${label}`}
    >
      <DotsSixVerticalIcon size={18} aria-hidden="true" />
    </Button>
  ) : (
    <>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={`${label}上移`}
        onPointerDown={event => {
          if (event.button === 0) event.preventDefault();
        }}
        onClick={() => move('up')}
      >
        <ArrowUpIcon size={16} aria-hidden="true" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={`${label}下移`}
        onPointerDown={event => {
          if (event.button === 0) event.preventDefault();
        }}
        onClick={() => move('down')}
      >
        <ArrowDownIcon size={16} aria-hidden="true" />
      </Button>
    </>
  );
}
