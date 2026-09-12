import { ArrowsOut, Minus, Plus, X } from '@phosphor-icons/react';
import { useEffect, useId, useRef, useState, type RefObject } from 'react';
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
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button
        ref={trigger}
        type="button"
        className="image-preview-trigger"
        aria-label={`${onSelect ? '选中图片' : '放大查看'}：${props.alt}`}
        title={onSelect ? '点击选中图片' : '点击放大查看'}
        onClick={() => (onSelect ? onSelect() : setOpen(true))}
      >
        <img {...props} draggable={false} />
        {!onSelect && (
          <span className="image-expand-hint" aria-hidden="true">
            <ArrowsOut size={18} />
          </span>
        )}
      </button>
      {onSelect && (
        <button type="button" className="media-view-action" aria-label="查看原图" onClick={() => setOpen(true)}>
          <ArrowsOut size={18} aria-hidden="true" />
        </button>
      )}
      {open && <ImageViewer {...props} returnFocus={trigger} onClose={() => setOpen(false)} />}
    </>
  );
}

function ImageViewer({
  onClose,
  returnFocus,
  ...image
}: ImageProps & { onClose: () => void; returnFocus: RefObject<HTMLButtonElement | null> }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const [natural, setNatural] = useState({ width: 0, height: 0 });
  const [available, setAvailable] = useState({ width: 0, height: 0 });
  const [zoom, setZoom] = useState<number | null>(null);
  const fit =
    natural.width && available.width
      ? Math.min(1, (available.width - 32) / natural.width, (available.height - 32) / natural.height)
      : 1;
  const scale = zoom ?? Math.max(0.000001, fit);

  useEffect(() => {
    const element = dialog.current!;
    const previous = returnFocus.current;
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
      element.close();
      document.body.style.overflow = overflow;
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true });
    };
  }, [returnFocus]);

  const changeZoom = (delta: number) => setZoom(Math.max(0.1, Math.min(4, Math.round((scale + delta) * 100) / 100)));
  return createPortal(
    <dialog
      ref={dialog}
      className="image-viewer"
      aria-labelledby={titleId}
      onCancel={event => {
        event.preventDefault();
        onClose();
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
            <Minus aria-hidden="true" size={18} />
          </button>
          <output aria-label="缩放比例">{Math.round(scale * 100)}%</output>
          <button
            className="icon-button"
            type="button"
            aria-label="放大"
            disabled={scale >= 4}
            onClick={() => changeZoom(0.25)}
          >
            <Plus aria-hidden="true" size={18} />
          </button>
          <button type="button" aria-pressed={zoom === null} onClick={() => setZoom(null)}>
            适应窗口
          </button>
          <button type="button" aria-pressed={zoom === 1} onClick={() => setZoom(1)}>
            原始大小
          </button>
        </div>
        <button ref={closeButton} className="icon-button" type="button" aria-label="关闭查看器" onClick={onClose}>
          <X aria-hidden="true" size={20} />
        </button>
      </header>
      <div className="image-viewer-canvas" ref={viewport} tabIndex={0} aria-label="图片画布，可滚动查看">
        <div className="image-viewer-surface">
          <img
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
