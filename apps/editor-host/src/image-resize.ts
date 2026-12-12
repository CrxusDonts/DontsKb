type Alignment = 'left' | 'center' | 'right';
type Edge = 'left' | 'right' | 'bottom' | 'corner';
type Layout = {
  blockId: string;
  assetId: string;
  widthPercent: number;
  blockHeight: number | null;
  alignment: Alignment;
  editable: boolean;
};
type ImageSizePatch = { widthPercent?: number; blockHeight?: number | null };

export const clampWidth = (value: number) => Math.max(20, Math.min(100, Math.round(value)));
export const clampHeight = (value: number) => Math.max(160, Math.min(1600, Math.round(value)));

const labels: Record<Edge, string> = {
  left: '拖动图片左边调整宽度',
  right: '拖动图片右边调整宽度',
  bottom: '拖动调整图片高度',
  corner: '拖动调整图片块尺寸',
};

type Gesture = {
  id: number;
  handle: HTMLButtonElement;
  layout: Layout;
  x: number;
  y: number;
  naturalHeight: number;
  widthScale: number;
  changes: ImageSizePatch;
};

export function createImageResize(
  container: HTMLElement,
  frame: HTMLElement,
  viewport: HTMLElement,
  read: () => Layout,
  commit: (patch: ImageSizePatch) => void,
) {
  const feedback = document.createElement('output');
  feedback.className = 'native-image-size-feedback';
  feedback.hidden = true;
  frame.append(feedback);
  let gesture: Gesture | undefined;

  function paint(patch: ImageSizePatch = {}) {
    const layout = read();
    frame.style.width = String(patch.widthPercent ?? layout.widthPercent) + '%';
    const height = patch.blockHeight === undefined ? layout.blockHeight : patch.blockHeight;
    viewport.style.height = height == null ? '' : String(height) + 'px';
    feedback.hidden = !gesture;
    if (gesture) {
      const bounds = viewport.getBoundingClientRect();
      feedback.value = '块 ' + Math.round(bounds.width) + ' × ' + Math.round(bounds.height);
    }
  }

  function cancel() {
    const active = gesture;
    if (!active) return;
    gesture = undefined;
    if (active.handle.hasPointerCapture(active.id)) active.handle.releasePointerCapture(active.id);
    paint();
  }

  function isCurrent(layout: Layout) {
    const now = read();
    return (
      now.editable &&
      now.blockId === layout.blockId &&
      now.assetId === layout.assetId &&
      now.widthPercent === layout.widthPercent &&
      now.blockHeight === layout.blockHeight &&
      now.alignment === layout.alignment
    );
  }

  function handle(edge: Edge) {
    const control = document.createElement('button');
    control.type = 'button';
    control.className = 'native-image-resize native-image-resize-' + edge;
    control.setAttribute('aria-label', labels[edge]);
    control.title = labels[edge] + '；方向键微调，Esc 取消';
    control.addEventListener('pointerdown', event => {
      const layout = read();
      const available = container.getBoundingClientRect().width;
      if (!layout.editable || event.button !== 0 || !available || gesture) return;
      event.preventDefault();
      control.focus({ preventScroll: true });
      const direction = edge === 'left' || (edge === 'corner' && layout.alignment === 'right') ? -1 : 1;
      gesture = {
        id: event.pointerId,
        handle: control,
        layout,
        x: event.clientX,
        y: event.clientY,
        naturalHeight: viewport.getBoundingClientRect().height,
        widthScale: direction * (100 / available) * (layout.alignment === 'center' ? 2 : 1),
        changes: {},
      };
      control.setPointerCapture(event.pointerId);
      paint();
    });
    control.addEventListener('pointermove', event => {
      const active = gesture;
      if (active?.id !== event.pointerId || active.handle !== control) return;
      if (!isCurrent(active.layout)) {
        cancel();
        return;
      }
      const width = clampWidth(active.layout.widthPercent + (event.clientX - active.x) * active.widthScale);
      const height = clampHeight((active.layout.blockHeight ?? active.naturalHeight) + event.clientY - active.y);
      active.changes = {
        ...(edge !== 'bottom' ? { widthPercent: width } : {}),
        ...(edge === 'corner' || edge === 'bottom' ? { blockHeight: height } : {}),
      };
      paint(active.changes);
    });
    control.addEventListener('pointerup', event => {
      const active = gesture;
      if (active?.id !== event.pointerId || active.handle !== control) return;
      const valid = isCurrent(active.layout);
      cancel();
      if (valid) commit(active.changes);
    });
    for (const type of ['pointercancel', 'lostpointercapture']) {
      control.addEventListener(type, event => {
        if (gesture?.handle === control && gesture.id === (event as PointerEvent).pointerId) cancel();
      });
    }
    control.addEventListener('keydown', event => {
      const horizontal = edge !== 'bottom' && ['ArrowLeft', 'ArrowRight'].includes(event.key);
      const vertical = (edge === 'bottom' || edge === 'corner') && ['ArrowUp', 'ArrowDown'].includes(event.key);
      if (event.key !== 'Escape' && !horizontal && !vertical) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.key === 'Escape') {
        cancel();
        return;
      }
      const layout = read();
      if (gesture || !layout.editable) return;
      const height = layout.blockHeight ?? viewport.getBoundingClientRect().height;
      if (horizontal) {
        const width = clampWidth(layout.widthPercent + (event.key === 'ArrowRight' ? 5 : -5));
        commit({ widthPercent: width, ...(edge === 'corner' ? { blockHeight: clampHeight(height) } : {}) });
      }
      if (vertical) commit({ blockHeight: clampHeight(height + (event.key === 'ArrowDown' ? 20 : -20)) });
    });
    frame.append(control);
    return control;
  }

  const left = handle('left');
  const right = handle('right');
  const bottom = handle('bottom');
  const corner = handle('corner');
  return {
    sync() {
      const layout = read();
      if (gesture && !isCurrent(gesture.layout)) cancel();
      left.hidden = !layout.editable || layout.alignment === 'left';
      right.hidden = !layout.editable || layout.alignment === 'right';
      bottom.hidden = corner.hidden = !layout.editable;
      corner.classList.toggle('native-image-resize-corner-left', layout.alignment === 'right');
      paint(gesture?.changes);
    },
    cancel,
  };
}
