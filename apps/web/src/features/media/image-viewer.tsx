import { Button } from '@dontskb/ui/kit/button';
import { Dialog, DialogContent } from '@dontskb/ui/kit/dialog';
import { Maximize2, RotateCcw, X, ZoomIn, ZoomOut } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';

type ImageProps = {
  src: string;
  alt: string;
  onError: () => void;
  crossOrigin?: 'anonymous' | undefined;
  referrerPolicy?: 'no-referrer' | undefined;
};

/** The caller owns the URL and its authorization lifecycle; the viewer never stores or fetches grants. */
export function ZoomableImage({
  onSelect,
  previewSizing = 'full-width',
  ...props
}: ImageProps & {
  onSelect?: (() => void) | undefined;
  previewSizing?: 'full-width' | 'intrinsic';
}) {
  const [open, setOpen] = useState(false);
  const [returnTarget, setReturnTarget] = useState<HTMLButtonElement | null>(null);
  return (
    <>
      <button
        type="button"
        className={`image-preview-trigger group relative mx-auto max-w-full cursor-zoom-in rounded-[10px] border-0 bg-transparent p-0 ${previewSizing === 'intrinsic' ? 'flex min-h-11 min-w-11 w-fit items-center justify-center' : 'block w-full'}`}
        aria-label={`${onSelect ? '选中图片' : '放大查看'}：${props.alt}`}
        title={onSelect ? '点击选中图片' : '点击放大查看'}
        onClick={event => {
          if (onSelect) onSelect();
          else {
            setReturnTarget(event.currentTarget);
            setOpen(true);
          }
        }}
      >
        <img
          className={`block h-auto rounded-[10px] ${previewSizing === 'intrinsic' ? 'w-auto max-w-full' : 'w-full'}`}
          {...props}
          draggable={false}
        />
        {!onSelect && (
          <span
            className="image-expand-hint pointer-events-none absolute right-2 top-2 grid size-8 place-items-center rounded-lg border border-solid border-kb-line bg-kb-surface text-kb-fg-muted opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100 pointer-coarse:opacity-100"
            aria-hidden="true"
          >
            <Maximize2 size={18} />
          </span>
        )}
      </button>
      {onSelect && (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="media-view-action absolute top-2 z-3 size-9 p-0 pointer-coarse:size-11"
          style={{ right: 'min(40px, max(8px, calc(100% - 44px)))' }}
          aria-label="查看原图"
          onClick={event => {
            setReturnTarget(event.currentTarget);
            setOpen(true);
          }}
        >
          <Maximize2 size={18} aria-hidden="true" />
        </Button>
      )}
      {open && <ImageViewer {...props} returnFocus={returnTarget} onClose={() => setOpen(false)} />}
    </>
  );
}

