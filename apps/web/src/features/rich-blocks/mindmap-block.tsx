import { isImeComposing } from '@dontskb/editor/browser/ime';
import type { MindMapCanvasController, MindMapSelectedNode } from '@dontskb/editor/browser/mindmap-adapter';
import {
  MINDMAP_MAX_NOTE_LENGTH,
  type MindMapBlockData,
  type MindMapLayout,
} from '@dontskb/editor/rich-blocks';
import { Button, IconButton } from '@dontskb/ui/kit/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@dontskb/ui/kit/dialog';
import { Spinner } from '@dontskb/ui/kit/spinner';
import {
  CornerDownRight,
  GitBranch,
  Maximize2,
  MessageSquareText,
  Minus,
  Pencil,
  Plus,
  Scan,
  Trash2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { loadMindMapAdapter } from './mindmap-loader';

export interface MindMapBlockProps {
  data: MindMapBlockData;
  editable?: boolean | undefined;
  compact?: boolean | undefined;
  /** Fixed outer height from ImagePresentationFrame when user resized the block. */
  fillHeight?: boolean | undefined;
  onChange?: ((next: MindMapBlockData) => void) | undefined;
  onUndo?: (() => void) | undefined;
  onRedo?: (() => void) | undefined;
  onLayoutChange?: ((layout: MindMapLayout) => void) | undefined;
}

function useIsCoarsePointer(): boolean {
  const [coarse, setCoarse] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(pointer: coarse)').matches
      : false,
  );
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia('(pointer: coarse)');
    const update = () => setCoarse(query.matches);
    query.addEventListener?.('change', update);
    return () => query.removeEventListener?.('change', update);
  }, []);
  return coarse;
}

interface MindMapSurfaceProps {
  data: MindMapBlockData;
  editable: boolean;
  touchScrollPass: boolean;
  heightClass: string;
  fullscreen: boolean;
  onToggleFullscreen: () => void;
  onChange?: ((next: MindMapBlockData) => void) | undefined;
  onUndo?: (() => void) | undefined;
  onRedo?: (() => void) | undefined;
}

