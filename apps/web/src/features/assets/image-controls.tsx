import {
  AlignCenterHorizontalIcon,
  AlignLeftIcon,
  AlignRightIcon,
  ArrowsOutLineHorizontalIcon,
  SlidersHorizontalIcon,
} from '@phosphor-icons/react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Button } from '../../ui/button';
import { Input } from '../../ui/input';
import { Select } from '../../ui/select';
import { ToolbarButton } from '../../ui/toolbar-button';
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
    <div ref={container} className="image-presentation w-full min-w-0" data-alignment={alignment}>
      {editable && (
        <div className="image-presentation-quick" role="group" aria-label={`${label}快捷排版`}>
          {(
            [
              { value: 'left', label: '左对齐', icon: AlignLeftIcon },
              { value: 'center', label: '居中', icon: AlignCenterHorizontalIcon },
              { value: 'right', label: '右对齐', icon: AlignRightIcon },
            ] as const
          ).map(item => (
            <Button
              key={item.value}
              type="button"
              variant="ghost"
              size="icon"
              aria-label={`${label}${item.label}`}
              aria-pressed={alignment === item.value}
              onClick={() => onChange({ alignment: item.value })}
            >
              <item.icon size={16} aria-hidden="true" />
            </Button>
          ))}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`${label}全宽`}
            aria-pressed={width === 100}
            onClick={() => onChange({ widthPercent: 100 })}
          >
            <ArrowsOutLineHorizontalIcon size={16} aria-hidden="true" />
          </Button>
          <span>{shown}%</span>
        </div>
      )}
      <div
        className={`image-presentation-frame relative max-w-full min-w-0 ${alignment === 'center' ? 'mx-auto' : alignment === 'right' ? 'ml-auto' : ''}`}
        style={{ width: `${shown}%` }}
      >
        {children}
        {preview !== null && (
          <output className="media-size-feedback pointer-events-none absolute bottom-2 right-4 rounded-md border border-solid border-subtle bg-raised px-2 py-1 text-xs text-foreground shadow-[var(--shadow-float)]">
            {shown}%
          </output>
        )}
        {editable && (
          <ToolbarButton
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
          className="image-presentation-controls relative mt-3 w-fit max-w-full text-sm text-muted"
          onKeyDown={event => {
            if (event.key === 'Escape') {
              event.preventDefault();
              event.stopPropagation();
              event.currentTarget.open = false;
              event.currentTarget.querySelector('summary')?.focus();
            }
          }}
        >
          <summary className="flex min-h-9 cursor-pointer list-none items-center gap-2 rounded-lg border border-solid border-subtle bg-raised px-3 py-2 text-xs font-medium text-muted transition-colors hover:bg-hover pointer-coarse:min-h-11 [&::-webkit-details-marker]:hidden">
            <SlidersHorizontalIcon size={16} aria-hidden="true" />
            {label}设置
          </summary>
          <div
            className="absolute left-0 top-[calc(100%+8px)] z-28 box-border flex w-[min(320px,calc(100vw-64px))] flex-wrap items-center gap-2 rounded-xl border border-solid border-subtle bg-raised p-4 shadow-[var(--shadow-float)]"
            role="group"
            aria-label={`${label}尺寸与对齐`}
          >
            <label className="flex w-full items-center gap-2 text-sm">
              宽度{' '}
              <Input
                className="ml-auto w-20 text-base sm:text-sm"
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
              <Button
                type="button"
                size="sm"
                className="min-w-0 flex-1 aria-pressed:border-transparent aria-pressed:bg-accent-soft aria-pressed:text-accent"
                key={value}
                aria-pressed={width === value}
                onClick={() => onChange({ widthPercent: value })}
              >
                {value}%
              </Button>
            ))}
            <label className="mt-2 flex w-full items-center gap-2 text-sm">
              对齐{' '}
              <Select
                size="sm"
                className="ml-auto min-w-0 flex-1"
                aria-label={`${label}对齐`}
                value={alignment}
                onValueChange={value => onChange({ alignment: value as Alignment })}
              >
                <option value="left">左对齐</option>
                <option value="center">居中</option>
                <option value="right">右对齐</option>
              </Select>
            </label>
            {actions}
          </div>
        </details>
      )}
    </div>
  );
}
