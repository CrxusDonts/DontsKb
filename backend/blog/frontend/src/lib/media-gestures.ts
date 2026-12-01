type Point = { x: number; y: number };
type Magnify = (factor: number, from: Point, to: Point) => void;

function position(event: MouseEvent): Point {
  return { x: event.clientX, y: event.clientY };
}

function midpoint(a: Point, b: Point): Point {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

function distance(a: Point, b: Point) {
  return Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
}

export function connectMediaGestures(stage: HTMLElement, canvas: HTMLElement, magnify: Magnify) {
  const pointers = new Map<number, Point>();
  stage.addEventListener('pointerdown', event => {
    if (!canvas.contains(event.target as Node) || pointers.size >= 2 || event.button !== 0) return;
    if (event.pointerType !== 'touch') {
      if (pointers.size || (stage.scrollWidth <= stage.clientWidth && stage.scrollHeight <= stage.clientHeight)) return;
      stage.focus({ preventScroll: true });
    }
    event.preventDefault();
    pointers.set(event.pointerId, position(event));
    stage.setPointerCapture(event.pointerId);
    stage.dataset.dragging = 'true';
  });
  stage.addEventListener('pointermove', event => {
    const previous = pointers.get(event.pointerId);
    if (!previous) return;
    const current = position(event);
    pointers.set(event.pointerId, current);
    if (pointers.size === 1) {
      stage.scrollBy(previous.x - current.x, previous.y - current.y);
      return;
    }
    const [first, second] = pointers.values();
    const other = current === first ? second : first;
    if (!other) return;
    magnify(distance(current, other) / distance(previous, other), midpoint(previous, other), midpoint(current, other));
  });
  stage.addEventListener('lostpointercapture', event => {
    pointers.delete(event.pointerId);
    if (!pointers.size) delete stage.dataset.dragging;
  });

  // 桌面触控板在 Chromium 和 Firefox 中会产生带 Control 标记的滚轮事件。
  stage.addEventListener(
    'wheel',
    event => {
      if (!event.ctrlKey || !event.deltaY) return;
      event.preventDefault();
      const multiplier = event.deltaMode === WheelEvent.DOM_DELTA_LINE
        ? 16
        : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? stage.clientHeight : 1;
      const pointer = position(event);
      magnify(Math.exp(-event.deltaY * multiplier * 0.004), pointer, pointer);
    },
    { passive: false },
  );

  // Safari 的缩放比例相对于整次手势的起点。
  let safariScale = 1;
  stage.addEventListener('gesturestart', event => {
    event.preventDefault();
    safariScale = 1;
  });
  stage.addEventListener('gesturechange', event => {
    event.preventDefault();
    const gesture = event as MouseEvent & { scale: number };
    if (pointers.size || !Number.isFinite(gesture.scale) || gesture.scale <= 0) return;
    const bounds = stage.getBoundingClientRect();
    const pointer = Number.isFinite(gesture.clientX) && Number.isFinite(gesture.clientY)
      ? position(gesture) : { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 };
    magnify(gesture.scale / safariScale, pointer, pointer);
    safariScale = gesture.scale;
  });
}
