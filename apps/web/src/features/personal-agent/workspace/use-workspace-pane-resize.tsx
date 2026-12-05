import { type PointerEvent, useEffect, useRef, useState } from 'react';
import { clamp } from '../../../ui/format-utils';

const preferenceKey = 'dontskb:agent-workspace-width:v1';
const minWidth = 360;
const maxLimit = 780;

function defaultWidthForViewport() {
  if (typeof window === 'undefined') return 480;
  const w = window.innerWidth;
  if (w >= 1280) return Math.round(clamp((w - 256) * 0.44, 480, 560));
  return Math.round(clamp((w - 256) * 0.44, 380, 480));
}

function viewportLimit() {
  if (typeof window === 'undefined') return 640;
  const minConversation = window.innerWidth >= 1280 ? 380 : 360;
  const sidebarAllowance = 260;
  return clamp(window.innerWidth - sidebarAllowance - minConversation, minWidth, maxLimit);
}

function clampWidth(width: number, max: number) {
  return Math.round(clamp(width, minWidth, max));
}

function readWidth() {
  try {
    const raw = localStorage.getItem(preferenceKey);
    const value = raw === null ? NaN : Number(raw);
    return Number.isFinite(value) && value >= minWidth && value <= maxLimit ? value : defaultWidthForViewport();
  } catch {
    return defaultWidthForViewport();
  }
}

export function useWorkspacePaneResize(enabled: boolean) {
  const [preferredWidth, setPreferredWidth] = useState(readWidth);
  const [maxWidth, setMaxWidth] = useState(viewportLimit);
  const [resizing, setResizing] = useState(false);
  const handleRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ pointerId: number; startX: number; startWidth: number; preference: number } | null>(null);
  const width = clampWidth(preferredWidth, maxWidth);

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
    if (handleRef.current?.hasPointerCapture(active.pointerId)) {
      handleRef.current.releasePointerCapture(active.pointerId);
    }
  };

  useEffect(() => {
    const onResize = () => setMaxWidth(viewportLimit());
    window.addEventListener('resize', onResize);
    window.addEventListener('blur', cancel);
    return () => {
      window.removeEventListener('resize', onResize);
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
    // Right pane widens as pointer moves left.
    save(clampWidth(active.startWidth + (active.startX - event.clientX), maxWidth));
    setResizing(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const handle = !enabled ? null : (
    <div
      ref={handleRef}
      role="separator"
      aria-label="调整右侧预览宽度"
      aria-orientation="vertical"
      aria-valuemin={minWidth}
      aria-valuemax={maxWidth}
      aria-valuenow={width}
      aria-valuetext={`${width} 像素`}
      tabIndex={0}
      title="拖动调整宽度，双击恢复默认；方向键微调"
      className="relative z-10 w-2 shrink-0 -mx-1 cursor-col-resize touch-none select-none after:absolute after:inset-y-0 after:inset-x-[3.5px] after:bg-transparent after:transition-colors after:content-[''] hover:after:bg-kb-amber focus-visible:outline-none focus-visible:after:bg-kb-amber"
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
          setPreferredWidth(clampWidth(active.startWidth + (active.startX - event.clientX), maxWidth));
        }
      }}
      onPointerUp={finish}
      onPointerCancel={cancel}
      onLostPointerCapture={cancel}
      onDoubleClick={() => {
        cancel();
        save(clampWidth(defaultWidthForViewport(), maxWidth));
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
            ? width + 16
            : event.key === 'ArrowRight'
              ? width - 16
              : event.key === 'Home'
                ? maxWidth
                : event.key === 'End'
                  ? minWidth
                  : null;
        if (next !== null) {
          event.preventDefault();
          save(clampWidth(next, maxWidth));
        }
      }}
    />
  );

  return { width, resizing, handle };
}
