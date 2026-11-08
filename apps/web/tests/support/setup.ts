import '@testing-library/jest-dom/vitest';
import 'fake-indexeddb/auto';

Object.defineProperty(window, 'scrollTo', {
  configurable: true,
  value: () => undefined,
});

Object.defineProperty(document, 'elementFromPoint', {
  configurable: true,
  value: () => document.querySelector('[contenteditable="true"]'),
});

const emptyDomRect = {
  bottom: 0,
  height: 0,
  left: 0,
  right: 0,
  top: 0,
  width: 0,
  x: 0,
  y: 0,
  toJSON: () => ({}),
};

Object.defineProperties(Range.prototype, {
  getBoundingClientRect: {
    configurable: true,
    value: () => emptyDomRect,
  },
  getClientRects: {
    configurable: true,
    value: () => ({
      item: () => null,
      length: 0,
      [Symbol.iterator]: function* iterator() {},
    }),
  },
});

// Browser APIs used by accessible popup primitives; jsdom has no layout/pointer capture.
for (const method of ['scrollIntoView', 'setPointerCapture', 'releasePointerCapture'] as const) {
  if (!HTMLElement.prototype[method])
    Object.defineProperty(HTMLElement.prototype, method, { configurable: true, writable: true, value: () => {} });
}
if (!HTMLElement.prototype.hasPointerCapture)
  Object.defineProperty(HTMLElement.prototype, 'hasPointerCapture', {
    configurable: true,
    writable: true,
    value: () => false,
  });

// cmdk observes its result list; jsdom does not calculate element sizes.
if (!globalThis.ResizeObserver) {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}
