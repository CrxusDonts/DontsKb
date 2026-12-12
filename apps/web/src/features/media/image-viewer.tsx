import { isImeComposing } from '@dontskb/editor/browser/ime';
import { Button } from '@dontskb/ui/kit/button';
import { Dialog, DialogContent, measureDialogOrigin } from '@dontskb/ui/kit/dialog';
import { Tooltip, TooltipProvider } from '@dontskb/ui/kit/tooltip';
import { Maximize2, RotateCcw, X, ZoomIn, ZoomOut } from 'lucide-react';
import { type CSSProperties, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { clamp } from '../../ui/format-utils';

type ImageProps = {
  src: string;
  alt: string;
  onError: () => void;
  crossOrigin?: 'anonymous' | undefined;
  referrerPolicy?: 'no-referrer' | undefined;
};

const MIN_ZOOM = 0.1;
const MAX_ZOOM = 5;

function clampZoom(value: number) {
  return clamp(Math.round(value * 100) / 100, MIN_ZOOM, MAX_ZOOM);
}

function touchDistance(a: Touch, b: Touch) {
  return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
}

/** URL 的授权和生命周期由调用方负责；查看器不保存授权信息，也不申请授权。 */
export function ZoomableImage({
  onSelect,
  previewSizing = 'full-width',
  lightboxFrame = 'transparent',
  ...props
}: ImageProps & {
  onSelect?: (() => void) | undefined;
  previewSizing?: 'full-width' | 'intrinsic';
  lightboxFrame?: 'transparent' | 'paper';
}) {
  const thumbnail = useRef<HTMLImageElement>(null);
  const [returnTarget, setReturnTarget] = useState<HTMLButtonElement | null>(null);
  return (
    <>
      <button
        type="button"
        className={`image-preview-trigger group relative mx-auto max-w-full cursor-zoom-in rounded-kb-tile border-0 bg-transparent p-0 ${previewSizing === 'intrinsic' ? 'flex min-h-11 min-w-11 w-fit items-center justify-center' : 'block w-full'}`}
        aria-label={`${onSelect ? '选中图片' : '放大查看'}：${props.alt}`}
        title={onSelect ? '点击选中，双击放大查看' : '点击放大查看'}
        onClick={event => {
          if (onSelect) onSelect();
          else {
            setReturnTarget(event.currentTarget);
          }
        }}
        onDoubleClick={
          onSelect
            ? event => {
                event.preventDefault();
                setReturnTarget(event.currentTarget);
              }
            : undefined
        }
      >
        <img
          ref={thumbnail}
          className={`block h-auto rounded-kb-tile ${previewSizing === 'intrinsic' ? 'w-auto max-w-full' : 'w-full'}`}
          {...props}
          draggable={false}
        />
        {!onSelect && (
          <span
            className="image-expand-hint pointer-events-none absolute right-2.5 top-2.5 grid size-8 place-items-center rounded-full kb-glass-chrome text-kb-ink opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100 pointer-coarse:opacity-100"
            aria-hidden="true"
          >
            <Maximize2 size={16} />
          </span>
        )}
      </button>
      {onSelect && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="media-view-action absolute top-2 z-3 size-8 rounded-full kb-glass-chrome p-0 text-kb-ink hover:bg-kb-surface pointer-coarse:size-11"
          style={{ right: 'min(36px, max(6px, calc(100% - 44px)))' }}
          aria-label="查看原图"
          onClick={event => {
            setReturnTarget(event.currentTarget);
          }}
        >
          <Maximize2 size={16} aria-hidden="true" />
        </Button>
      )}
      {returnTarget && (
        <ImageViewer
          {...props}
          lightboxFrame={lightboxFrame}
          source={thumbnail.current}
          returnFocus={returnTarget}
          onClose={() => setReturnTarget(null)}
        />
      )}
    </>
  );
}

