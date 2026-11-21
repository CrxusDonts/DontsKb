import { createEditorExtensions } from '@dontskb/editor';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { Editor, EditorContent } from '@tiptap/react';
import { afterEach, expect, it, vi } from 'vitest';
import { authSession } from '../../../../src/features/auth/auth-client';
import { PagePreview } from '../../../../src/features/editor/page-preview';

const javaClient = vi.hoisted(() => ({
  GET: vi.fn(async () => ({
    data: {
      code: 'success',
      desc: '成功',
      data: {
        id: 'doc',
        title: 'Java 页面',
        content: {
          schemaVersion: 4,
          editor: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Java 正文摘要' }] }] },
        },
      },
    },
    response: new Response(null, { status: 200 }),
  })),
}));
vi.mock('../../../../src/app/providers', () => ({
  useBackendClient: () => javaClient,
}));
let editor: Editor;
afterEach(() => {
  editor?.destroy();
  vi.useRealTimers();
});
function setup(
  loader: ReturnType<
    typeof vi.fn<(id: string, signal: AbortSignal) => Promise<{ title: string; content: unknown }>>
  > | null = vi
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
      <PagePreview editor={editor} {...(loader ? { loadDocument: loader } : {})} onOpenDocument={open} />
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
  expect(loader!.mock.calls[0]?.[1].aborted).toBe(true);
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
  expect(loader!.mock.calls[0]?.[1].aborted).toBe(true);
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

it('reads the Java business envelope and native editor content without the retired API', async () => {
  const { anchor } = setup(null);
  fireEvent.focusIn(anchor);
  expect(await screen.findByText('Java 正文摘要')).toBeVisible();
  expect(screen.getByText('Java 页面')).toBeVisible();
});

it('triggers Peek View from the hover card button and on Alt+click without normal navigation', async () => {
  const peek = vi.fn();
  const open = vi.fn();
  const targetId = '00000000-0000-4000-8000-000000000002';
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
              attrs: { targetDocumentId: targetId, targetBlockId: 'blk-2', label: 'Peek Link' },
            },
          ],
        },
      ],
    },
  });
  render(
    <>
      <EditorContent editor={editor} />
      <PagePreview
        editor={editor}
        loadDocument={async () => ({
          title: 'Target',
          content: { type: 'doc', content: [{ type: 'text', text: 'Body' }] },
        })}
        onOpenDocument={open}
        onPeekDocument={peek}
      />
    </>,
  );
  const anchor = editor.view.dom.querySelector('a')!;
  fireEvent.focusIn(anchor);
  await screen.findByText('Body');
  fireEvent.click(screen.getByRole('button', { name: '就地预览' }));
  expect(peek).toHaveBeenCalledWith(targetId, 'blk-2');
  expect(open).not.toHaveBeenCalled();

  peek.mockClear();
  fireEvent.click(anchor, { altKey: true });
  expect(peek).toHaveBeenCalledWith(targetId, 'blk-2');
  expect(open).not.toHaveBeenCalled();
});
