export interface MobileFoldInfo {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly orientation: 'horizontal' | 'vertical';
  readonly state: 'flat' | 'half-opened';
  readonly separating: boolean;
  readonly occluding: boolean;
}

/** Window coordinates in CSS dp, including system bars, independent of the IME viewport. */
export interface MobileWindowInfo {
  readonly width: number;
  readonly height: number;
  readonly orientation: 'portrait' | 'landscape';
  readonly rotation: 0 | 90 | 180 | 270;
  readonly fold: MobileFoldInfo | null;
}

let snapshot: MobileWindowInfo | null = null;
let initializationCount = 0;
const listeners = new Set<() => void>();
const hingeProperties = ['x', 'y', 'width', 'height'] as const;

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function parse(value: unknown): MobileWindowInfo | null {
  if (!record(value) || !finite(value.width) || !finite(value.height) || value.width <= 0 || value.height <= 0) {
    return null;
  }
  const { width, height, rotation } = value;
  const orientation = width > height ? 'landscape' : 'portrait';
  if (value.orientation !== orientation) return null;
  if (rotation !== 0 && rotation !== 90 && rotation !== 180 && rotation !== 270) return null;
  let fold: MobileFoldInfo | null = null;
  if (value.fold !== null) {
    if (!record(value.fold)) return null;
    const feature = value.fold;
    if (!finite(feature.x) || !finite(feature.y) || !finite(feature.width) || !finite(feature.height)) return null;
    if (feature.x < 0 || feature.y < 0 || feature.width < 0 || feature.height < 0) return null;
    // Division by density can introduce a subpixel rounding difference at a window edge.
    if (feature.x + feature.width > width + 0.000001 || feature.y + feature.height > height + 0.000001) return null;
    if (feature.orientation !== 'horizontal' && feature.orientation !== 'vertical') return null;
    if (feature.orientation === 'horizontal' ? feature.width <= 0 : feature.height <= 0) return null;
    if (feature.state !== 'flat' && feature.state !== 'half-opened') return null;
    if (typeof feature.separating !== 'boolean' || typeof feature.occluding !== 'boolean') return null;
    fold = Object.freeze({
      x: feature.x,
      y: feature.y,
      width: feature.width,
      height: feature.height,
      orientation: feature.orientation,
      state: feature.state,
      separating: feature.separating,
      occluding: feature.occluding,
    });
  }
  return Object.freeze({ width, height, orientation, rotation, fold });
}

function applyLayout(info: MobileWindowInfo): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.dataset.mobileOrientation = info.orientation;
  root.dataset.mobileFold = info.fold?.state ?? 'none';
  if (info.fold) {
    root.dataset.mobileFoldOrientation = info.fold.orientation;
    root.dataset.mobileFoldSeparating = String(info.fold.separating);
  } else {
    delete root.dataset.mobileFoldOrientation;
    delete root.dataset.mobileFoldSeparating;
  }
  let paneLeft = 0;
  let paneRight = 0;
  if (info.fold?.orientation === 'vertical' && (info.fold.separating || info.fold.occluding)) {
    const rightWidth = info.width - info.fold.x - info.fold.width;
    if (info.fold.x >= rightWidth) paneRight = info.width - info.fold.x;
    else paneLeft = info.fold.x + info.fold.width;
  }
  root.style.setProperty('--mobile-pane-left', `${paneLeft}px`);
  root.style.setProperty('--mobile-pane-right', `${paneRight}px`);
  for (const property of hingeProperties) {
    if (info.fold) root.style.setProperty(`--mobile-hinge-${property}`, `${info.fold[property]}px`);
    else root.style.removeProperty(`--mobile-hinge-${property}`);
  }
}

/** Accepts validated native or simulated profiles; malformed profiles leave the cached snapshot untouched. */
export function acceptMobileWindowInfo(value: unknown): boolean {
  const next = parse(value);
  if (!next) return false;
  if (JSON.stringify(snapshot) === JSON.stringify(next)) return true;
  snapshot = next;
  applyLayout(next);
  for (const listener of listeners) listener();
  return true;
}

/** Stable reference until a valid, changed profile arrives; null until the native ready snapshot. */
export function getMobileWindowInfo(): MobileWindowInfo | null {
  return snapshot;
}

export function subscribeMobileWindow(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function receive(event: Event): void {
  if (event instanceof CustomEvent) acceptMobileWindowInfo(event.detail);
}

/** Install before mobile_ready. Each caller releases its own reference to the native listener. */
export function initializeMobileWindow(): () => void {
  if (typeof window === 'undefined') return () => {};
  if (initializationCount++ === 0) window.addEventListener('dontskb:mobile-window', receive);
  if (snapshot) applyLayout(snapshot);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--initializationCount === 0) window.removeEventListener('dontskb:mobile-window', receive);
  };
}