function MindMapSurface({
  data,
  editable,
  touchScrollPass,
  heightClass,
  fullscreen,
  onToggleFullscreen,
  onChange,
  onUndo,
  onRedo,
}: MindMapSurfaceProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const controllerRef = useRef<MindMapCanvasController | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [scale, setScale] = useState(1);
  const [selected, setSelected] = useState<MindMapSelectedNode | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [noteFocused, setNoteFocused] = useState(false);
  const [readOnlyNoteDismissed, setReadOnlyNoteDismissed] = useState(false);
  const noteInputRef = useRef<HTMLInputElement | null>(null);
  const pendingNoteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingNoteValueRef = useRef<{ nodeId: string; value: string } | null>(null);

  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const onUndoRef = useRef(onUndo);
  onUndoRef.current = onUndo;
  const onRedoRef = useRef(onRedo);
  onRedoRef.current = onRedo;
  const initialDataRef = useRef(data);
  initialDataRef.current = data;

  const flushPendingNote = useCallback(() => {
    if (pendingNoteTimerRef.current !== null) {
      clearTimeout(pendingNoteTimerRef.current);
      pendingNoteTimerRef.current = null;
    }
    const pending = pendingNoteValueRef.current;
    if (pending && controllerRef.current) {
      pendingNoteValueRef.current = null;
      controllerRef.current.updateSelectedNote(pending.value);
    }
  }, []);

  useEffect(() => {
    const container = hostRef.current;
    if (!container) return;
    let active = true;
    let cleanupThemeObserver: (() => void) | undefined;
    let cleanupResizeObserver: (() => void) | undefined;

    setLoading(true);
    setLoadError(null);

    void loadMindMapAdapter()
      .then(async adapter => {
        if (!active) return;
        const resolved = adapter.resolveWorkspaceMindMapTheme(container);
        const controller = await adapter.mountMindMapCanvas(container, {
          data: initialDataRef.current,
          editable,
          theme: resolved.tokens,
          isDark: resolved.isDark,
          touchScrollPass,
          onChange: next => onChangeRef.current?.(next),
          onSelectNode: nextSelected => {
            if (!active) return;
            flushPendingNote();
            setSelected(nextSelected);
            setNoteDraft(nextSelected?.note ?? '');
            setReadOnlyNoteDismissed(false);
          },
          onScaleChange: nextScale => {
            if (active) setScale(nextScale);
          },
          onUndo: () => onUndoRef.current?.(),
          onRedo: () => onRedoRef.current?.(),
        });

        if (!active) {
          controller.destroy();
          return;
        }
        controllerRef.current = controller;
        setScale(controller.getScale());
        setLoading(false);

        const refreshTheme = () => {
          const nextTheme = adapter.resolveWorkspaceMindMapTheme(container);
          controller.updateTheme(nextTheme.tokens, nextTheme.isDark);
        };
        const mutationObserver = new MutationObserver(refreshTheme);
        mutationObserver.observe(document.documentElement, {
          attributes: true,
          attributeFilter: ['data-theme', 'class'],
        });
        const mediaQuery =
          typeof window !== 'undefined' && typeof window.matchMedia === 'function'
            ? window.matchMedia('(prefers-color-scheme: dark)')
            : null;
        mediaQuery?.addEventListener?.('change', refreshTheme);
        cleanupThemeObserver = () => {
          mutationObserver.disconnect();
          mediaQuery?.removeEventListener?.('change', refreshTheme);
        };

        if (typeof ResizeObserver !== 'undefined') {
          let fitTimer: ReturnType<typeof setTimeout> | null = null;
          let lastWidth = container.clientWidth;
          let lastHeight = container.clientHeight;
          const resizeObserver = new ResizeObserver(() => {
            if (container.clientWidth === lastWidth && container.clientHeight === lastHeight) return;
            lastWidth = container.clientWidth;
            lastHeight = container.clientHeight;
            if (fitTimer !== null) clearTimeout(fitTimer);
            fitTimer = setTimeout(() => {
              fitTimer = null;
              controller.fit();
            }, 120);
          });
          resizeObserver.observe(container);
          cleanupResizeObserver = () => {
            if (fitTimer !== null) clearTimeout(fitTimer);
            resizeObserver.disconnect();
          };
        }
      })
      .catch(error => {
        if (!active) return;
        setLoading(false);
        setLoadError(error instanceof Error ? error.message : '思维导图画布加载失败');
      });

    return () => {
      active = false;
      flushPendingNote();
      cleanupThemeObserver?.();
      cleanupResizeObserver?.();
      controllerRef.current?.destroy();
      controllerRef.current = null;
    };
  }, [editable, touchScrollPass, flushPendingNote]);

  useEffect(() => {
    controllerRef.current?.updateData(data);
  }, [data]);

  const handleNoteInput = (value: string, composing: boolean) => {
    setNoteDraft(value);
    if (!editable || !selected || composing) return;
    pendingNoteValueRef.current = { nodeId: selected.id, value };
    if (pendingNoteTimerRef.current !== null) {
      clearTimeout(pendingNoteTimerRef.current);
    }
    pendingNoteTimerRef.current = setTimeout(() => {
      pendingNoteTimerRef.current = null;
      const pending = pendingNoteValueRef.current;
      if (pending && controllerRef.current) {
        pendingNoteValueRef.current = null;
        controllerRef.current.updateSelectedNote(pending.value);
      }
    }, 250);
  };

  const showReadOnlyNote = !editable && selected !== null && selected.note.trim().length > 0 && !readOnlyNoteDismissed;

  return (
    <div className="kb-mm-interactive flex min-w-0 max-w-full flex-col overflow-hidden">
      <div className={`relative min-w-0 max-w-full ${heightClass}`}>
        <div
          ref={hostRef}
          className="h-full w-full min-w-0"
          role="region"
          aria-label="思维导图画布"
          data-testid={fullscreen ? 'mindmap-canvas-fullscreen' : 'mindmap-canvas'}
        />

        {loading && !loadError ? (
          <div
            role="status"
            aria-live="polite"
            className="pointer-events-none absolute inset-0 flex items-center justify-center gap-2 bg-kb-reading-surface-solid/80 text-xs text-kb-ink-2"
          >
            <Spinner />
            <span>正在加载思维导图…</span>
          </div>
        ) : null}

        {loadError ? (
          <div
            role="alert"
            className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-kb-reading-surface-solid p-4 text-center text-xs text-kb-ink-2"
          >
            <span>思维导图画布加载失败：{loadError}</span>
          </div>
        ) : null}

        {!loading && !loadError ? (
          <div
            className="kb-glass-chrome absolute right-3 bottom-3 z-20 flex items-center gap-0.5 rounded-full border-[0.5px] border-kb-hairline px-1.5 py-1 text-[11.5px] text-kb-ink-2 shadow-sm"
            aria-label="思维导图缩放控制"
          >
            <IconButton
              type="button"
              size="sm"
              label="缩小画布"
              title="缩小"
              icon={<Minus size={13} aria-hidden />}
              className="size-6 rounded-full text-kb-ink-2 hover:bg-kb-hover hover:text-kb-ink"
              onClick={() => controllerRef.current?.zoomOut()}
            />
            <button
              type="button"
              aria-label="重置缩放为 100%"
              title="重置为 100%"
              onClick={() => controllerRef.current?.resetZoom()}
              className="min-w-10 cursor-pointer rounded-full border-0 bg-transparent px-1.5 py-0.5 font-kb-ui text-[11.5px] tabular-nums text-kb-ink hover:bg-kb-hover"
            >
              {Math.round(scale * 100)}%
            </button>
            <IconButton
              type="button"
              size="sm"
              label="放大画布"
              title="放大"
              icon={<Plus size={13} aria-hidden />}
              className="size-6 rounded-full text-kb-ink-2 hover:bg-kb-hover hover:text-kb-ink"
              onClick={() => controllerRef.current?.zoomIn()}
            />
            <span className="mx-0.5 h-3.5 w-[0.5px] bg-kb-hairline" aria-hidden />
            <IconButton
              type="button"
              size="sm"
              label="适应画布居中"
              title="适应画布"
              icon={<Scan size={13} aria-hidden />}
              className="size-6 rounded-full text-kb-ink-2 hover:bg-kb-hover hover:text-kb-ink"
              onClick={() => controllerRef.current?.fit()}
            />
            <IconButton
              type="button"
              size="sm"
              label={fullscreen ? '退出全屏' : '全屏查看或编辑'}
              title={fullscreen ? '退出全屏' : '全屏'}
              icon={fullscreen ? <X size={13} aria-hidden /> : <Maximize2 size={13} aria-hidden />}
              className="size-6 rounded-full text-kb-ink-2 hover:bg-kb-hover hover:text-kb-ink"
              onClick={onToggleFullscreen}
            />
          </div>
        ) : null}
      </div>

      {editable ? (
        <div className="flex min-w-0 max-w-full flex-col gap-2 border-t-[0.5px] border-kb-hairline bg-kb-well/45 px-3 py-2 font-kb-ui text-xs text-kb-ink-2">
          {/* Mobile / touch explicit node controls (Option 1A) */}
          {selected ? (
            <div
              className="hidden min-w-0 max-w-full flex-wrap items-center gap-1.5 max-sm:flex pointer-coarse:flex"
              aria-label="触控节点操作"
            >
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="min-h-9 rounded-full px-3 text-xs"
                onClick={() => void controllerRef.current?.addChildToSelected()}
              >
                <Plus size={13} aria-hidden />
                <span>子节点</span>
              </Button>
              {!selected.isRoot ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="min-h-9 rounded-full px-3 text-xs"
                  onClick={() => void controllerRef.current?.addSiblingToSelected()}
                >
                  <CornerDownRight size={13} aria-hidden />
                  <span>同级</span>
                </Button>
              ) : null}
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="min-h-9 rounded-full px-3 text-xs"
                onClick={() => void controllerRef.current?.beginEditSelected()}
              >
                <Pencil size={13} aria-hidden />
                <span>编辑</span>
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="min-h-9 rounded-full px-3 text-xs"
                onClick={() => noteInputRef.current?.focus()}
              >
                <MessageSquareText size={13} aria-hidden />
                <span>备注</span>
              </Button>
              {!selected.isRoot ? (
                <IconButton
                  type="button"
                  size="sm"
                  label="删除选中节点"
                  icon={<Trash2 size={14} aria-hidden />}
                  className="ml-auto size-9 rounded-full text-kb-ink-2 hover:bg-kb-danger-tint hover:text-kb-danger"
                  onClick={() => void controllerRef.current?.removeSelected()}
                />
              ) : null}
            </div>
          ) : null}

          <div className="flex min-w-0 max-w-full items-center gap-2">
            {selected ? (
              <>
                <span className="max-w-44 shrink-0 truncate rounded-kb-ribbon bg-kb-accent-soft px-2 py-0.5 text-[11.5px] font-medium text-kb-ink">
                  {selected.text}
                </span>
                <input
                  ref={noteInputRef}
                  type="text"
                  aria-label="节点备注"
                  maxLength={MINDMAP_MAX_NOTE_LENGTH}
                  value={noteDraft}
                  placeholder="给当前节点添加一句行文备注…"
                  onFocus={() => setNoteFocused(true)}
                  onBlur={() => {
                    setNoteFocused(false);
                    flushPendingNote();
                  }}
                  onChange={event =>
                    handleNoteInput(event.target.value, Boolean((event.nativeEvent as InputEvent).isComposing))
                  }
                  onCompositionEnd={event => handleNoteInput(event.currentTarget.value, false)}
                  onKeyDown={event => {
                    if (isImeComposing(event)) return;
                    if (event.key === 'Enter' || event.key === 'Escape') {
                      flushPendingNote();
                      event.currentTarget.blur();
                    }
                  }}
                  className="min-w-0 flex-1 rounded-kb-ribbon border-[0.5px] border-transparent bg-transparent px-2 py-1 text-xs text-kb-ink placeholder:text-kb-ink-3 focus:border-kb-hairline focus:bg-kb-reading-surface-solid focus:outline-none"
                />
                {!noteFocused ? (
                  <span className="hidden shrink-0 text-[11px] text-kb-ink-3 md:inline">
                    Tab 子节点 · Enter 同级
                  </span>
                ) : null}
              </>
            ) : (
              <span className="truncate text-[11.5px] text-kb-ink-3">
                点击节点可选中 · Tab 加子节点 · Enter 加同级 · 双击改字
              </span>
            )}
          </div>
        </div>
      ) : showReadOnlyNote ? (
        <div
          role="note"
          className="flex min-w-0 max-w-full items-start gap-2 border-t-[0.5px] border-kb-hairline bg-kb-well/45 px-3 py-2 font-kb-ui text-xs text-kb-ink"
        >
          <span className="max-w-40 shrink-0 truncate rounded-kb-ribbon bg-kb-accent-soft px-2 py-0.5 text-[11.5px] font-medium text-kb-ink">
            {selected.text}
          </span>
          <p className="m-0 min-w-0 flex-1 whitespace-pre-wrap [overflow-wrap:anywhere] leading-relaxed text-kb-ink-2">
            {selected.note}
          </p>
          <IconButton
            type="button"
            size="sm"
            label="关闭备注"
            icon={<X size={12} aria-hidden />}
            className="size-6 shrink-0 rounded-full text-kb-ink-3 hover:bg-kb-hover hover:text-kb-ink"
            onClick={() => setReadOnlyNoteDismissed(true)}
          />
        </div>
      ) : null}
    </div>
  );
}

