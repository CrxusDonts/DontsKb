import { createMemoryHistory } from '@tanstack/react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createAppRouter } from '../../../src/app/app';

const routers: ReturnType<typeof createAppRouter>[] = [];
let reduced = false;
beforeEach(() => {
  reduced = false;
  vi.stubGlobal('matchMedia', () => ({ matches: reduced, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal('CSS', { supports: () => true });
  Object.defineProperty(document, 'startViewTransition', { configurable: true, value: vi.fn() });
});
afterEach(() => {
  for (const router of routers.splice(0)) router.history.destroy();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(document, 'startViewTransition');
});
function transitions() {
  const router = createAppRouter({ history: createMemoryHistory(), sessionAuth: { hasSession: async () => true } });
  routers.push(router);
  return router.options.defaultViewTransition;
}
function change(from: string, to: string) {
  return {
    fromLocation: { pathname: from.split('?')[0], href: from },
    toLocation: { pathname: to.split('?')[0], href: to },
    pathChanged: from.split('?')[0] !== to.split('?')[0],
    hrefChanged: from !== to,
    hashChanged: false,
  } as never;
}
it('transitions workspace page and deliberate settings/conversation changes, leaving searches and focus navigation immediate', () => {
  const options = transitions();
  expect(options).toEqual({ types: expect.any(Function) });
  if (!options || typeof options !== 'object' || typeof options.types !== 'function')
    throw Error('Missing workspace transitions');
  expect(options.types(change('/', '/captures'))).toEqual(['workspace']);
  expect(options.types(change('/agent?c=a', '/agent?c=b'))).toEqual(['workspace']);
  expect(options.types(change('/settings?section=models', '/settings?section=general'))).toEqual(['workspace']);
  expect(options.types(change('/captures?query=a', '/captures?query=ab'))).toBe(false);
  expect(options.types(change('/agent?c=a', '/agent?c=a&task=t'))).toBe(false);
  expect(options.types(change('/login', '/agent'))).toBe(false);
});
it('respects the current reduced-motion preference', () => {
  const options = transitions();
  if (!options || typeof options !== 'object' || typeof options.types !== 'function')
    throw Error('Missing workspace transitions');
  reduced = true;
  expect(options.types(change('/agent', '/captures'))).toBe(false);
});
it('uses ordinary navigation when the browser lacks typed view transitions', () => {
  vi.stubGlobal('CSS', { supports: () => false });
  expect(transitions()).toBe(false);
});
