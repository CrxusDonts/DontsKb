'use client';

/**
 * Cuelark motion: lightweight CSS & Web Animations API (WAAPI) layer shared by Agent components.
 *
 *   --cl-motion   0 = off · 1 = default · 1.5 = expressive. Read from the nearest element, so a subtree
 *                 can calm down or liven up. `prefers-reduced-motion: reduce` always wins (scale 0).
 *
 * The scale multiplies amplitude (distance, overshoot, rotation), not duration, so expressive motion
 * still feels quick, and every animation becomes a no-op when motion is off.
 */
import * as React from 'react';

export const EASE_CUE = 'cubic-bezier(0.23, 1, 0.32, 1)';
export const EASE_CUE_SNAP = 'cubic-bezier(0.25, 1.4, 0.4, 1)';

export interface MotionFromVars {
  opacity?: number | undefined;
  x?: number | undefined;
  y?: number | undefined;
  xPercent?: number | undefined;
  yPercent?: number | undefined;
  scale?: number | undefined;
  rotate?: number | undefined;
}

export interface MotionTimingVars {
  /** Duration in seconds (default 0.4). */
  duration?: number | undefined;
  /** Delay in seconds (default 0). */
  delay?: number | undefined;
  /** Per-item stagger in seconds (default 0.04 for enterChildren). */
  stagger?: number | undefined;
  /** CSS easing string (default EASE_CUE). */
  easing?: string | undefined;
}

export function motionScale(el?: Element | null): number {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return 0;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return 0;
  const raw = getComputedStyle(el ?? document.documentElement).getPropertyValue('--cl-motion');
  const value = Number.parseFloat(raw);
  return Number.isFinite(value) ? Math.max(0, value) : 1;
}

/** Safely runs Web Animations API on `el`, returning `null` in environments without WAAPI or when motion is off. */
export function waapiAnimate(
  el: Element | null | undefined,
  keyframes: Keyframe[] | PropertyIndexedKeyframes,
  options: KeyframeAnimationOptions,
  scale = motionScale(el),
): Animation | null {
  if (!el || scale === 0 || typeof el.animate !== 'function') return null;
  try {
    return el.animate(keyframes, options);
  } catch {
    return null;
  }
}

function buildKeyframes(from: MotionFromVars): [Keyframe, Keyframe] {
  const start: Keyframe = {};
  const end: Keyframe = {};
  if (from.opacity !== undefined) {
    start.opacity = from.opacity;
    end.opacity = 1;
  }
  const transforms: string[] = [];
  if (from.x !== undefined) transforms.push(`translateX(${from.x}px)`);
  if (from.y !== undefined) transforms.push(`translateY(${from.y}px)`);
  if (from.xPercent !== undefined) transforms.push(`translateX(${from.xPercent}%)`);
  if (from.yPercent !== undefined) transforms.push(`translateY(${from.yPercent}%)`);
  if (from.scale !== undefined) transforms.push(`scale(${from.scale})`);
  if (from.rotate !== undefined) transforms.push(`rotate(${from.rotate}deg)`);
  if (transforms.length > 0) {
    start.transform = transforms.join(' ');
    end.transform = 'none';
  }
  return [start, end];
}

/**
 * The signature press feedback: a thin ring that ripples out from the pointer and fades.
 * The host needs `position: relative` and `overflow: hidden`.
 */
export function cuePing(host: HTMLElement, event: { clientX: number; clientY: number }) {
  const scale = motionScale(host);
  if (scale === 0 || typeof host.animate !== 'function') return;
  const rect = host.getBoundingClientRect();
  const x = event.clientX ? event.clientX - rect.left : rect.width / 2;
  const y = event.clientY ? event.clientY - rect.top : rect.height / 2;
  const size = Math.hypot(Math.max(x, rect.width - x), Math.max(y, rect.height - y)) * 2;
  const ring = document.createElement('span');
  ring.setAttribute('aria-hidden', 'true');
  ring.dataset.slot = 'ping';
  Object.assign(ring.style, {
    position: 'absolute',
    left: `${x}px`,
    top: `${y}px`,
    width: `${size}px`,
    height: `${size}px`,
    marginLeft: `${-size / 2}px`,
    marginTop: `${-size / 2}px`,
    borderRadius: '9999px',
    border: '1.5px solid var(--signal, currentColor)',
    pointerEvents: 'none',
  });
  host.appendChild(ring);
  const anim = waapiAnimate(
    ring,
    [
      { transform: 'scale(0.1)', opacity: 0.5 },
      { transform: 'scale(1)', opacity: 0 },
    ],
    { duration: (0.55 + 0.1 * scale) * 1000, easing: EASE_CUE, fill: 'forwards' },
    scale,
  );
  if (!anim) {
    ring.remove();
    return;
  }
  anim.addEventListener('finish', () => ring.remove(), { once: true });
  anim.addEventListener('cancel', () => ring.remove(), { once: true });
}

const SIDE_OFFSET: Record<string, [number, number]> = { top: [0, 5], bottom: [0, -5], left: [5, 0], right: [-5, 0] };

/**
 * Overlay entrance (tooltips, popovers, menus, selects): springs out of the side it is anchored to,
 * reading Radix's `data-side`. Pass it as a ref callback; exits stay on CSS so Radix can await them.
 */
