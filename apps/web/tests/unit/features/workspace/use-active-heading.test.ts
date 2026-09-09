// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useActiveHeading } from '../../../../src/features/workspace/use-active-heading';

afterEach(() => { document.body.innerHTML = ''; vi.restoreAllMocks(); });

it('observes only while enabled, reuses heading elements on scroll, and discovers new headings', async () => {
  const root = document.createElement('div');
  root.innerHTML = '<div class="editor-slot"><div class="document-editor-content"><h2 data-blockid="one">One</h2></div></div>';
  document.body.append(root);
  const slot = root.querySelector('.editor-slot')!;
  const queries = vi.spyOn(slot, 'querySelectorAll');
  const ref = { current: root };
  const rendered = renderHook(({ enabled }) => useActiveHeading(ref, 'doc', enabled), { initialProps: { enabled: false } });
  act(() => window.dispatchEvent(new Event('scroll')));
  expect(queries).not.toHaveBeenCalled();
  rendered.rerender({ enabled: true });
  await waitFor(() => expect(rendered.result.current).toBe('one'));
  const count = queries.mock.calls.length;
  await act(async () => { window.dispatchEvent(new Event('scroll')); await new Promise(requestAnimationFrame); });
  expect(queries).toHaveBeenCalledTimes(count);
  act(() => { slot.querySelector('h2')!.outerHTML = '<h2 data-blockid="two">Two</h2>'; });
  await waitFor(() => expect(rendered.result.current).toBe('two'));
  rendered.rerender({ enabled: false });
  queries.mockClear();
  await act(async () => { window.dispatchEvent(new Event('scroll')); await new Promise(requestAnimationFrame); });
  expect(queries).not.toHaveBeenCalled();
});
