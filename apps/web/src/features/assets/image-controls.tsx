import { autoUpdate, computePosition, flip, offset, shift, size } from '@floating-ui/dom';
import { SlidersHorizontalIcon } from '@phosphor-icons/react';
import type { Editor } from '@tiptap/react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Button } from '../../ui/button';
import { Input } from '../../ui/input';
import { Select } from '../../ui/select';
import { MediaBlockActions } from './media-block-actions';
import { MediaResizeHandle } from './media-resize-handle';
import './image-controls.css';

export function clampImageWidth(value: number) {
  return Math.max(20, Math.min(100, Math.round(value)));
}

type Alignment = 'left' | 'center' | 'right';
type Props = {
  width: number;
  alignment: Alignment;
  editable: boolean;
  onChange: (attrs: { widthPercent?: number; alignment?: Alignment; height?: number }) => void;
  children: ReactNode | ((height: number | undefined) => ReactNode);
  height?: number;
  gestureKey?: string;
  editor?: Editor;
  getPos?: () => number | undefined;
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
  height,
  editor,
  getPos,
  gestureKey,
}: Props) {
  const settings = useRef<HTMLDetailsElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  useEffect(() => {
    const anchor = settings.current?.querySelector('summary');
    const floating = panel.current;
    if (!settingsOpen || !anchor || !floating) return;
    const boundary = settings.current?.closest<HTMLElement>('.workspace-main');
    const limits = { padding: 8, ...(boundary ? { boundary } : {}) };
    let active = true;
    const cleanup = autoUpdate(anchor, floating, () => {
      void computePosition(anchor, floating, {
        placement: 'bottom-end',
        middleware: [
          offset(8),
          flip(limits),
          shift({ ...limits, crossAxis: true }),
          size({
            ...limits,
            apply({ availableWidth, availableHeight, elements }) {
              Object.assign(elements.floating.style, {
                maxWidth: `${Math.max(0, availableWidth)}px`,
                maxHeight: `${Math.max(0, availableHeight)}px`,
              });
            },
          }),
        ],
      }).then(({ x, y }) => {
        if (active) Object.assign(floating.style, { left: `${x}px`, top: `${y}px`, right: 'auto' });
      });
    });
    return () => {
      active = false;
      cleanup();
    };
  }, [settingsOpen, editable]);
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
  const [preview, setPreview] = useState<number | null>(null);
  const [heightPreview, setHeightPreview] = useState<number | null>(null);
  const [heightDraft, setHeightDraft] = useState(String(height ?? ''));
  useEffect(() => setHeightDraft(String(height ?? '')), [height, gestureKey, editable]);
  useEffect(() => {
    if (!editable) {
      setPreview(null);
      setHeightPreview(null);
      setSettingsOpen(false);
    }
  }, [editable]);
  useEffect(() => {
    setPreview(null);
    setHeightPreview(null);
  }, [gestureKey]);
  const shown = preview ?? width;
  const shownHeight = heightPreview ?? height;
  const widthScale = (edge: 'corner' | 'left' | 'right') => {
    const available = container.current?.getBoundingClientRect().width ?? 0;
    const side = edge === 'left' || (edge === 'corner' && alignment === 'right') ? -1 : 1;
    return available ? (100 / available) * side * (alignment === 'center' ? 2 : 1) : 0;
  };
  return (
    <div
      ref={container}
      className="image-presentation relative w-full min-w-0 font-sans"
      data-alignment={alignment}
      contentEditable={false}
    >
      <div
        className={`image-presentation-frame relative max-w-full min-w-0 ${alignment === 'center' ? 'mx-auto' : alignment === 'right' ? 'ml-auto' : ''}`}
        style={{ width: `${shown}%` }}
      >
        {typeof children === 'function' ? children(shownHeight) : children}
        {(preview !== null || heightPreview !== null) && (
          <output className="media-size-feedback pointer-events-none absolute bottom-2 right-4 rounded-md border border-solid border-subtle bg-raised px-2 py-1 text-xs text-foreground shadow-[var(--shadow-float)]">
            {shown}%{height !== undefined ? ` · ${shownHeight}px` : ''}
          </output>
        )}
        {editable && (
          <>
            {(
              [
                'corner',
                ...(alignment !== 'left' ? ['left' as const] : []),
                ...(alignment !== 'right' ? ['right' as const] : []),
              ] as const
            ).map(edge => (
              <MediaResizeHandle
                key={edge}
                gestureKey={`${gestureKey ?? label}:${alignment}`}
                label={
                  edge === 'corner' ? `拖动调整${label}宽度` : `拖动${label}${edge === 'left' ? '左' : '右'}边调整宽度`
                }
                edge={edge}
                value={width}
                scale={() => widthScale(edge)}
                clamp={clampImageWidth}
                onPreview={setPreview}
                onCommit={value => onChange({ widthPercent: value })}
              />
            ))}
            {height !== undefined && (
              <MediaResizeHandle
                label={`拖动调整${label}高度`}
                gestureKey={gestureKey ?? label}
                edge="bottom"
                value={height}
                scale={() => 1}
                clamp={value => Math.max(280, Math.min(960, Math.round(value)))}
                onPreview={setHeightPreview}
                onCommit={value => onChange({ height: value })}
              />
            )}
          </>
        )}
      </div>
      {editable && (
        <div className="image-presentation-tools" role="group" aria-label={`${label}快捷排版`}>
          {editor && getPos && <MediaBlockActions editor={editor} getPos={getPos} label={label} mode="drag" />}
          <details
            ref={settings}
            className="image-presentation-controls relative text-sm text-muted"
            onToggle={event => setSettingsOpen(event.currentTarget.open)}
            onKeyDown={event => {
              if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                event.currentTarget.open = false;
                event.currentTarget.querySelector('summary')?.focus();
              }
            }}
          >
            <summary aria-label={`${label}设置`} title={`${label}设置`} className="image-settings-trigger">
              <SlidersHorizontalIcon size={16} aria-hidden="true" />
            </summary>
            <div
              ref={panel}
              className="image-settings-panel absolute right-0 top-[calc(100%+8px)] z-28 box-border flex w-[min(320px,calc(100vw-16px))] flex-wrap items-center gap-2 overflow-auto rounded-xl border border-solid border-subtle bg-raised p-4 shadow-[var(--shadow-float)]"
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
              {height !== undefined && (
                <label className="flex w-full items-center gap-2 text-sm">
                  高度
                  <Input
                    aria-label={`${label}高度`}
                    className="ml-auto w-24"
                    type="number"
                    min={280}
                    max={960}
                    step={20}
                    value={heightDraft}
                    onChange={event => setHeightDraft(event.currentTarget.value)}
                    onBlur={event => {
                      const value = event.currentTarget.valueAsNumber;
                      const next = Number.isFinite(value) ? Math.max(280, Math.min(960, Math.round(value))) : height;
                      setHeightDraft(String(next));
                      if (next !== height) onChange({ height: next });
                    }}
                    onKeyDown={event => {
                      if (event.key === 'Enter') event.currentTarget.blur();
                      if (event.key === 'Escape') {
                        event.currentTarget.value = String(height);
                        setHeightDraft(String(height));
                      }
                    }}
                  />
                  px
                </label>
              )}
              {editor && getPos && (
                <div className="mt-2 flex w-full items-center gap-2 border-t border-solid border-subtle pt-2">
                  <span className="mr-auto">移动块</span>
                  <MediaBlockActions editor={editor} getPos={getPos} label={label} />
                </div>
              )}
              {actions}
            </div>
          </details>
        </div>
      )}
    </div>
  );
}