export function popIn(node: HTMLElement | null) {
  // Radix marks tooltips opened during the skip-delay window: those appear instantly, which makes a toolbar feel fast.
  if (node?.dataset.state === 'instant-open') return;
  const [x, y] = SIDE_OFFSET[node?.dataset.side ?? 'bottom'] ?? [0, 0];
  enterOnce(node, s => ({ opacity: 0, scale: 1 - 0.04 * s, x: x * s, y: y * s }), { duration: 0.18 });
}

const entered = new WeakSet<Element>();

/**
 * Entrance that runs exactly once per element and always lands on explicit resting values, then hands the
 * styles back to CSS. Safe as a ref callback even if React attaches the ref more than once.
 */
export function enterOnce(node: Element | null, from: (scale: number) => MotionFromVars, vars: MotionTimingVars = {}) {
  if (!node || entered.has(node)) return;
  entered.add(node);
  const scale = motionScale(node);
  if (!scale) return;
  const keyframes = buildKeyframes(from(scale));
  const delayMs = (vars.delay ?? 0) * 1000;
  waapiAnimate(
    node,
    keyframes,
    {
      duration: (vars.duration ?? 0.4) * 1000,
      delay: delayMs,
      easing: vars.easing ?? EASE_CUE,
      fill: delayMs > 0 ? 'backwards' : 'none',
    },
    scale,
  );
}

/** Staggered entrance for a set of children, with the same explicit resting values. */
export function enterChildren(targets: ArrayLike<Element>, from: MotionFromVars, vars: MotionTimingVars = {}) {
  if (!targets.length) return;
  const first = targets[0];
  const scale = motionScale(first);
  if (!scale) return;
  const keyframes = buildKeyframes(from);
  const durationMs = (vars.duration ?? 0.4) * 1000;
  const baseDelayMs = (vars.delay ?? 0) * 1000;
  const staggerMs = (vars.stagger ?? 0.04) * 1000;
  const easing = vars.easing ?? EASE_CUE;
  for (let i = 0; i < targets.length; i += 1) {
    const el = targets[i];
    if (!el) continue;
    const delay = baseDelayMs + i * staggerMs;
    waapiAnimate(el, keyframes, { duration: durationMs, delay, easing, fill: delay > 0 ? 'backwards' : 'none' }, scale);
  }
}

/** Crop marks close in on an element (it needs the `cue-marks` utility): a registration "lock". */
export function marksIn(node: HTMLElement, delay = 0) {
  const scale = motionScale(node);
  if (!scale || typeof requestAnimationFrame !== 'function') return;
  const enabled = Number.parseFloat(getComputedStyle(node).getPropertyValue('--cl-marks'));
  if (!enabled) return;
  const startGap = 4 + 14 * scale;
  const endGap = 4;
  const durationMs = 600;
  const delayMs = delay * 1000;
  const startAt = performance.now() + delayMs;
  node.style.setProperty('--cl-mark-gap', `${startGap}px`);
  const step = (now: number) => {
    if (!node.isConnected) return;
    if (now < startAt) {
      requestAnimationFrame(step);
      return;
    }
    const t = Math.min(1, (now - startAt) / durationMs);
    const eased = 1 - (1 - t) ** 3;
    const gap = startGap + (endGap - startGap) * eased;
    node.style.setProperty('--cl-mark-gap', `${gap}px`);
    if (t < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/**
 * Runs `onChange` whenever an attribute on the element changes (e.g. Radix's `data-state`), so motion
 * follows state no matter whether it changed from a click, the keyboard or a controlled prop.
 */
export function useAttributeCue<T extends HTMLElement>(
  ref: React.RefObject<T | null>,
  attribute: string,
  onChange: (value: string | null, el: T) => void,
) {
  const callback = React.useRef(onChange);
  callback.current = onChange;
  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let last = el.getAttribute(attribute);
    const observer = new MutationObserver(() => {
      const value = el.getAttribute(attribute);
      if (value === last) return;
      last = value;
      callback.current(value, el);
    });
    observer.observe(el, { attributes: true, attributeFilter: [attribute] });
    return () => observer.disconnect();
  }, [ref, attribute]);
}

/** Combines a local ref with the one passed in props (React 19 passes `ref` as a regular prop). */
export function useMergedRef<T>(...refs: (React.Ref<T> | undefined)[]): React.RefCallback<T> {
  return React.useCallback((node: T | null) => {
    for (const ref of refs) {
      if (typeof ref === 'function') ref(node);
      else if (ref) (ref as React.RefObject<T | null>).current = node;
    }
  }, refs);
}

/** A brief signal-colored halo around an element: "this just changed" (a tool finished, a task completed). */
export function flash(node: Element | null) {
  waapiAnimate(
    node,
    [
      { boxShadow: '0 0 0 0px color-mix(in oklch, var(--signal) 55%, transparent)' },
      { boxShadow: '0 0 0 6px color-mix(in oklch, var(--signal) 0%, transparent)' },
    ],
    { duration: 700, easing: EASE_CUE },
  );
}

/** An elastic pop for status marks (checks, badges) as they appear. */
export function pop(node: Element | null, from = 0.5) {
  waapiAnimate(
    node,
    [
      { transform: `scale(${from})`, opacity: 0 },
      { transform: 'scale(1.06)', opacity: 1, offset: 0.65 },
      { transform: 'scale(1)', opacity: 1 },
    ],
    { duration: 420, easing: EASE_CUE },
  );
}
