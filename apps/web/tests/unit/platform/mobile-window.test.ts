// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest';

let mobile: typeof import('../../../src/platform/mobile-window');
const portrait = { width: 400, height: 800, orientation: 'portrait', rotation: 0, fold: null };
const landscape = { width: 800, height: 400, orientation: 'landscape', rotation: 270, fold: null };
const horizontalFold = {
  x: 0,
  y: 390,
  width: 400,
  height: 20,
  orientation: 'horizontal',
  state: 'half-opened',
  separating: true,
  occluding: true,
};

beforeEach(async () => {
  vi.resetModules();
  mobile = await import('../../../src/platform/mobile-window');
  document.documentElement.removeAttribute('style');
  for (const key of Object.keys(document.documentElement.dataset)) delete document.documentElement.dataset[key];
});

it('selects the larger usable pane around a vertical separating hinge and restores full width on unfold', () => {
  mobile.acceptMobileWindowInfo({
    ...portrait,
    width: 840,
    height: 850,
    fold: {
      ...horizontalFold,
      x: 410,
      y: 0,
      width: 20,
      height: 850,
      orientation: 'vertical',
    },
  });
  expect(document.documentElement.style.getPropertyValue('--mobile-pane-left')).toBe('0px');
  expect(document.documentElement.style.getPropertyValue('--mobile-pane-right')).toBe('430px');
  mobile.acceptMobileWindowInfo({
    ...portrait,
    width: 840,
    height: 850,
    fold: {
      ...horizontalFold,
      x: 300,
      y: 0,
      width: 20,
      height: 850,
      orientation: 'vertical',
    },
  });
  expect(document.documentElement.style.getPropertyValue('--mobile-pane-left')).toBe('320px');
  expect(document.documentElement.style.getPropertyValue('--mobile-pane-right')).toBe('0px');
  mobile.acceptMobileWindowInfo(portrait);
  expect(document.documentElement.style.getPropertyValue('--mobile-pane-left')).toBe('0px');
  expect(document.documentElement.style.getPropertyValue('--mobile-pane-right')).toBe('0px');
});

it('rejects invalid window metrics and preserves the last accepted snapshot', () => {
  expect(mobile.acceptMobileWindowInfo(portrait)).toBe(true);
  const snapshot = mobile.getMobileWindowInfo();
  for (const invalid of [
    null,
    {},
    { ...portrait, width: 0 },
    { ...portrait, height: -1 },
    { ...portrait, width: Infinity },
    { ...portrait, height: NaN },
    { ...portrait, width: '400' },
    { ...portrait, rotation: 45 },
    { ...portrait, orientation: 'landscape' },
    { ...portrait, fold: undefined },
  ]) {
    expect(mobile.acceptMobileWindowInfo(invalid)).toBe(false);
    expect(mobile.getMobileWindowInfo()).toBe(snapshot);
  }
});

it('accepts all display rotations without treating rotation as a window aspect ratio', () => {
  for (const rotation of [0, 90, 180, 270]) {
    expect(mobile.acceptMobileWindowInfo({ ...portrait, rotation })).toBe(true);
    expect(mobile.getMobileWindowInfo()).toEqual({ ...portrait, rotation });
  }
  expect(mobile.acceptMobileWindowInfo(landscape)).toBe(true);
  expect(document.documentElement.dataset.mobileOrientation).toBe('landscape');
});

it('parses horizontal half-open hinges and vertical zero-width flat folds in dp', () => {
  expect(mobile.acceptMobileWindowInfo({ ...portrait, fold: horizontalFold })).toBe(true);
  expect(mobile.getMobileWindowInfo()).toEqual({ ...portrait, fold: horizontalFold });
  expect(document.documentElement.style.getPropertyValue('--mobile-hinge-y')).toBe('390px');
  expect(document.documentElement.dataset.mobileFold).toBe('half-opened');
  const vertical = {
    x: 400,
    y: 0,
    width: 0,
    height: 400,
    orientation: 'vertical',
    state: 'flat',
    separating: false,
    occluding: false,
  };
  expect(mobile.acceptMobileWindowInfo({ ...landscape, fold: vertical })).toBe(true);
  expect(mobile.getMobileWindowInfo()).toEqual({ ...landscape, fold: vertical });
  expect(document.documentElement.dataset.mobileFoldOrientation).toBe('vertical');
  expect(mobile.acceptMobileWindowInfo(landscape)).toBe(true);
  expect(document.documentElement.dataset.mobileFold).toBe('none');
  expect(document.documentElement.style.getPropertyValue('--mobile-hinge-y')).toBe('');
});

it('rejects out-of-window, inverted, point, and unknown folding feature bounds', () => {
  expect(mobile.acceptMobileWindowInfo(portrait)).toBe(true);
  const snapshot = mobile.getMobileWindowInfo();
  for (const patch of [
    { x: -1 },
    { y: 800 },
    { width: 401 },
    { height: -1 },
    { y: Infinity },
    { width: 0, height: 0 },
    { orientation: 'diagonal' },
    { state: 'closed' },
    { separating: 'true' },
    { occluding: 1 },
  ]) {
    expect(mobile.acceptMobileWindowInfo({ ...portrait, fold: { ...horizontalFold, ...patch } })).toBe(false);
    expect(mobile.getMobileWindowInfo()).toBe(snapshot);
  }
});

it('keeps a frozen snapshot stable and notifies subscribers only when window information changes', () => {
  const updates: unknown[] = [];
  const unsubscribe = mobile.subscribeMobileWindow(() => updates.push(mobile.getMobileWindowInfo()));
  const source = { ...portrait, fold: { ...horizontalFold } };
  expect(mobile.acceptMobileWindowInfo(source)).toBe(true);
  const snapshot = mobile.getMobileWindowInfo();
  expect(Object.isFrozen(snapshot)).toBe(true);
  expect(Object.isFrozen((snapshot as { fold: unknown }).fold)).toBe(true);
  source.fold.y = 10;
  expect(mobile.getMobileWindowInfo()).toEqual({ ...portrait, fold: horizontalFold });
  mobile.acceptMobileWindowInfo({ ...portrait, fold: { ...horizontalFold } });
  expect(mobile.getMobileWindowInfo()).toBe(snapshot);
  expect(updates).toHaveLength(1);
  mobile.acceptMobileWindowInfo(landscape);
  expect(updates).toHaveLength(2);
  unsubscribe();
  mobile.acceptMobileWindowInfo(portrait);
  expect(updates).toHaveLength(2);
});

it('handles native custom events only while initialized and ignores malformed events', () => {
  expect(mobile.getMobileWindowInfo()).toBeNull();
  const cleanup = mobile.initializeMobileWindow();
  const otherCleanup = mobile.initializeMobileWindow();
  window.dispatchEvent(new CustomEvent('dontskb:mobile-window', { detail: portrait }));
  expect(mobile.getMobileWindowInfo()).toEqual(portrait);
  cleanup();
  window.dispatchEvent(new Event('dontskb:mobile-window'));
  window.dispatchEvent(new CustomEvent('dontskb:mobile-window', { detail: landscape }));
  expect(mobile.getMobileWindowInfo()).toEqual(landscape);
  otherCleanup();
  window.dispatchEvent(new CustomEvent('dontskb:mobile-window', { detail: portrait }));
  expect(mobile.getMobileWindowInfo()).toEqual(landscape);
});