export function MindMapBlock({
  data,
  editable = false,
  compact = false,
  fillHeight = false,
  onChange,
  onUndo,
  onRedo,
  onLayoutChange,
}: MindMapBlockProps) {
  const [fullscreen, setFullscreen] = useState(false);
  const isCoarsePointer = useIsCoarsePointer();

  const heightClass = fillHeight ? 'min-h-[260px] flex-1' : compact ? 'h-[320px]' : 'h-[380px]';
  const nextLayout: MindMapLayout = data.layout === 'both' ? 'right' : 'both';

  return (
    <div className={`min-w-0 max-w-full ${fillHeight ? 'flex h-full flex-col' : ''}`}>
      {!fullscreen ? (
        <MindMapSurface
          data={data}
          editable={editable}
          touchScrollPass={isCoarsePointer}
          heightClass={heightClass}
          fullscreen={false}
          onToggleFullscreen={() => setFullscreen(true)}
          onChange={onChange}
          onUndo={onUndo}
          onRedo={onRedo}
        />
      ) : (
        <div
          className={`flex items-center justify-center bg-kb-well/35 text-xs text-kb-ink-2 ${heightClass}`}
          role="status"
        >
          <span>正在全屏窗口中{editable ? '编辑' : '查看'}思维导图…</span>
        </div>
      )}

      <Dialog open={fullscreen} onOpenChange={setFullscreen}>
        <DialogContent
          className="flex h-[86dvh] w-[92vw] max-w-[92vw] flex-col gap-0 overflow-hidden rounded-kb-hero-panel p-0 kb-reading-sheet [&>[data-slot=dialog-close]]:hidden"
          aria-label="全屏思维导图"
        >
          <div className="flex min-w-0 shrink-0 items-center justify-between gap-2 border-b-[0.5px] border-kb-hairline bg-kb-well/55 px-4 py-2.5 font-kb-ui text-xs text-kb-ink-2">
            <div className="flex min-w-0 items-center gap-2">
              <GitBranch size={15} aria-hidden className="shrink-0 text-kb-amber" />
              <DialogTitle className="m-0 truncate text-[14px] font-semibold text-kb-ink">
                {data.root.text}
              </DialogTitle>
              <DialogDescription className="sr-only">全屏思维导图画布</DialogDescription>
              <span className="shrink-0 rounded-full bg-kb-well px-2 py-0.5 text-[11px] tabular-nums text-kb-ink-2">
                {data.nodeCount} 个节点
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {editable && onLayoutChange ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 rounded-full px-2.5 text-xs text-kb-ink-2 hover:bg-kb-hover hover:text-kb-ink"
                  onClick={() => onLayoutChange(nextLayout)}
                >
                  {data.layout === 'both' ? '切为向右大纲' : '切为双向发散'}
                </Button>
              ) : null}
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="h-7 rounded-full px-3 text-xs"
                onClick={() => setFullscreen(false)}
              >
                完成
              </Button>
            </div>
          </div>

          <div className="flex min-h-0 flex-1 flex-col">
            {fullscreen ? (
              <MindMapSurface
                data={data}
                editable={editable}
                touchScrollPass={false}
                heightClass="min-h-0 flex-1"
                fullscreen
                onToggleFullscreen={() => setFullscreen(false)}
                onChange={onChange}
                onUndo={onUndo}
                onRedo={onRedo}
              />
            ) : null}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
