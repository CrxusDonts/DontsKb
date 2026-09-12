import { ArrowsOutIcon, MinusIcon, PlusIcon, XIcon } from '@phosphor-icons/react';
import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

type ImageProps = {
  src: string;
  alt: string;
  onError: () => void;
  crossOrigin?: 'anonymous' | undefined;
  referrerPolicy?: 'no-referrer' | undefined;
};

/** The caller owns the URL and its authorization lifecycle; the viewer never stores or fetches grants. */
export function ZoomableImage({ onSelect, ...props }: ImageProps & { onSelect?: (() => void) | undefined }) {
  const [open, setOpen] = useState(false);
  const [returnTarget, setReturnTarget] = useState<HTMLButtonElement | null>(null);
  return (
    <>
      <button
        type="button"
        className="image-preview-trigger"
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
        <img {...props} draggable={false} />
        {!onSelect && (
          <span className="image-expand-hint" aria-hidden="true">
            <ArrowsOutIcon size={18} />
          </span>
        )}
      </button>
      {onSelect && (
        <button
          type="button"
          className="media-view-action"
          aria-label="查看原图"
          onClick={event => {
            setReturnTarget(event.currentTarget);
            setOpen(true);
          }}
        >
          <ArrowsOutIcon size={18} aria-hidden="true" />
        </button>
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
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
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
    const area = viewport.current;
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
    const element = dialog.current!;
    const previous = returnFocus;
    const overflow = document.body.style.overflow;
    element.showModal();
    closeButton.current?.focus({ preventScroll: true });
    document.body.style.overflow = 'hidden';
    const area = viewport.current!;
    const measure = () => setAvailable({ width: area.clientWidth, height: area.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(area);
    return () => {
      observer.disconnect();
      if (element.open) element.close();
      document.body.style.overflow = overflow;
      if (previous instanceof HTMLElement && previous.isConnected) {
        previous.focus({ preventScroll: true });
        requestAnimationFrame(() => previous.isConnected && previous.focus({ preventScroll: true }));
      }
    };
  }, [returnFocus]);

  useEffect(() => {
    const area = viewport.current;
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
    dialog.current?.close();
    finishClose();
  };
  return createPortal(
    <dialog
      ref={dialog}
      className="image-viewer"
      aria-labelledby={titleId}
      onCancel={event => {
        event.preventDefault();
        requestClose();
      }}
      onKeyDown={event => {
        event.stopPropagation();
        if (event.nativeEvent.isComposing) return;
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
      <header className="image-viewer-toolbar">
        <span id={titleId} className="image-viewer-title" title={image.alt}>
          {image.alt}
        </span>
        <div className="image-viewer-actions" role="group" aria-label="缩放图片">
          <button
            className="icon-button"
            type="button"
            aria-label="缩小"
            disabled={scale <= 0.1}
            onClick={() => changeZoom(-0.25)}
          >
            <MinusIcon aria-hidden="true" size={18} />
          </button>
          <output aria-label="缩放比例">{Math.round(scale * 100)}%</output>
          <button
            className="icon-button"
            type="button"
            aria-label="放大"
            disabled={scale >= 4}
            onClick={() => changeZoom(0.25)}
          >
            <PlusIcon aria-hidden="true" size={18} />
          </button>
          <button
            className="state-switch-option"
            type="button"
            aria-pressed={zoom === null}
            onClick={() => setZoom(null)}
          >
            适应窗口
          </button>
          <button className="state-switch-option" type="button" aria-pressed={zoom === 1} onClick={() => setZoom(1)}>
            原始大小
          </button>
        </div>
        <button ref={closeButton} className="icon-button" type="button" aria-label="关闭查看器" onClick={requestClose}>
          <XIcon aria-hidden="true" size={20} />
        </button>
      </header>
      <div className="image-viewer-canvas" ref={viewport} tabIndex={0} aria-label="图片画布，可滚动查看">
        <div className="image-viewer-surface">
          <img
            ref={media}
            {...image}
            draggable={false}
            style={natural.width ? { width: natural.width * scale, height: natural.height * scale } : undefined}
            onLoad={event =>
              setNatural({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })
            }
          />
        </div>
      </div>
    </dialog>,
    document.body,
  );
}
