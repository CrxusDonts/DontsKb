import { Button } from '@dontskb/ui/kit/button';
import { Input } from '@dontskb/ui/kit/input';
import { Popover, PopoverContent, PopoverTrigger } from '@dontskb/ui/kit/popover';
import { Segmented } from '@dontskb/ui/kit/segmented';
import type { Editor } from '@tiptap/react';
import { Settings2 } from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { isImeComposing } from '@dontskb/editor/browser/ime';
import { BlockResizeCorner } from './block-resize-corner';
import { MediaBlockActions } from './media-block-actions';
import { MediaResizeHandle } from './media-resize-handle';
import '../editor/editor-content.css';

export function clampImageWidth(value: number) {
  return Math.max(20, Math.min(100, Math.round(value)));
}

type Alignment = 'left' | 'center' | 'right';
export type BlockLayoutPatch = { widthPercent?: number; alignment?: Alignment; blockHeight?: number | null };
const clampBlockHeight = (value: number) => Math.max(160, Math.min(1600, Math.round(value)));
type Props = {
  width: number;
  alignment: Alignment;
  editable: boolean;
  onChange: (attrs: BlockLayoutPatch) => void;
  children: ReactNode | ((height: number | undefined) => ReactNode);
  height?: number | null | undefined;
  allowEditing?: boolean;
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
  allowEditing = false,
}: Props) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const [preview, setPreview] = useState<number | null>(null);
  const [heightPreview, setHeightPreview] = useState<number | null>(null);
  const previewing = useRef(false);
  previewing.current = heightPreview !== null;
  const [naturalHeight, setNaturalHeight] = useState(320);
  const [measuredWidth, setMeasuredWidth] = useState(0);
  const [heightDraft, setHeightDraft] = useState(String(height ?? ''));
  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    const measure = () => {
      setMeasuredWidth(Math.round(element.getBoundingClientRect().width));
      if (!previewing.current) setNaturalHeight(Math.round(element.getBoundingClientRect().height));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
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
      className="image-presentation relative w-full min-w-0 font-kb-ui"
      data-alignment={alignment}
      {...(!allowEditing ? { contentEditable: false } : {})}
    >
      <div
        ref={frame}
        className={`image-presentation-frame relative max-w-full min-w-0 ${alignment === 'center' ? 'mx-auto' : alignment === 'right' ? 'ml-auto' : ''}`}
        style={{ width: `${shown}%`, ...(shownHeight != null ? { height: shownHeight } : {}) }}
        data-fixed-height={shownHeight != null || undefined}
        data-resizing={preview !== null || heightPreview !== null || undefined}
      >
        <div className="media-block-content">
          {typeof children === 'function' ? children(shownHeight ?? undefined) : children}
        </div>
        {(preview !== null || heightPreview !== null) && (
          <output className="media-size-feedback pointer-events-none absolute bottom-2 right-4 rounded-kb-menu-item border border-kb-line-strong/40 bg-kb-float-bg px-2 py-1 font-kb-mono text-xs text-kb-float-fg shadow-kb-overlay">
            块 {measuredWidth} × {Math.round(shownHeight ?? naturalHeight)}
          </output>
        )}
        {editable && (
          <>
            {(
              [
                ...(alignment !== 'left' ? ['left' as const] : []),
                ...(alignment !== 'right' ? ['right' as const] : []),
              ] as const
            ).map(edge => (
              <MediaResizeHandle
                key={edge}
                gestureKey={`${gestureKey ?? label}:${alignment}`}
                label={`拖动${label}${edge === 'left' ? '左' : '右'}边调整宽度`}
                edge={edge}
                value={width}
                scale={() => widthScale(edge)}
                clamp={clampImageWidth}
                onPreview={setPreview}
                onCommit={value => onChange({ widthPercent: value })}
              />
            ))}
            <BlockResizeCorner
              label={label}
              gestureKey={`${gestureKey ?? label}:${alignment}`}
              width={width}
              height={height ?? naturalHeight}
              widthScale={() => widthScale('corner')}
              clampWidth={clampImageWidth}
              clampHeight={clampBlockHeight}
              onPreview={value => {
                setPreview(value?.widthPercent ?? null);
                setHeightPreview(value?.blockHeight ?? null);
              }}
              onCommit={onChange}
            />
            <MediaResizeHandle
              label={`拖动调整${label}高度`}
              gestureKey={gestureKey ?? label}
              edge="bottom"
              value={height ?? naturalHeight}
              scale={() => 1}
              clamp={clampBlockHeight}
              onPreview={setHeightPreview}
              onCommit={value => onChange({ blockHeight: value })}
            />
          </>
        )}
        {editable && (
          <div
            className="image-presentation-tools rounded-kb-control border border-kb-line-strong/40 bg-kb-float-bg p-0.5 text-kb-float-fg shadow-kb-overlay"
            data-settings-open={settingsOpen || undefined}
            contentEditable={false}
            role="group"
            aria-label={`${label}快捷排版`}
          >
            {editor && getPos && <MediaBlockActions editor={editor} getPos={getPos} label={label} mode="drag" />}
            {label === '图片' && (measuredWidth === 0 || measuredWidth >= 240)
              ? (
                  [
                    ['小', 50],
                    ['中', 75],
                    ['宽', 100],
                  ] as const
                ).map(([text, preset]) => (
                  <Button
                    key={preset}
                    variant="ghost"
                    size="sm"
                    type="button"
                    aria-label={`图片宽度：${text}`}
                    aria-pressed={width === preset}
                    className="h-7 min-w-6 rounded-kb-menu-item px-1.5 text-[11.5px] text-kb-float-fg/80 hover:bg-kb-float-fg/12 hover:text-kb-float-fg aria-pressed:bg-kb-float-fg/20 aria-pressed:text-kb-float-fg pointer-coarse:min-h-11 pointer-coarse:min-w-11"
                    onMouseDown={event => event.stopPropagation()}
                    onClick={() => onChange({ widthPercent: preset })}
                  >
                    {text}
                  </Button>
                ))
              : null}
            <Popover open={settingsOpen} onOpenChange={setSettingsOpen}>
              <PopoverTrigger asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`${label}设置`}
                  title={`${label}设置`}
                  className="image-settings-trigger size-7 rounded-kb-menu-item p-0 text-kb-float-fg/85 hover:bg-kb-float-fg/12 hover:text-kb-float-fg"
                  onMouseDown={event => event.stopPropagation()}
                >
                  <Settings2 size={15} aria-hidden="true" />
                </Button>
              </PopoverTrigger>
              <PopoverContent
                align="end"
                sideOffset={8}
                collisionPadding={8}
                {...(container.current?.closest<HTMLElement>('.workspace-main')
                  ? { collisionBoundary: container.current.closest<HTMLElement>('.workspace-main')! }
                  : {})}
                aria-label={`${label}尺寸与对齐`}
                className="image-settings-panel box-border flex w-[320px] max-w-[calc(100vw-16px)] flex-wrap items-center gap-2 p-4"
                onMouseDown={event => event.stopPropagation()}
                onKeyDown={event => {
                  if (isImeComposing(event)) event.stopPropagation();
                }}
                onEscapeKeyDown={event => {
                  if (isImeComposing(event)) event.preventDefault();
                }}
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
                    className="min-w-0 flex-1 aria-pressed:border-transparent aria-pressed:bg-kb-tint aria-pressed:text-kb-tint-fg"
                    key={value}
                    aria-pressed={width === value}
                    onClick={() => onChange({ widthPercent: value })}
                  >
                    {value}%
                  </Button>
                ))}
                <div className="mt-2 flex w-full items-center gap-2 text-sm">
                  对齐{' '}
                  <Segmented
                    size="sm"
                    aria-label={`${label}对齐`}
                    value={alignment}
                    onValueChange={value => onChange({ alignment: value })}
                    options={[
                      { value: 'left', label: '左对齐' },
                      { value: 'center', label: '居中' },
                      { value: 'right', label: '右对齐' },
                    ]}
                  />
                </div>
                <p className="m-0 w-full text-xs text-kb-fg-muted">尺寸包含整个块的标题、内容与说明。</p>
                <label className="flex w-full items-center gap-2 text-sm">
                  块高度
                  <Input
                    aria-label={`${label}块高度`}
                    className="ml-auto w-24"
                    type="number"
                    min={160}
                    max={1600}
                    step={20}
                    value={heightDraft}
                    placeholder="自动"
                    onChange={event => setHeightDraft(event.currentTarget.value)}
                    onBlur={event => {
                      const value = event.currentTarget.valueAsNumber;
                      const next = Number.isFinite(value) ? clampBlockHeight(value) : null;
                      setHeightDraft(String(next ?? ''));
                      if (next !== (height ?? null)) onChange({ blockHeight: next });
                    }}
                    onKeyDown={event => {
                      if (event.key === 'Enter' && !isImeComposing(event)) event.currentTarget.blur();
                      if (event.key === 'Escape' && !isImeComposing(event)) {
                        event.currentTarget.value = String(height ?? '');
                        setHeightDraft(String(height ?? ''));
                      }
                    }}
                  />
                  px
                </label>
                <Button size="sm" type="button" onClick={() => onChange({ blockHeight: null })}>
                  恢复自动高度
                </Button>
                {editor && getPos && (
                  <div className="mt-2 flex w-full items-center gap-2 border-t border-solid border-kb-line pt-2">
                    <span className="mr-auto">移动块</span>
                    <MediaBlockActions editor={editor} getPos={getPos} label={label} />
                  </div>
                )}
                {actions}
              </PopoverContent>
            </Popover>
          </div>
        )}
      </div>
    </div>
  );
}