function ImageViewer({
  onClose,
  returnFocus,
  source,
  lightboxFrame = 'transparent',
  ...image
}: ImageProps & {
  onClose: () => void;
  returnFocus: HTMLButtonElement;
  source: HTMLImageElement | null;
  lightboxFrame?: 'transparent' | 'paper';
}) {
  const [open, setOpen] = useState(true);
  const [origin, setOrigin] = useState(() => measureDialogOrigin(source));
  const dialog = useRef<HTMLDivElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const [viewport, setViewport] = useState<HTMLDivElement | null>(null);
  const media = useRef<HTMLImageElement>(null);
  const titleId = useId();
  const [natural, setNatural] = useState({ width: source?.naturalWidth ?? 0, height: source?.naturalHeight ?? 0 });
  const [available, setAvailable] = useState({ width: 0, height: 0, offset: 0 });
  const [zoom, setZoom] = useState<number | null>(null);
  const [panning, setPanning] = useState(false);
  const panState = useRef<{ pointerId: number; x: number; y: number; left: number; top: number } | null>(null);

  const fit =
    natural.width && available.width
      ? Math.min(1, (available.width - 32) / natural.width, (available.height - 32) / natural.height)
      : 1;
  const scale = zoom ?? Math.max(0.000001, fit);
  const scaleRef = useRef(scale);
  scaleRef.current = scale;
  const fitRef = useRef(fit);
  fitRef.current = fit;

  const canPan =
    natural.width > 0 &&
    available.width > 0 &&
    (natural.width * scale + 32 > available.width + 1 || natural.height * scale + 32 > available.height + 1);

  const zoomAt = useCallback(
    (next: number, clientX?: number, clientY?: number) => {
      const area = viewport;
      const imageElement = media.current;
      const current = scaleRef.current;
      const bounded = clampZoom(next);
      if (!area || !imageElement || bounded === current) {
        setZoom(bounded);
        return;
      }
      const areaRect = area.getBoundingClientRect();
      const imageRect = imageElement.getBoundingClientRect();
      const pointerX = clientX ?? areaRect.left + areaRect.width / 2;
      const pointerY = clientY ?? areaRect.top + areaRect.height / 2;
      const anchorX = (pointerX - imageRect.left) / current;
      const anchorY = (pointerY - imageRect.top) / current;
      setZoom(bounded);
      requestAnimationFrame(() => {
        const nextRect = media.current?.getBoundingClientRect();
        if (!nextRect) return;
        area.scrollLeft += nextRect.left + anchorX * bounded - pointerX;
        area.scrollTop += nextRect.top + anchorY * bounded - pointerY;
      });
    },
    [viewport],
  );
  const zoomAtRef = useRef(zoomAt);
  zoomAtRef.current = zoomAt;

  useLayoutEffect(() => {
    const area = viewport;
    if (!area) return;
    const measure = () =>
      setAvailable({
        width: area.clientWidth,
        height: area.clientHeight,
        offset: ((dialog.current?.clientHeight ?? area.clientHeight) - area.clientHeight) / 2,
      });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(area);
    return () => observer.disconnect();
  }, [viewport]);

  useEffect(() => {
    const area = viewport;
    if (!area) return;
    let gestureStart = scaleRef.current;
    let pinch: { startDistance: number; startScale: number } | null = null;

    const wheel = (event: WheelEvent) => {
      if (!event.cancelable) return;
      const canScrollX = area.scrollWidth > area.clientWidth + 1;
      const canScrollY = area.scrollHeight > area.clientHeight + 1;
      const canScroll = canScrollX || canScrollY;
      // 触控板捏合（ctrlKey）或 Cmd+滚轮始终缩放；
      // 普通滚轮在未溢出时直接缩放，溢出后离散鼠标滚轮也可缩放，触控板二维微滑则自然平移。
      const isModifierZoom = event.ctrlKey || event.metaKey;
      const isTrackpadPan =
        !isModifierZoom && canScroll && (event.deltaX !== 0 || (event.deltaMode === 0 && Math.abs(event.deltaY) < 40));
      if (isTrackpadPan) return;

      event.preventDefault();
      const rawDelta =
        event.deltaMode === 1 ? event.deltaY * 16 : event.deltaMode === 2 ? event.deltaY * 120 : event.deltaY;
      const clampedDelta = Math.max(-160, Math.min(160, rawDelta));
      const sensitivity = isModifierZoom ? 0.004 : 0.0022;
      zoomAtRef.current(scaleRef.current * Math.exp(-clampedDelta * sensitivity), event.clientX, event.clientY);
    };

    const gestureStartHandler = (event: Event) => {
      if (!event.cancelable) return;
      event.preventDefault();
      gestureStart = scaleRef.current;
    };
    const gestureChangeHandler = (event: Event) => {
      if (!event.cancelable) return;
      const gesture = event as Event & { clientX?: number; clientY?: number; scale?: number };
      if (typeof gesture.scale !== 'number') return;
      event.preventDefault();
      zoomAtRef.current(gestureStart * gesture.scale, gesture.clientX, gesture.clientY);
    };

    const touchStartHandler = (event: TouchEvent) => {
      if (event.touches.length === 2) {
        const distance = touchDistance(event.touches[0]!, event.touches[1]!);
        if (distance > 0) pinch = { startDistance: distance, startScale: scaleRef.current };
      } else {
        pinch = null;
      }
    };
    const touchMoveHandler = (event: TouchEvent) => {
      if (event.touches.length !== 2 || !pinch || !event.cancelable) return;
      const first = event.touches[0]!;
      const second = event.touches[1]!;
      const distance = touchDistance(first, second);
      if (distance <= 0) return;
      event.preventDefault();
      const midX = (first.clientX + second.clientX) / 2;
      const midY = (first.clientY + second.clientY) / 2;
      zoomAtRef.current(pinch.startScale * (distance / pinch.startDistance), midX, midY);
    };
    const touchEndHandler = (event: TouchEvent) => {
      if (event.touches.length < 2) pinch = null;
    };

    area.addEventListener('wheel', wheel, { passive: false });
    area.addEventListener('gesturestart', gestureStartHandler, { passive: false });
    area.addEventListener('gesturechange', gestureChangeHandler, { passive: false });
    area.addEventListener('touchstart', touchStartHandler, { passive: true });
    area.addEventListener('touchmove', touchMoveHandler, { passive: false });
    area.addEventListener('touchend', touchEndHandler, { passive: true });
    area.addEventListener('touchcancel', touchEndHandler, { passive: true });
    return () => {
      area.removeEventListener('wheel', wheel);
      area.removeEventListener('gesturestart', gestureStartHandler);
      area.removeEventListener('gesturechange', gestureChangeHandler);
      area.removeEventListener('touchstart', touchStartHandler);
      area.removeEventListener('touchmove', touchMoveHandler);
      area.removeEventListener('touchend', touchEndHandler);
      area.removeEventListener('touchcancel', touchEndHandler);
    };
  }, [viewport]);

  const changeZoom = (delta: number) => zoomAt(scale + delta);
  const toggleDoubleClickZoom = (clientX: number, clientY: number) => {
    const baseFit = fitRef.current;
    if (zoom === null || scale <= Math.max(baseFit * 1.15, 0.95)) {
      const target = baseFit < 0.65 ? 1 : Math.min(2.2, Math.max(1.75, baseFit * 2));
      zoomAt(target, clientX, clientY);
    } else {
      setZoom(null);
    }
  };

  const requestClose = () => {
    // Zoomed/panned images no longer share the original framing.
    setOrigin(zoom === null ? measureDialogOrigin(source) : undefined);
    setOpen(false);
  };
  const sharedMedia =
    origin && zoom === null && natural.width && available.width
      ? ({
          '--kb-media-start': `translateY(-${available.offset}px) scale(${origin.width / (natural.width * scale)})`,
        } as CSSProperties)
      : undefined;

  return (
    <Dialog
      open={open}
      onOpenChange={open => {
        if (!open) requestClose();
      }}
    >
      <DialogContent
        ref={dialog}
        inert={!open}
        sharedOrigin={origin}
        aria-hidden={!open || undefined}
        className="image-viewer flex h-[calc(100dvh-48px)] max-h-none w-[calc(100vw-48px)] max-w-none flex-col gap-0 overflow-hidden rounded-kb-hero-panel border-[0.5px] border-white/15 bg-kb-float-bg p-0 text-kb-float-fg shadow-kb-overlay max-md:h-dvh max-md:w-screen max-md:rounded-none max-md:[--kb-destination-radius:0px] [&>[data-slot=dialog-close]]:hidden"
        aria-labelledby={titleId}
        aria-describedby={undefined}
        onOpenAutoFocus={event => {
          event.preventDefault();
          closeButton.current?.focus({ preventScroll: true });
        }}
        onCloseAutoFocus={event => {
          event.preventDefault();
          onClose();
          if (returnFocus.isConnected && document.activeElement === document.body) {
            returnFocus.focus({ preventScroll: true });
          }
        }}
        onEscapeKeyDown={event => {
          if (isImeComposing(event)) event.preventDefault();
        }}
        onKeyDown={event => {
          event.stopPropagation();
          if (isImeComposing(event)) return;
          if (event.key === '+' || event.key === '=') {
            event.preventDefault();
            changeZoom(0.25);
          } else if (event.key === '-' || event.key === '_') {
            event.preventDefault();
            changeZoom(-0.25);
          } else if (event.key === '0') {
            event.preventDefault();
            setZoom(null);
          } else if (event.key === '1') {
            event.preventDefault();
            setZoom(1);
          }
        }}
      >
        <TooltipProvider>
          <header className="image-viewer-toolbar flex shrink-0 flex-wrap items-center gap-3 border-0 border-b-[0.5px] border-solid border-white/12 bg-kb-float-bg/90 px-4 py-2.5 text-kb-float-fg backdrop-blur-md max-[719px]:gap-2 max-[719px]:pt-[max(12px,env(safe-area-inset-top))]">
            <span
              id={titleId}
              className="image-viewer-title min-w-0 flex-1 truncate text-sm font-medium text-kb-float-fg max-[719px]:basis-[calc(100%-64px)]"
              title={image.alt}
            >
              {image.alt}
            </span>
            <div
              className="image-viewer-actions flex flex-wrap items-center justify-center gap-1 max-[719px]:order-3 max-[719px]:w-full"
              role="group"
              aria-label="缩放图片"
            >
              <Tooltip content="缩小" shortcut="-">
                <Button
                  variant="ghost"
                  size="sm"
                  className="size-8 p-0 text-kb-float-fg hover:bg-kb-float-fg/12 hover:text-kb-float-fg disabled:text-kb-float-fg/40 pointer-coarse:size-11"
                  type="button"
                  aria-label="缩小"
                  disabled={scale <= MIN_ZOOM}
                  onClick={() => changeZoom(-0.25)}
                >
                  <ZoomOut aria-hidden="true" size={18} />
                </Button>
              </Tooltip>
              <output
                className="min-w-12 text-center font-kb-mono text-xs tabular-nums text-kb-float-fg/75"
                aria-label="缩放比例"
              >
                {Math.round(scale * 100)}%
              </output>
              <Tooltip content="放大" shortcut="+">
                <Button
                  variant="ghost"
                  size="sm"
                  className="size-8 p-0 text-kb-float-fg hover:bg-kb-float-fg/12 hover:text-kb-float-fg disabled:text-kb-float-fg/40 pointer-coarse:size-11"
                  type="button"
                  aria-label="放大"
                  disabled={scale >= MAX_ZOOM}
                  onClick={() => changeZoom(0.25)}
                >
                  <ZoomIn aria-hidden="true" size={18} />
                </Button>
              </Tooltip>
              <Tooltip content="适应窗口" shortcut="0">
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-kb-float-fg/75 hover:bg-kb-float-fg/12 hover:text-kb-float-fg aria-pressed:bg-kb-glow aria-pressed:text-kb-on-glow"
                  type="button"
                  aria-pressed={zoom === null}
                  onClick={() => setZoom(null)}
                >
                  <RotateCcw size={16} aria-hidden="true" />
                  适应窗口
                </Button>
              </Tooltip>
              <Tooltip content="原始大小" shortcut="1">
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-kb-float-fg/75 hover:bg-kb-float-fg/12 hover:text-kb-float-fg aria-pressed:bg-kb-glow aria-pressed:text-kb-on-glow"
                  type="button"
                  aria-pressed={zoom === 1}
                  onClick={() => setZoom(1)}
                >
                  原始大小
                </Button>
              </Tooltip>
            </div>
            <Button
              ref={closeButton}
              variant="ghost"
              size="sm"
              className="size-8 p-0 text-kb-float-fg/75 hover:bg-kb-float-fg/12 hover:text-kb-float-fg pointer-coarse:size-11"
              type="button"
              aria-label="关闭查看器"
              title="关闭查看器 (Esc)"
              onClick={requestClose}
            >
              <X aria-hidden="true" size={20} />
            </Button>
          </header>
        </TooltipProvider>
        <div className="relative flex min-h-0 flex-1 flex-col">
          <div
            className={`image-viewer-canvas bg-kb-float-bg min-h-0 flex-1 overflow-auto overscroll-contain pb-[env(safe-area-inset-bottom)] focus-visible:outline-offset-[-3px] ${panning ? 'cursor-grabbing select-none' : canPan ? 'cursor-grab' : 'cursor-zoom-in'}`}
            ref={setViewport}
            tabIndex={0}
            aria-label="图片画布，可滚动、缩放或拖动查看"
            onPointerDown={event => {
              if (event.button !== 0 || event.pointerType !== 'mouse' || !canPan || !viewport) return;
              event.preventDefault();
              event.currentTarget.setPointerCapture?.(event.pointerId);
              panState.current = {
                pointerId: event.pointerId,
                x: event.clientX,
                y: event.clientY,
                left: viewport.scrollLeft,
                top: viewport.scrollTop,
              };
              setPanning(true);
            }}
            onPointerMove={event => {
              const current = panState.current;
              if (!current || current.pointerId !== event.pointerId || !viewport) return;
              viewport.scrollLeft = current.left - (event.clientX - current.x);
              viewport.scrollTop = current.top - (event.clientY - current.y);
            }}
            onPointerUp={event => {
              if (panState.current?.pointerId !== event.pointerId) return;
              panState.current = null;
              setPanning(false);
            }}
            onPointerCancel={() => {
              panState.current = null;
              setPanning(false);
            }}
            onLostPointerCapture={() => {
              panState.current = null;
              setPanning(false);
            }}
            onDoubleClick={event => {
              event.preventDefault();
              toggleDoubleClickZoom(event.clientX, event.clientY);
            }}
          >
            <div className="image-viewer-surface box-border flex min-h-full min-w-full w-max p-4">
              {(!origin || available.width > 0 || !natural.width) && (
                <img
                  ref={media}
                  data-shared-media={sharedMedia ? true : undefined}
                  className={`m-auto block shrink-0 max-w-none object-contain ${lightboxFrame === 'paper' ? 'rounded-kb-tile bg-kb-reading-surface-solid p-3 shadow-kb-glass' : 'rounded-kb-ribbon'}`}
                  {...image}
                  draggable={false}
                  style={
                    natural.width
                      ? { ...sharedMedia, width: natural.width * scale, height: natural.height * scale }
                      : undefined
                  }
                  onLoad={event =>
                    setNatural({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })
                  }
                />
              )}
            </div>
          </div>
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute right-4 bottom-3 hidden items-center gap-2 rounded-full border-[0.5px] border-white/15 bg-kb-float-bg/90 px-3 py-1 text-[11px] text-kb-float-fg backdrop-blur-md transition-opacity duration-150 sm:flex ${panning ? 'opacity-30' : 'opacity-90'}`}
          >
            <span>滚轮 / 双指缩放</span>
            <span className="text-kb-float-fg/45">·</span>
            <span>拖动平移</span>
            <span className="text-kb-float-fg/45">·</span>
            <span>双击缩放/还原</span>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
