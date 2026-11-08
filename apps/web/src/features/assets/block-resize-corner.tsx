import { Button } from '@dontskb/ui/kit/button';
import { useEffect, useRef } from 'react';

type Size = { widthPercent: number; blockHeight: number };

/** The corner owns one two-axis gesture; both dimensions are persisted in one transaction. */
export function BlockResizeCorner({
  label,
  gestureKey,
  width,
  height,
  widthScale,
  clampWidth,
  clampHeight,
  onPreview,
  onCommit,
}: {
  label: string;
  gestureKey: string;
  width: number;
  height: number;
  widthScale: () => number;
  clampWidth: (value: number) => number;
  clampHeight: (value: number) => number;
  onPreview: (value: Size | null) => void;
  onCommit: (value: Size) => void;
}) {
  const drag = useRef<{
    id: number;
    x: number;
    y: number;
    width: number;
    height: number;
    scale: number;
    latest: Size;
    key: string;
    element: HTMLButtonElement;
  } | null>(null);
  const cancel = () => {
    const active = drag.current;
    drag.current = null;
    if (active?.element.hasPointerCapture(active.id)) active.element.releasePointerCapture(active.id);
    onPreview(null);
  };
  useEffect(() => {
    cancel();
    return cancel;
  }, [gestureKey, width, height]);
  return (
    <Button
      variant="ghost"
      type="button"
      contentEditable={false}
      className="image-resize-handle media-resize-corner absolute h-auto min-h-0 border-0 p-0 pointer-coarse:min-h-0"
      aria-label={`拖动调整${label}块尺寸`}
      title="拖动调整整个块的宽高；方向键微调，Esc 取消"
      onClick={event => {
        event.preventDefault();
        event.stopPropagation();
      }}
      onPointerDown={event => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
        const scale = widthScale();
        if (!scale) return;
        event.currentTarget.focus();
        drag.current = {
          id: event.pointerId,
          x: event.clientX,
          y: event.clientY,
          width,
          height,
          scale,
          latest: { widthPercent: width, blockHeight: height },
          key: gestureKey,
          element: event.currentTarget,
        };
        onPreview(drag.current.latest);
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={event => {
        const active = drag.current;
        if (!active || active.id !== event.pointerId) return;
        if (active.key !== gestureKey || active.width !== width || active.height !== height) {
          cancel();
          return;
        }
        active.latest = {
          widthPercent: clampWidth(active.width + (event.clientX - active.x) * active.scale),
          blockHeight: clampHeight(active.height + event.clientY - active.y),
        };
        onPreview(active.latest);
      }}
      onPointerUp={event => {
        const active = drag.current;
        if (!active || active.id !== event.pointerId) return;
        const valid = active.key === gestureKey && active.width === width && active.height === height;
        cancel();
        if (valid && (active.latest.widthPercent !== width || active.latest.blockHeight !== height))
          onCommit(active.latest);
      }}
      onPointerCancel={cancel}
      onLostPointerCapture={cancel}
      onKeyDown={event => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          cancel();
        }
        if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
        event.preventDefault();
        event.stopPropagation();
        if (drag.current) return;
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
          onCommit({
            widthPercent: clampWidth(width + (event.key === 'ArrowRight' ? 5 : -5)),
            blockHeight: clampHeight(height),
          });
        } else {
          onCommit({ widthPercent: width, blockHeight: clampHeight(height + (event.key === 'ArrowDown' ? 20 : -20)) });
        }
      }}
    />
  );
}
