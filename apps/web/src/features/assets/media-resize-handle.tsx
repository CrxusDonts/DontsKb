import { Button } from '@dontskb/ui/kit/button';
import { useEffect, useRef } from 'react';

/** Preview during a gesture, persist once on release. Capture keeps iframes out of the gesture. */
export function MediaResizeHandle({
  label,
  gestureKey,
  edge,
  value,
  scale,
  clamp,
  onPreview,
  onCommit,
}: {
  label: string;
  gestureKey: string;
  edge: 'corner' | 'left' | 'right' | 'bottom';
  value: number;
  scale: () => number;
  clamp: (value: number) => number;
  onPreview: (value: number | null) => void;
  onCommit: (value: number) => void;
}) {
  const drag = useRef<{
    id: number;
    start: number;
    value: number;
    latest: number;
    scale: number;
    element: HTMLButtonElement;
    gestureKey: string;
  } | null>(null);
  const cancel = () => {
    const current = drag.current;
    drag.current = null;
    if (current?.element.hasPointerCapture(current.id)) current.element.releasePointerCapture(current.id);
    onPreview(null);
  };
  useEffect(() => {
    cancel();
    return cancel;
  }, [gestureKey, value]);
  return (
    <Button
      variant="ghost"
      type="button"
      contentEditable={false}
      className={`image-resize-handle media-resize-${edge} absolute h-auto min-h-0 border-0 p-0 pointer-coarse:min-h-0`}
      aria-label={label}
      title={`${label}；方向键微调，Esc 取消`}
      onClick={event => {
        event.preventDefault();
        event.stopPropagation();
      }}
      onPointerDown={event => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
        event.currentTarget.focus();
        const factor = scale();
        if (!factor) return;
        drag.current = {
          id: event.pointerId,
          start: edge === 'bottom' ? event.clientY : event.clientX,
          value,
          latest: value,
          scale: factor,
          element: event.currentTarget,
          gestureKey,
        };
        onPreview(value);
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={event => {
        const current = drag.current;
        if (!current || current.id !== event.pointerId) return;
        if (current.gestureKey !== gestureKey || current.value !== value) {
          cancel();
          return;
        }
        current.latest = clamp(
          current.value + ((edge === 'bottom' ? event.clientY : event.clientX) - current.start) * current.scale,
        );
        onPreview(current.latest);
      }}
      onPointerUp={event => {
        const current = drag.current;
        if (!current || current.id !== event.pointerId) return;
        if (current.gestureKey !== gestureKey || current.value !== value) {
          cancel();
          return;
        }
        cancel();
        if (event.currentTarget.hasPointerCapture(event.pointerId))
          event.currentTarget.releasePointerCapture(event.pointerId);
        if (current.latest !== value) onCommit(current.latest);
      }}
      onPointerCancel={cancel}
      onLostPointerCapture={cancel}
      onKeyDown={event => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          cancel();
        }
        const keys = edge === 'bottom' ? ['ArrowUp', 'ArrowDown'] : ['ArrowLeft', 'ArrowRight'];
        if (keys.includes(event.key)) {
          event.preventDefault();
          event.stopPropagation();
          if (drag.current) return;
          const direction = event.key === keys[1] ? 1 : -1;
          onCommit(clamp(value + direction * (edge === 'bottom' ? 20 : 5)));
        }
      }}
    />
  );
}
