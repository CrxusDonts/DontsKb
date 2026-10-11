import { COLUMN_RATIO_PRESETS, Columns, validColumnRatios } from '@dontskb/editor';
import { ColumnsIcon, RowsIcon } from '@phosphor-icons/react';
import { closeHistory } from '@tiptap/pm/history';
import { NodeViewContent, type NodeViewProps, NodeViewWrapper, ReactNodeViewRenderer } from '@tiptap/react';
import { useRef, useState } from 'react';
import { Select } from '../../ui/select';
import { ToolbarButton } from '../../ui/toolbar-button';
import { useEditorEditable } from './editability-context';
import './columns-node-view.css';
import './structure-fidelity.css';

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
    <NodeViewWrapper className="columns-node" data-blockid={node.attrs.blockId}>
      {editable && (
        <div className="columns-controls" contentEditable={false}>
          <span className="columns-label">
            <ColumnsIcon size={16} aria-hidden="true" />
            {count === 2 ? '双列并排' : '三列并排'}
          </span>
          <div className="columns-presets" aria-label="常用分栏比例">
            {(count === 2
              ? [
                  [50, 50],
                  [60, 40],
                ]
              : COLUMN_RATIO_PRESETS[3]
            ).map(value => (
              <ToolbarButton
                key={value.join(':')}
                type="button"
                aria-label={`分栏 ${value.join(' : ')}`}
                aria-pressed={value.join(':') === ratios.join(':')}
                onClick={() => commit([...value])}
              >
                {value.join(' / ')}
              </ToolbarButton>
            ))}
          </div>
          <Select
            size="sm"
            aria-label="分栏比例"
            value={ratios.join(':')}
            onValueChange={value => commit(value.split(':').map(Number))}
          >
            <option value={ratios.join(':')}>{ratios.map(n => Math.round(n)).join(' : ')}</option>
            {COLUMN_RATIO_PRESETS[count]
              .filter(value => value.join(':') !== ratios.join(':'))
              .map(value => (
                <option key={value.join(':')} value={value.join(':')}>
                  {value.join(' : ')}
                </option>
              ))}
          </Select>
          <ToolbarButton
            className="columns-unwrap"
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
            <RowsIcon size={16} aria-hidden="true" />
            <span>取消分栏</span>
          </ToolbarButton>
        </div>
      )}
      <div ref={container} className="columns-layout">
        <NodeViewContent
          className="columns-content"
          style={{ gridTemplateColumns: displayed.map(n => `minmax(0, ${n}fr)`).join(' ') }}
        />
        {editable &&
          displayed.slice(0, -1).map((_, index) => (
            <div
              key={index}
              className="column-divider"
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
            />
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
