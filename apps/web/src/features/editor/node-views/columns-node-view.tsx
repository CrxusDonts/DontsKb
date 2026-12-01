import { COLUMN_RATIO_PRESETS, Columns, validColumnRatios } from '@dontskb/editor';
import { Button as ToolbarButton } from '@dontskb/ui/kit/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dontskb/ui/kit/select';
import { closeHistory } from '@tiptap/pm/history';
import { NodeViewContent, type NodeViewProps, NodeViewWrapper, ReactNodeViewRenderer } from '@tiptap/react';
import { Columns2, Rows2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { isImeComposing } from '@dontskb/editor/browser/ime';
import { useEditorEditable } from '../editability-context';
import '../editor-content.css';

export function ColumnsNodeView({ node, editor, getPos }: NodeViewProps) {
  const editable = useEditorEditable(editor);
  const count = node.childCount as 2 | 3;
  const ratios: number[] = validColumnRatios(node.attrs.ratios, count)
    ? node.attrs.ratios
    : [...COLUMN_RATIO_PRESETS[count][0]];
  const [preview, setPreview] = useState<number[] | null>(null);
  const drag = useRef<{ index: number; x: number; width: number; ratios: number[]; next: number[] } | null>(null);
  const container = useRef<HTMLDivElement>(null);
  const commit = (next: number[]) => {
    const pos = getPos();
    if (typeof pos !== 'number' || !editor.isEditable || !validColumnRatios(next, count)) return;
    const current = editor.state.doc.nodeAt(pos);
    if (current?.type.name !== 'columns') return;
    editor.view.dispatch(
      closeHistory(editor.state.tr).setNodeMarkup(pos, undefined, { ...current.attrs, ratios: next }),
    );
    editor.view.dispatch(closeHistory(editor.state.tr));
  };
  const adjust = (values: number[], index: number, delta: number) => {
    const next = [...values];
    const change = Math.max(15 - values[index]!, Math.min(values[index + 1]! - 15, delta));
    next[index] = values[index]! + change;
    next[index + 1] = values[index + 1]! - change;
    return next;
  };
  const displayed = preview ?? ratios;
  return (
    <NodeViewWrapper className="columns-node group relative my-4 min-w-0" data-blockid={node.attrs.blockId}>
      {editable && (
        <div
          className={`flex flex-wrap items-center gap-2 pb-2.5 text-[13px] text-kb-fg-muted transition-opacity duration-150 motion-reduce:transition-none [@media(hover:none)]:opacity-100 ${preview ? 'opacity-100' : 'opacity-50 group-hover:opacity-100 group-focus-within:opacity-100'}`}
          contentEditable={false}
        >
          <span className="mr-auto inline-flex items-center gap-1.5 font-semibold max-[700px]:basis-full">
            <Columns2 size={16} aria-hidden="true" />
            {count === 2 ? '双列并排' : '三列并排'}
          </span>
          <div className="flex gap-1" aria-label="常用分栏比例">
            {(count === 2
              ? [
                  [50, 50],
                  [60, 40],
                ]
              : COLUMN_RATIO_PRESETS[3]
            ).map(value => (
              <ToolbarButton
                variant="ghost"
                size="sm"
                key={value.join(':')}
                type="button"
                aria-label={`分栏 ${value.join(' : ')}`}
                className="rounded-kb-menu-item border border-transparent aria-pressed:bg-kb-surface aria-pressed:text-kb-fg aria-pressed:shadow-kb-card"
                aria-pressed={value.join(':') === ratios.join(':')}
                onClick={() => commit([...value])}
              >
                {value.join(' / ')}
              </ToolbarButton>
            ))}
          </div>
          <Select value={ratios.join(':')} onValueChange={value => commit(value.split(':').map(Number))}>
            <SelectTrigger
              size="sm"
              onKeyDownCapture={event => {
                if (isImeComposing(event)) {
                  event.preventDefault();
                  event.stopPropagation();
                }
              }}
              aria-label="分栏比例"
              className="h-7 border-transparent bg-transparent px-2 text-[12px] tabular-nums"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ratios.join(':')}>{ratios.map(n => Math.round(n)).join(' : ')}</SelectItem>
              {COLUMN_RATIO_PRESETS[count]
                .filter(value => value.join(':') !== ratios.join(':'))
                .map(value => (
                  <SelectItem key={value.join(':')} value={value.join(':')}>
                    {value.join(' : ')}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
          <ToolbarButton
            variant="ghost"
            size="sm"
            className="text-kb-fg-muted"
            type="button"
            aria-label="取消分栏"
            title="恢复为单列，保留全部内容"
            onClick={() => {
              const pos = getPos();
              if (typeof pos !== 'number') return;
              let firstTextPosition: number | undefined;
              node.descendants((child, offset) => {
                if (firstTextPosition !== undefined) return false;
                if (child.isTextblock) {
                  firstTextPosition = pos + offset + 1;
                  return false;
                }
                return true;
              });
              if (firstTextPosition !== undefined)
                editor
                  .chain()
                  .focus()
                  .setTextSelection(firstTextPosition + 1)
                  .unsetColumns()
                  .run();
            }}
          >
            <Rows2 size={16} aria-hidden="true" />
            <span>取消分栏</span>
          </ToolbarButton>
        </div>
      )}
      <div ref={container} className="columns-layout relative min-w-0">
        <NodeViewContent
          className="columns-content"
          style={{ gridTemplateColumns: displayed.map(n => `minmax(0, ${n}fr)`).join(' ') }}
        />
        {editable &&
          displayed.slice(0, -1).map((_, index) => (
            <div
              key={index}
              className="column-divider group/divider absolute inset-y-1 flex w-4 -translate-x-1/2 cursor-col-resize touch-none items-center justify-center rounded-sm text-kb-primary transition-colors duration-(--kb-dur-fast) hover:bg-kb-primary/10 focus-visible:bg-kb-primary/12 focus-visible:outline-1 focus-visible:outline-kb-primary max-[700px]:hidden after:block after:h-7 after:w-[3px] after:rounded-full after:bg-kb-control/80 after:opacity-0 after:transition-[opacity,height,background-color] after:duration-150 group-hover:after:opacity-100 group-focus-within:after:opacity-100 hover:after:h-11 hover:after:bg-kb-primary focus-visible:after:h-11 focus-visible:after:bg-kb-primary focus-visible:after:opacity-100"
              contentEditable={false}
              role="separator"
              tabIndex={0}
              aria-label={`调整第 ${index + 1} 列宽度`}
              aria-orientation="vertical"
              aria-valuemin={15}
              aria-valuemax={ratios[index]! + ratios[index + 1]! - 15}
              aria-valuenow={Math.round(displayed[index]!)}
              style={{ left: `${displayed.slice(0, index + 1).reduce((a, b) => a + b, 0)}%` }}
              onPointerDown={event => {
                event.preventDefault();
                event.currentTarget.focus();
                event.currentTarget.setPointerCapture(event.pointerId);
                drag.current = {
                  index,
                  x: event.clientX,
                  width: container.current?.getBoundingClientRect().width ?? 1,
                  ratios: [...ratios],
                  next: [...ratios],
                };
              }}
              onPointerMove={event => {
                const current = drag.current;
                if (!current || current.index !== index) return;
                current.next = adjust(
                  current.ratios,
                  index,
                  Math.round(((event.clientX - current.x) / current.width) * 100),
                );
                setPreview(current.next);
              }}
              onPointerUp={() => {
                const current = drag.current;
                drag.current = null;
                setPreview(null);
                if (current && current.next.some((n, i) => n !== current.ratios[i])) commit(current.next);
              }}
              onPointerCancel={() => {
                drag.current = null;
                setPreview(null);
              }}
              onLostPointerCapture={() => {
                drag.current = null;
                setPreview(null);
              }}
              onKeyDown={event => {
                if (event.key === 'Escape') {
                  event.preventDefault();
                  event.stopPropagation();
                  drag.current = null;
                  setPreview(null);
                } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                  event.preventDefault();
                  commit(adjust(ratios, index, event.key === 'ArrowLeft' ? -5 : 5));
                }
              }}
            >
              {preview && drag.current?.index === index ? (
                <output className="pointer-events-none absolute -top-7 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-kb-menu-item border border-kb-line-strong/40 bg-kb-float-bg px-2 py-0.5 font-kb-mono text-[11px] font-medium tabular-nums text-kb-float-fg shadow-kb-overlay">
                  {preview.map(value => Math.round(value)).join(' : ')}
                </output>
              ) : null}
            </div>
          ))}
      </div>
    </NodeViewWrapper>
  );
}
export const createColumnsNodeViewExtension = () =>
  Columns.extend({
    addNodeView() {
      return ReactNodeViewRenderer(ColumnsNodeView);
    },
  });
