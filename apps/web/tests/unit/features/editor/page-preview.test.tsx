import { createEditorExtensions } from '@dontskb/editor';
import { Editor, EditorContent } from '@tiptap/react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { authSession } from '../../../../src/features/auth/auth-client';
import { PagePreview } from '../../../../src/features/editor/page-preview';

let editor: Editor;
afterEach(() => {
  editor?.destroy();
  vi.useRealTimers();
});
function setup(
  loader = vi
    .fn()
    .mockResolvedValue({ title: 'Target', content: { type: 'doc', content: [{ type: 'text', text: 'Summary' }] } }),
) {
  editor = new Editor({
    extensions: createEditorExtensions(),
    content: {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            {
              type: 'internalLink',
              attrs: { targetDocumentId: '00000000-0000-4000-8000-000000000001', targetBlockId: null, label: 'Link' },
            },
          ],
        },
      ],
    },
  });
  const open = vi.fn();
  render(
    <>
      <EditorContent editor={editor} />
      <PagePreview editor={editor} loadDocument={loader} onOpenDocument={open} />
    </>,
  );
  const anchor = editor.view.dom.querySelector('a')!;
  return { anchor, loader, open };
}
it('delays hover and renders plain text, then opens explicitly', async () => {
  vi.useFakeTimers();
  const { anchor, loader, open } = setup();
  fireEvent.mouseOver(anchor);
  expect(loader).not.toHaveBeenCalled();
  await act(async () => {
    vi.advanceTimersByTime(300);
  });
  expect(screen.getByText('Summary')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '打开页面' }));
  expect(open).toHaveBeenCalledWith('00000000-0000-4000-8000-000000000001', undefined);
});
it('opens on focus and Escape returns focus without reopening', async () => {
  const { anchor } = setup();
  fireEvent.focusIn(anchor);
  await screen.findByText('Summary');
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(anchor).toHaveFocus();
});
it('aborts and ignores a superseded request', async () => {
  let resolve!: (value: unknown) => void;
  const loader = vi
    .fn()
    .mockImplementationOnce(
      () =>
        new Promise(r => {
          resolve = r;
        }),
    )
    .mockResolvedValue({ title: 'New', content: { type: 'doc' } });
  const { anchor } = setup(loader);
  fireEvent.focusIn(anchor);
  const second = anchor.cloneNode() as HTMLElement;
  second.dataset.targetDocumentId = 'second';
  editor.view.dom.append(second);
  fireEvent.focusIn(second);
  await screen.findByText('New');
  expect(loader.mock.calls[0]?.[1].aborted).toBe(true);
  await act(async () => resolve({ title: 'Old', content: { type: 'doc' } }));
  expect(screen.queryByText('Old')).not.toBeInTheDocument();
});

it('clears private content and aborts requests on logout', async () => {
  let onAuth!: (event: 'signed-in' | 'signed-out') => void;
  const handlers: ((event: 'signed-in' | 'signed-out') => void)[] = [];
  const subscription = vi.spyOn(authSession, 'subscribe').mockImplementation(listener => {
    handlers.push(listener);
    return () => {};
  });
  const { anchor, loader } = setup();
  fireEvent.focusIn(anchor);
  await screen.findByText('Summary');
  onAuth = event => {
    for (const handler of handlers) handler(event);
  };
  act(() => onAuth('signed-out'));
  expect(screen.queryByText('Summary')).not.toBeInTheDocument();
  expect(loader.mock.calls[0]?.[1].aborted).toBe(true);
  subscription.mockRestore();
});
it('intercepts touch click before editor navigation and retains normal clicks', async () => {
  const { anchor, open } = setup();
  const navigate = vi.fn((event: MouseEvent) => event.preventDefault());
  editor.view.dom.addEventListener('click', navigate);
  const touch = new Event('pointerdown', { bubbles: true });
  Object.defineProperty(touch, 'pointerType', { value: 'touch' });
  fireEvent(anchor, touch);
  fireEvent.click(anchor);
  await screen.findByText('Summary');
  expect(navigate).not.toHaveBeenCalled();
  expect(open).not.toHaveBeenCalled();
  fireEvent.click(anchor);
  expect(navigate).toHaveBeenCalledTimes(1);
});
it('allows entering the card and retries a failed request', async () => {
  const loader = vi
    .fn()
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValue({ title: 'Recovered', content: { type: 'doc' } });
  const { anchor } = setup(loader);
  fireEvent.focusIn(anchor);
  fireEvent.click(await screen.findByRole('button', { name: '重试' }));
  await screen.findByText('Recovered');
  vi.useFakeTimers();
  const dialog = screen.getByRole('dialog');
  fireEvent.mouseOut(anchor, { relatedTarget: dialog });
  fireEvent.mouseEnter(dialog);
  await act(async () => vi.advanceTimersByTime(500));
  expect(dialog).toBeVisible();
});