function ImageViewer({
  onClose,
  returnFocus,
  ...image
}: ImageProps & { onClose: () => void; returnFocus: HTMLButtonElement | null }) {
  const dialog = useRef<HTMLDivElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const [viewport, setViewport] = useState<HTMLDivElement | null>(null);
  const media = useRef<HTMLImageElement>(null);
  const titleId = useId();
  const [natural, setNatural] = useState({ width: 0, height: 0 });
  const [available, setAvailable] = useState({ width: 0, height: 0 });
  const [zoom, setZoom] = useState<number | null>(null);
  const fit =
    natural.width && available.width
      ? Math.min(1, (available.width - 32) / natural.width, (available.height - 32) / natural.height)
      : 1;
  const scale = zoom ?? Math.max(0.000001, fit);
  const scaleRef = useRef(scale);
  scaleRef.current = scale;

  const zoomAt = (next: number, clientX?: number, clientY?: number) => {
    const area = viewport;
    const imageElement = media.current;
    const current = scaleRef.current;
    const bounded = Math.max(0.1, Math.min(4, Math.round(next * 100) / 100));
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
  };

  useEffect(() => {
    const area = viewport;
    if (!area) return;
    const previous = returnFocus;
    const overflow = document.body.style.overflow;
    closeButton.current?.focus({ preventScroll: true });
    document.body.style.overflow = 'hidden';
    const measure = () => setAvailable({ width: area.clientWidth, height: area.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(area);
    return () => {
      observer.disconnect();
      document.body.style.overflow = overflow;
      if (previous instanceof HTMLElement && previous.isConnected) {
        previous.focus({ preventScroll: true });
        requestAnimationFrame(() => previous.isConnected && previous.focus({ preventScroll: true }));
      }
    };
  }, [returnFocus, viewport]);

  useEffect(() => {
    const area = viewport;
    if (!area) return;
    let gestureStart = scaleRef.current;
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey || !event.cancelable) return;
      event.preventDefault();
      zoomAt(scaleRef.current * Math.exp(-event.deltaY * 0.002), event.clientX, event.clientY);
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
      zoomAt(gestureStart * gesture.scale, gesture.clientX, gesture.clientY);
    };
    area.addEventListener('wheel', wheel, { passive: false });
    area.addEventListener('gesturestart', gestureStartHandler, { passive: false });
    area.addEventListener('gesturechange', gestureChangeHandler, { passive: false });
    return () => {
      area.removeEventListener('wheel', wheel);
      area.removeEventListener('gesturestart', gestureStartHandler);
      area.removeEventListener('gesturechange', gestureChangeHandler);
    };
  });

  const changeZoom = (delta: number) => zoomAt(scale + delta);
  const finishClose = () => {
    const target = returnFocus;
    onClose();
    // Chromium may finalize top-layer focus after the close event task. Restore
    // on a following frame so an editor node view does not fall back to <body>.
    window.setTimeout(() => window.requestAnimationFrame(() => target?.focus({ preventScroll: true })), 0);
  };
  const requestClose = () => {
    finishClose();
  };
  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open) requestClose();
      }}
    >
      <DialogContent
        ref={dialog}
        className="image-viewer flex h-[calc(100dvh-48px)] max-h-none w-[calc(100vw-48px)] max-w-none flex-col gap-0 overflow-hidden rounded-2xl p-0 max-md:h-dvh max-md:w-screen max-md:rounded-none [&>[data-slot=dialog-close]]:hidden"
        aria-labelledby={titleId}
        aria-describedby={undefined}
        onOpenAutoFocus={event => {
          event.preventDefault();
          closeButton.current?.focus({ preventScroll: true });
        }}
        onCloseAutoFocus={event => event.preventDefault()}
        onEscapeKeyDown={event => {
          if (event.isComposing || event.keyCode === 229) event.preventDefault();
        }}
        onKeyDown={event => {
          event.stopPropagation();
          if (event.nativeEvent.isComposing || event.keyCode === 229) return;
          if (event.key === '+' || event.key === '=') {
            event.preventDefault();
            changeZoom(0.25);
          }
          if (event.key === '-') {
            event.preventDefault();
            changeZoom(-0.25);
          }
        }}
      >
        <header className="image-viewer-toolbar flex shrink-0 flex-wrap items-center gap-3 border-0 border-b border-solid border-kb-line bg-kb-subtle p-3 max-[719px]:gap-2 max-[719px]:pt-[max(12px,env(safe-area-inset-top))]">
          <span
            id={titleId}
            className="image-viewer-title min-w-0 flex-1 truncate text-sm font-medium max-[719px]:basis-[calc(100%-64px)]"
            title={image.alt}
          >
            {image.alt}
          </span>
          <div
            className="image-viewer-actions flex flex-wrap items-center justify-center gap-1 max-[719px]:order-3 max-[719px]:w-full"
            role="group"
            aria-label="缩放图片"
          >
            <Button
              variant="ghost"
              size="sm"
              className="size-8 p-0 pointer-coarse:size-11"
              type="button"
              aria-label="缩小"
              disabled={scale <= 0.1}
              onClick={() => changeZoom(-0.25)}
            >
              <ZoomOut aria-hidden="true" size={18} />
            </Button>
            <output className="min-w-12 text-center text-xs tabular-nums text-kb-fg-muted" aria-label="缩放比例">
              {Math.round(scale * 100)}%
            </output>
            <Button
              variant="ghost"
              size="sm"
              className="size-8 p-0 pointer-coarse:size-11"
              type="button"
              aria-label="放大"
              disabled={scale >= 4}
              onClick={() => changeZoom(0.25)}
            >
              <ZoomIn aria-hidden="true" size={18} />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="aria-pressed:bg-kb-tint aria-pressed:text-kb-tint-fg"
              type="button"
              aria-pressed={zoom === null}
              onClick={() => setZoom(null)}
            >
              <RotateCcw size={16} aria-hidden="true" />
              适应窗口
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="aria-pressed:bg-kb-tint aria-pressed:text-kb-tint-fg"
              type="button"
              aria-pressed={zoom === 1}
              onClick={() => setZoom(1)}
            >
              原始大小
            </Button>
          </div>
          <Button
            ref={closeButton}
            variant="ghost"
            size="sm"
            className="size-8 p-0 pointer-coarse:size-11"
            type="button"
            aria-label="关闭查看器"
            onClick={requestClose}
          >
            <X aria-hidden="true" size={20} />
          </Button>
        </header>
        <div
          className="image-viewer-canvas bg-black/90 min-h-0 flex-1 overflow-auto overscroll-contain pb-[env(safe-area-inset-bottom)] focus-visible:outline-offset-[-3px]"
          ref={setViewport}
          tabIndex={0}
          aria-label="图片画布，可滚动查看"
        >
          <div className="image-viewer-surface box-border flex min-h-full min-w-full w-max p-4">
            <img
              ref={media}
              className="m-auto block shrink-0 max-w-none object-contain"
              {...image}
              draggable={false}
              style={natural.width ? { width: natural.width * scale, height: natural.height * scale } : undefined}
              onLoad={event =>
                setNatural({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })
              }
            />
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
