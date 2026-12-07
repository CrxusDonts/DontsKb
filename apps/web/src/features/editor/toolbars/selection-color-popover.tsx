import { EDITOR_COLORS } from '@dontskb/editor';
import { isImeComposing } from '@dontskb/editor/browser/ime';
import { Button } from '@dontskb/ui/kit/button';
import { Popover, PopoverContent, PopoverTrigger } from '@dontskb/ui/kit/popover';
import { Tooltip } from '@dontskb/ui/kit/tooltip';
import type { Editor } from '@tiptap/react';
import { ChevronDown } from 'lucide-react';
import { restoreEditorFocusOnClose } from './restore-editor-focus';

export interface SelectionColorPopoverProps {
  editor: Editor;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  isComposing: () => boolean;
  textColor: string | null;
  highlight: boolean;
  highlightColor: string | null;
  buttonClassName: string;
  portalContainer?: HTMLElement | null | undefined;
  run: (command: () => unknown) => void;
}

export function SelectionColorPopover({
  editor,
  open,
  onOpenChange,
  isComposing,
  textColor,
  highlight,
  highlightColor,
  buttonClassName,
  portalContainer,
  run,
}: SelectionColorPopoverProps) {
  const hasColorStyle = textColor !== null || highlight;
  return (
    <Popover
      open={open}
      onOpenChange={next => {
        if (!next || !isComposing()) onOpenChange(next);
      }}
    >
      <Tooltip content="文字色与高亮">
        <PopoverTrigger asChild>
          <Button
            variant="ghost"
            size="sm"
            className={buttonClassName}
            aria-label="文字色与高亮"
            aria-pressed={hasColorStyle}
            onPointerDown={event => event.preventDefault()}
          >
            <span
              aria-hidden
              className="inline-flex size-4 items-center justify-center rounded-[4px] text-[12px] font-semibold leading-none"
              style={{
                color: textColor ?? undefined,
                backgroundColor: highlightColor ?? (highlight ? 'var(--kb-warning-tint)' : undefined),
              }}
            >
              A
            </span>
            <ChevronDown aria-hidden className="size-3 opacity-70" />
          </Button>
        </PopoverTrigger>
      </Tooltip>
      <PopoverContent
        aria-label="文字色与高亮"
        className="w-auto min-w-[214px] p-2.5"
        collisionPadding={8}
        portalContainer={portalContainer}
        data-selection-toolbar-overlay=""
        onOpenAutoFocus={event => event.preventDefault()}
        onFocusOutside={event => {
          if (editor.view.dom.contains(event.target as Node | null)) event.preventDefault();
        }}
        onCloseAutoFocus={event => restoreEditorFocusOnClose(event, editor, isComposing)}
        onKeyDownCapture={event => {
          if (isImeComposing(event) || isComposing()) event.stopPropagation();
        }}
      >
        <div className="grid gap-2.5">
          <div>
            <div className="mb-1.5 text-[11px] font-medium text-kb-fg-muted">文字颜色</div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label="默认文字色"
                aria-pressed={textColor === null}
                title="默认文字色"
                className={`grid size-6 cursor-pointer place-items-center rounded-full border text-[11px] font-semibold text-kb-fg transition-transform duration-(--kb-dur-fast) motion-safe:hover:scale-110 ${
                  textColor === null ? 'border-kb-amber ring-2 ring-kb-ring' : 'border-kb-hairline bg-kb-surface'
                }`}
                onMouseDown={event => event.preventDefault()}
                onPointerDown={event => event.preventDefault()}
                onClick={() => run(() => editor.chain().focus().unsetMark('textColor').run())}
              >
                A
              </button>
              {EDITOR_COLORS.map(color => {
                const active = textColor === color.text;
                return (
                  <button
                    key={color.name}
                    type="button"
                    aria-label={`文字色：${color.name}`}
                    aria-pressed={active}
                    title={`文字色：${color.name}`}
                    className={`grid size-6 cursor-pointer place-items-center rounded-full border text-[11px] font-semibold transition-transform duration-(--kb-dur-fast) motion-safe:hover:scale-110 ${
                      active ? 'border-kb-amber ring-2 ring-kb-ring' : 'border-kb-hairline bg-kb-surface'
                    }`}
                    style={{ color: color.text }}
                    onMouseDown={event => event.preventDefault()}
                    onPointerDown={event => event.preventDefault()}
                    onClick={() =>
                      run(() =>
                        active
                          ? editor.chain().focus().unsetMark('textColor').run()
                          : editor.chain().focus().setMark('textColor', { color: color.text }).run(),
                      )
                    }
                  >
                    A
                  </button>
                );
              })}
            </div>
          </div>
          <div>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-kb-fg-muted">背景高亮</span>
              <button
                type="button"
                aria-label="高亮"
                aria-pressed={highlight && highlightColor === null}
                className="cursor-pointer rounded-full px-2 py-0.5 text-[11px] text-kb-ink-2 transition-colors hover:bg-kb-well hover:text-kb-ink aria-pressed:bg-kb-well aria-pressed:text-kb-amber"
                onMouseDown={event => event.preventDefault()}
                onPointerDown={event => event.preventDefault()}
                onClick={() => run(() => editor.chain().focus().toggleHighlight().run())}
              >
                默认高亮
              </button>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label="无背景高亮"
                aria-pressed={!highlight}
                title="无背景高亮"
                className={`relative grid size-6 cursor-pointer place-items-center rounded-full border text-[10px] text-kb-fg-muted transition-transform duration-(--kb-dur-fast) motion-safe:hover:scale-110 ${
                  !highlight ? 'border-kb-amber ring-2 ring-kb-ring' : 'border-kb-hairline bg-kb-surface'
                }`}
                onMouseDown={event => event.preventDefault()}
                onPointerDown={event => event.preventDefault()}
                onClick={() => run(() => editor.chain().focus().unsetHighlight().run())}
              >
                <span aria-hidden className="h-px w-3.5 -rotate-45 bg-kb-fg-faint" />
              </button>
              {EDITOR_COLORS.map(color => {
                const active = highlightColor === color.background;
                return (
                  <button
                    key={color.name}
                    type="button"
                    aria-label={`高亮：${color.name}`}
                    aria-pressed={active}
                    title={`高亮：${color.name}`}
                    className={`size-6 cursor-pointer rounded-full border transition-transform duration-(--kb-dur-fast) motion-safe:hover:scale-110 ${
                      active ? 'border-kb-amber ring-2 ring-kb-ring' : 'border-black/10 dark:border-white/15'
                    }`}
                    style={{ backgroundColor: color.background }}
                    onMouseDown={event => event.preventDefault()}
                    onPointerDown={event => event.preventDefault()}
                    onClick={() =>
                      run(() =>
                        active
                          ? editor.chain().focus().unsetHighlight().run()
                          : editor.chain().focus().setHighlight({ color: color.background }).run(),
                      )
                    }
                  />
                );
              })}
            </div>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
