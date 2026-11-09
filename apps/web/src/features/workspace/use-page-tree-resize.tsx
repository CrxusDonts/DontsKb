import { type PointerEvent, useEffect, useRef, useState } from 'react';

const preferenceKey = 'dontskb:page-tree-width';
const defaultWidth = 256;
const minWidth = 220;
const clamp = (width: number, max: number) => Math.round(Math.max(minWidth, Math.min(max, width)));
const viewportLimit = () => Math.max(minWidth, Math.min(480, window.innerWidth - 400));

function readWidth() {
  try {
    const value = Number(localStorage.getItem(preferenceKey));
    return Number.isFinite(value) && value >= minWidth && value <= 480 ? value : defaultWidth;
  } catch {
    return defaultWidth;
  }
}

export function usePageTreeResize(enabled: boolean) {
  const [preferredWidth, setPreferredWidth] = useState(readWidth);
  const [maxWidth, setMaxWidth] = useState(viewportLimit);
  const [resizing, setResizing] = useState(false);
  const handleRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ pointerId: number; startX: number; startWidth: number; preference: number } | null>(null);
  const width = clamp(preferredWidth, maxWidth);
  const save = (value: number) => {
    setPreferredWidth(value);
    try {
      localStorage.setItem(preferenceKey, String(value));
    } catch {
      /* Resizing still works without storage. */
    }
  };
  const cancel = () => {
    const active = drag.current;
    if (active === null) return;
    drag.current = null;
    setPreferredWidth(active.preference);
    setResizing(false);
    if (handleRef.current?.hasPointerCapture(active.pointerId))
      handleRef.current.releasePointerCapture(active.pointerId);
  };
  useEffect(() => {
    const resize = () => setMaxWidth(viewportLimit());
    window.addEventListener('resize', resize);
    window.addEventListener('blur', cancel);
    return () => {
      window.removeEventListener('resize', resize);
      window.removeEventListener('blur', cancel);
    };
  }, []);
  useEffect(() => {
    if (!enabled) cancel();
  }, [enabled]);

  const finish = (event: PointerEvent<HTMLDivElement>) => {
    const active = drag.current;
    if (active === null || active.pointerId !== event.pointerId) return;
    drag.current = null;
    save(clamp(active.startWidth + event.clientX - active.startX, maxWidth));
    setResizing(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId);
  };

  const handle = !enabled ? null : (
    <div
      ref={handleRef}
      role="separator"
      aria-label="调整页面列表宽度"
      aria-orientation="vertical"
      aria-valuemin={minWidth}
      aria-valuemax={maxWidth}
      aria-valuenow={width}
      aria-valuetext={`${width} 像素`}
      tabIndex={0}
      title="拖动调整宽度，双击恢复默认；方向键微调"
      className="page-tree-resizer absolute inset-y-0 -right-1 z-4 w-2 cursor-col-resize touch-none after:absolute after:inset-y-0 after:inset-x-[3px] after:content-[''] hover:after:bg-kb-primary focus-visible:after:bg-kb-primary focus-visible:outline-offset-[-2px]"
      onPointerDown={event => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.currentTarget.focus({ preventScroll: true });
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = {
          pointerId: event.pointerId,
          startX: event.clientX,
          startWidth: width,
          preference: preferredWidth,
        };
        setResizing(true);
      }}
      onPointerMove={event => {
        const active = drag.current;
        if (active !== null && active.pointerId === event.pointerId) {
          setPreferredWidth(clamp(active.startWidth + event.clientX - active.startX, maxWidth));
        }
      }}
      onPointerUp={finish}
      onPointerCancel={cancel}
      onLostPointerCapture={cancel}
      onDoubleClick={() => {
        cancel();
        save(clamp(defaultWidth, maxWidth));
      }}
      onKeyDown={event => {
        if (event.key === 'Escape') {
          event.preventDefault();
          cancel();
          return;
        }
        if (drag.current !== null) return;
        const next =
          event.key === 'ArrowLeft'
            ? width - 10
            : event.key === 'ArrowRight'
              ? width + 10
              : event.key === 'Home'
                ? minWidth
                : event.key === 'End'
                  ? maxWidth
                  : null;
        if (next !== null) {
          event.preventDefault();
          save(clamp(next, maxWidth));
        }
      }}
    />
  );
  return { width, resizing, handle };
}
