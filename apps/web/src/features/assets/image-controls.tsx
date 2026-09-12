import { BrandSelect } from '../../ui/brand-select';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import './image-controls.css';

export function clampImageWidth(value: number) {
  return Math.max(20, Math.min(100, Math.round(value)));
}

type Alignment = 'left' | 'center' | 'right';
type Props = {
  width: number;
  alignment: Alignment;
  editable: boolean;
  onChange: (attrs: { widthPercent?: number; alignment?: Alignment }) => void;
  children: ReactNode;
  actions?: ReactNode;
  label?: string;
};

export function ImagePresentationFrame({
  width,
  alignment,
  editable,
  onChange,
  children,
  actions,
  label = '图片',
}: Props) {
  const settings = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const closeOutside = (event: PointerEvent) => {
      const target = event.target;
      if (
        !settings.current?.open ||
        !(target instanceof Element) ||
        settings.current.contains(target) ||
        target.closest('.brand-select-content')
      )
        return;
      settings.current.open = false;
    };
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, []);
  const container = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; x: number; width: number; available: number; latest: number } | null>(null);
  const [preview, setPreview] = useState<number | null>(null);
  const shown = preview ?? width;
  const cancel = () => {
    drag.current = null;
    setPreview(null);
  };
  return (
    <div ref={container} className="image-presentation" data-alignment={alignment}>
      <div className="image-presentation-frame" style={{ width: `${shown}%` }}>
        {children}
        {preview !== null && <output className="media-size-feedback">{shown}%</output>}
        {editable && (
          <button
            type="button"
            className="image-resize-handle"
            aria-label="拖动调整图片宽度"
            onClick={event => {
              event.preventDefault();
              event.stopPropagation();
            }}
            onPointerDown={event => {
              if (event.button !== 0) return;
              event.preventDefault();
              event.stopPropagation();
              event.currentTarget.focus();
              const available = container.current?.getBoundingClientRect().width ?? 0;
              if (!available) return;
              drag.current = { id: event.pointerId, x: event.clientX, width, available, latest: width };
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerMove={event => {
              const current = drag.current;
              if (!current || current.id !== event.pointerId) return;
              const factor = alignment === 'right' ? -1 : alignment === 'center' ? 2 : 1;
              current.latest = clampImageWidth(
                current.width + ((factor * (event.clientX - current.x)) / current.available) * 100,
              );
              setPreview(current.latest);
            }}
            onPointerUp={event => {
              const current = drag.current;
              if (!current || current.id !== event.pointerId) return;
              cancel();
              if (event.currentTarget.hasPointerCapture(event.pointerId))
                event.currentTarget.releasePointerCapture(event.pointerId);
              if (current.latest !== width) onChange({ widthPercent: current.latest });
            }}
            onPointerCancel={cancel}
            onLostPointerCapture={cancel}
            onKeyDown={event => {
              if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                cancel();
              }
              if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                event.preventDefault();
                event.stopPropagation();
                onChange({ widthPercent: clampImageWidth(width + (event.key === 'ArrowRight' ? 5 : -5)) });
              }
            }}
          />
        )}
      </div>
      {editable && (
        <details
          ref={settings}
          className="image-presentation-controls"
          onKeyDown={event => {
            if (event.key === 'Escape') {
              event.preventDefault();
              event.stopPropagation();
              event.currentTarget.open = false;
              event.currentTarget.querySelector('summary')?.focus();
            }
          }}
        >
          <summary>{label}设置</summary>
          <div className="state-switch" role="group" aria-label={`${label}尺寸与对齐`}>
            <label>
              宽度{' '}
              <input
                aria-label={`${label}宽度百分比`}
                type="number"
                min={20}
                max={100}
                step={5}
                value={shown}
                onChange={event => {
                  const value = event.currentTarget.valueAsNumber;
                  if (Number.isFinite(value)) onChange({ widthPercent: clampImageWidth(value) });
                }}
              />
              %
            </label>
            {[25, 50, 75, 100].map(value => (
              <button
                type="button"
                className="state-switch-option"
                key={value}
                aria-pressed={width === value}
                onClick={() => onChange({ widthPercent: value })}
              >
                {value}%
              </button>
            ))}
            <label>
              对齐{' '}
              <BrandSelect
                aria-label={`${label}对齐`}
                value={alignment}
                onValueChange={value => onChange({ alignment: value as Alignment })}
              >
                <option value="left">左对齐</option>
                <option value="center">居中</option>
                <option value="right">右对齐</option>
              </BrandSelect>
            </label>
            {actions}
          </div>
        </details>
      )}
    </div>
  );
}
