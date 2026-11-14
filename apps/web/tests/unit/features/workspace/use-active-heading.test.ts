// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useActiveHeading } from '../../../../src/features/workspace/panels/use-active-heading';

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

it('observes only while enabled, reuses heading elements on scroll, and discovers new headings', async () => {
  const root = document.createElement('div');
  root.innerHTML =
    '<div class="editor-slot"><div class="document-editor-content"><h2 data-blockid="one">One</h2></div></div>';
  document.body.append(root);
  const slot = root.querySelector('.editor-slot')!;
  const queries = vi.spyOn(slot, 'querySelectorAll');
  const ref = { current: root };
  const rendered = renderHook(({ enabled }) => useActiveHeading(ref, 'doc', enabled), {
    initialProps: { enabled: false },
  });
  act(() => window.dispatchEvent(new Event('scroll')));
  expect(queries).not.toHaveBeenCalled();
  rendered.rerender({ enabled: true });
  await waitFor(() => expect(rendered.result.current).toBe('one'));
  const count = queries.mock.calls.length;
  await act(async () => {
    window.dispatchEvent(new Event('scroll'));
    await new Promise(requestAnimationFrame);
  });
  expect(queries).toHaveBeenCalledTimes(count);
  act(() => {
    slot.querySelector('h2')!.outerHTML = '<h2 data-blockid="two">Two</h2>';
  });
  await waitFor(() => expect(rendered.result.current).toBe('two'));
  rendered.rerender({ enabled: false });
  queries.mockClear();
  await act(async () => {
    window.dispatchEvent(new Event('scroll'));
    await new Promise(requestAnimationFrame);
  });
  expect(queries).not.toHaveBeenCalled();
});

it('highlights the final section when the page ends before it reaches the reading threshold', async () => {
  const root = document.createElement('div');
  root.innerHTML =
    '<div class="editor-slot"><div class="document-editor-content"><h2 data-blockid="first">First</h2><h2 data-blockid="last">Last</h2></div></div>';
  document.body.append(root);
  const headings = root.querySelectorAll('h2');
  vi.spyOn(headings[0]!, 'getBoundingClientRect').mockReturnValue({ top: 100 } as DOMRect);
  vi.spyOn(headings[1]!, 'getBoundingClientRect').mockReturnValue({ top: 700 } as DOMRect);
  const scrollingDescriptor = Object.getOwnPropertyDescriptor(document, 'scrollingElement');
  Object.defineProperty(document, 'scrollingElement', { configurable: true, get: () => document.documentElement });
  vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockReturnValue(1600);
  vi.stubGlobal('innerHeight', 800);
  vi.stubGlobal('scrollY', 800);
  try {
    const { result } = renderHook(() => useActiveHeading({ current: root }, 'doc'));
    await waitFor(() => expect(result.current).toBe('last'));
  } finally {
    vi.unstubAllGlobals();
    if (scrollingDescriptor) Object.defineProperty(document, 'scrollingElement', scrollingDescriptor);
    else Reflect.deleteProperty(document, 'scrollingElement');
  }
});

it('tracks the shell main scroll container and selects the last heading at its end', async () => {
  const root = document.createElement('div');
  root.innerHTML =
    '<header class="workspace-topbar"></header><main><div class="editor-slot"><div class="document-editor-content"><h2 data-blockid="first">First</h2><h2 data-blockid="last">Last</h2></div></div></main>';
  document.body.append(root);
  const main = root.querySelector('main')!;
  const headings = root.querySelectorAll('h2');
  vi.spyOn(main, 'getBoundingClientRect').mockReturnValue({ top: 54, bottom: 792, height: 738 } as DOMRect);
  Object.defineProperties(main, { clientHeight: { value: 738 }, scrollHeight: { value: 1600 } });
  vi.spyOn(headings[0]!, 'getBoundingClientRect').mockReturnValue({ top: 100 } as DOMRect);
  vi.spyOn(headings[1]!, 'getBoundingClientRect').mockReturnValue({ top: 700 } as DOMRect);
  const { result } = renderHook(() => useActiveHeading({ current: root }, 'doc'));
  await waitFor(() => expect(result.current).toBe('first'));
  act(() => {
    main.scrollTop = 862;
    main.dispatchEvent(new Event('scroll'));
  });
  await waitFor(() => expect(result.current).toBe('last'));
});

it('keeps the section at the top of the reading area active when the next heading is visible below', async () => {
  const root = document.createElement('div');
  root.innerHTML =
    '<header data-shell-top-bar></header><main><div class="editor-slot"><div class="document-editor-content"><h2 data-blockid="current">Current</h2><h2 data-blockid="next">Next</h2></div></div></main>';
  document.body.append(root);
  const main = root.querySelector('main')!;
  vi.spyOn(main, 'getBoundingClientRect').mockReturnValue({ top: 54, bottom: 892, height: 838 } as DOMRect);
  vi.spyOn(root.querySelector('header')!, 'getBoundingClientRect').mockReturnValue({ bottom: 54 } as DOMRect);
  const headings = root.querySelectorAll('h2');
  vi.spyOn(headings[0]!, 'getBoundingClientRect').mockReturnValue({ top: 154 } as DOMRect);
  vi.spyOn(headings[1]!, 'getBoundingClientRect').mockReturnValue({ top: 456 } as DOMRect);
  const { result } = renderHook(() => useActiveHeading({ current: root }, 'doc'));
  await waitFor(() => expect(result.current).toBe('current'));
});
