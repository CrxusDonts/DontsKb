import { createEditorExtensions, type EditorDocument } from '@dontskb/editor';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Editor, EditorContent } from '@tiptap/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AssetContentProvider, createAssetContent } from '../../../../src/features/assets/asset-content';
import {
  createAssetNodeViewExtensions,
  ImageReplacementServicesProvider,
} from '../../../../src/features/assets/asset-node-view';

let fail = false;
const blobs = new Map<string, Blob>();
const signals: AbortSignal[] = [];
const mediaListeners = new Set<(event: 'signed-out') => void>();
const logoutMedia = () => {
  for (const listener of mediaListeners) listener('signed-out');
};
const contentClient = createAssetContent({
  fetch: async (_input, init) => {
    if (init?.signal) signals.push(init.signal);
    return new Response('exact bytes', { status: fail ? 503 : 200 });
  },
  createObjectURL: blob => {
    const url = `blob:asset-${blobs.size}`;
    blobs.set(url, blob);
    return url;
  },
  revokeObjectURL: url => {
    blobs.delete(url);
  },
  subscribe: listener => {
    mediaListeners.add(listener);
    return () => {
      mediaListeners.delete(listener);
    };
  },
});

beforeEach(() => {
  fail = false;
  blobs.clear();
  signals.length = 0;
});

function extensions() {
  return [
    ...createEditorExtensions().filter(extension => extension.name !== 'assetImage' && extension.name !== 'attachment'),
    ...createAssetNodeViewExtensions(),
  ];
}

let editor: Editor | undefined;

afterEach(() => {
  act(() => editor?.destroy());
  editor = undefined;
  vi.restoreAllMocks();
});

describe('asset node views', () => {
  it('replaces metadata preserving identity, caption and layout as one undo step', async () => {
    const original = {
      blockId: 'image',
      assetId: '11111111-1111-4111-8111-111111111111',
      filename: 'old.png',
      mimeType: 'image/png',
      size: 10,
      alt: '保留说明',
      widthPercent: 50,
      alignment: 'center',
    };
    editor = new Editor({
      extensions: extensions(),
      content: { type: 'doc', content: [{ type: 'assetImage', attrs: original }] },
    });
    const metadata = {
      id: '22222222-2222-4222-8222-222222222222',
      filename: 'new.png',
      mimeType: 'image/png',
      size: 20,
      sha256: 'fixture',
      createdAt: new Date().toISOString(),
    };
    const pending = vi.fn();
    render(
      <AssetContentProvider value={contentClient}>
        <ImageReplacementServicesProvider
          value={{ assetApi: { upload: vi.fn().mockResolvedValue(metadata) }, onPending: pending }}
        >
          <EditorContent editor={editor} />
        </ImageReplacementServicesProvider>
      </AssetContentProvider>,
    );
    await userEvent.click(screen.getByRole('button', { name: '图片设置' }));
    expect(screen.getByLabelText('图片替代文字')).toHaveValue('保留说明');
    fireEvent.change(screen.getByLabelText('替换图片文件'), {
      target: { files: [new File(['png'], 'new.png', { type: 'image/png' })] },
    });
    await waitFor(() => expect(editor!.getJSON().content?.[0]?.attrs?.assetId).toBe(metadata.id));
    expect(editor.getJSON().content?.[0]?.attrs).toMatchObject({
      ...original,
      assetId: metadata.id,
      filename: 'new.png',
      size: 20,
    });
    expect(pending).toHaveBeenCalledWith('image', true);
    expect(pending).toHaveBeenLastCalledWith('image', false);
    act(() => {
      editor!.commands.undo();
    });
    expect(editor.getJSON().content?.[0]?.attrs).toMatchObject(original);
  });
  it.each(['unmount', 'signout', 'remove', 'services'] as const)(
    'does not publish a late replacement after %s',
    async reason => {
      const original = {
        blockId: 'image',
        assetId: '11111111-1111-4111-8111-111111111111',
        filename: 'old.png',
        mimeType: 'image/png',
        size: 10,
        alt: '',
      };
      editor = new Editor({
        extensions: extensions(),
        content: { type: 'doc', content: [{ type: 'assetImage', attrs: original }] },
      });
      let finish!: (value: import('../../../../src/features/assets/asset-api').AssetMetadata) => void;
      let signal: AbortSignal | undefined;
      const upload = vi.fn((_file: File, uploadSignal?: AbortSignal) => {
        signal = uploadSignal;
        return new Promise<import('../../../../src/features/assets/asset-api').AssetMetadata>(resolve => {
          finish = resolve;
        });
      });
      const pending = vi.fn();
      const mounted = render(
        <AssetContentProvider value={contentClient}>
          <ImageReplacementServicesProvider value={{ assetApi: { upload }, onPending: pending }}>
            <EditorContent editor={editor} />
          </ImageReplacementServicesProvider>
        </AssetContentProvider>,
      );
      await userEvent.click(screen.getByRole('button', { name: '图片设置' }));
      fireEvent.change(screen.getByLabelText('替换图片文件'), {
        target: { files: [new File(['png'], 'new.png', { type: 'image/png' })] },
      });
      if (reason === 'unmount') mounted.unmount();
      else if (reason === 'signout') act(logoutMedia);
      else if (reason === 'services') {
        mounted.rerender(
          <AssetContentProvider value={contentClient}>
            <ImageReplacementServicesProvider value={{ assetApi: { upload: vi.fn() }, onPending: vi.fn() }}>
              <EditorContent editor={editor} />
            </ImageReplacementServicesProvider>
          </AssetContentProvider>,
        );
        await waitFor(() => expect(screen.getByRole('button', { name: '替换图片' })).toBeEnabled());
      } else
        act(() => {
          editor!.commands.deleteRange({ from: 0, to: 1 });
        });
      await waitFor(() => expect(signal?.aborted).toBe(true));
      expect(pending).toHaveBeenLastCalledWith('image', false);
      const before = editor.getJSON();
      await act(async () => {
        finish({
          id: '22222222-2222-4222-8222-222222222222',
          filename: 'new.png',
          mimeType: 'image/png',
          size: 20,
          sha256: 'fixture',
          createdAt: new Date().toISOString(),
        });
      });
      expect(editor.getJSON()).toEqual(before);
    },
  );
  it.each([true, false])(
    'displays signed images, bounds automatic retries and clears them on logout (editable=%s)',
    async editable => {
      let serial = 0;
      const imageSource = vi.fn<(assetId: string, signal: AbortSignal, refresh?: boolean) => Promise<string>>(
        async () => `https://storage.test/image?grant=${++serial}`,
      );
      let logout = () => {};
      const createObjectURL = vi.fn(() => 'blob:unexpected');
      const client = createAssetContent({
        access: { imageSource, load: vi.fn() },
        fetch: vi.fn(),
        createObjectURL,
        revokeObjectURL: vi.fn(),
        subscribe: listener => {
          logout = () => listener('signed-out');
          return () => {};
        },
      });
      editor = new Editor({
        extensions: extensions(),
        editable,
        content: {
          type: 'doc',
          content: [
            {
              type: 'assetImage',
              attrs: {
                blockId: 'image',
                assetId: '11111111-1111-4111-8111-111111111111',
                filename: 'diagram.png',
                mimeType: 'image/png',
                size: 10,
                alt: 'diagram',
              },
            },
          ],
        },
      });
      render(
        <AssetContentProvider value={client}>
          <EditorContent editor={editor} />
        </AssetContentProvider>,
      );
      const first = await screen.findByRole('img');
      expect(first).toHaveAttribute('src', 'https://storage.test/image?grant=1');
      expect(first).toHaveAttribute('crossorigin', 'anonymous');
      expect(first).toHaveAttribute('referrerpolicy', 'no-referrer');
      fireEvent.error(first);
      await waitFor(() => expect(screen.getByRole('img')).toHaveAttribute('src', 'https://storage.test/image?grant=2'));
      expect(imageSource.mock.calls[1]?.[2]).toBe(true);
      fireEvent.error(screen.getByRole('img'));
      expect(await screen.findByRole('alert')).toHaveTextContent('无法加载图片');
      expect(imageSource).toHaveBeenCalledTimes(2);
      await userEvent.click(screen.getByRole('button', { name: '重试' }));
      expect(await screen.findByRole('img')).toHaveAttribute('src', 'https://storage.test/image?grant=3');
      expect(JSON.stringify(editor.getJSON())).not.toContain('storage.test');
      expect(createObjectURL).not.toHaveBeenCalled();
      act(logout);
      await waitFor(() => expect(screen.queryByRole('img')).not.toBeInTheDocument());
    },
  );
  it('renders a protected image with its block id and persists the editable description as alt', async () => {
    const content: EditorDocument = {
      type: 'doc',
      content: [
        {
          type: 'assetImage',
          attrs: {
            blockId: 'image-block',
            assetId: '11111111-1111-4111-8111-111111111111',
            filename: 'diagram.png',
            mimeType: 'image/png',
            size: 2048,
            alt: '',
          },
        },
      ],
    };
    editor = new Editor({ extensions: extensions(), content });
    const mounted = render(
      <AssetContentProvider value={contentClient}>
        <EditorContent editor={editor} />
      </AssetContentProvider>,
    );

    expect(editor.getHTML()).not.toContain('src=');
    expect(editor.getHTML()).toContain('data-asset-id=');
    const figure = screen.getByRole('figure');
    expect(figure).toHaveAttribute('data-blockid', 'image-block');
    expect(await screen.findByRole('img')).toHaveAttribute('src', 'blob:asset-0');

    await userEvent.click(screen.getByRole('button', { name: '图片设置' }));
    await userEvent.type(screen.getByRole('textbox', { name: '图片替代文字' }), '系统结构图');

    expect(editor.getJSON().content?.[0]?.attrs?.alt).toBe('系统结构图');
    expect(screen.getByRole('img')).toHaveAttribute('alt', '系统结构图');
    mounted.unmount();
    expect(blobs.size).toBe(0);
    expect(signals[0]?.aborted).toBe(true);
  });

  it('downloads original filename and bytes without navigating to a raw API link', async () => {
    const content: EditorDocument = {
      type: 'doc',
      content: [
        {
          type: 'attachment',
          attrs: {
            blockId: 'attachment-block',
            assetId: '22222222-2222-4222-8222-222222222222',
            filename: 'notes.txt',
            mimeType: 'text/plain',
            size: 2048,
            alt: null,
          },
        },
      ],
    };
    editor = new Editor({ extensions: extensions(), content });
    render(
      <AssetContentProvider value={contentClient}>
        <EditorContent editor={editor} />
      </AssetContentProvider>,
    );

    const attachment = screen.getByRole('group', { name: '附件 notes.txt' });
    expect(attachment).toHaveAttribute('data-blockid', 'attachment-block');
    expect(attachment).toHaveTextContent('2 KB');
    let downloaded: { filename: string; bytes: Promise<string> } | undefined;
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      downloaded = { filename: this.download, bytes: blobs.get(this.href)!.text() };
    });
    await userEvent.click(screen.getByRole('button', { name: '下载 notes.txt' }));
    await waitFor(() => expect(downloaded?.filename).toBe('notes.txt'));
    expect(await downloaded!.bytes).toBe('exact bytes');
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    await waitFor(() => expect(blobs.size).toBe(0));
    expect(attachment.textContent).not.toContain('/var/');
  });

  it('offers image retry after failure and removes private media on logout', async () => {
    fail = true;
    editor = new Editor({
      extensions: extensions(),
      editable: false,
      content: {
        type: 'doc',
        content: [
          {
            type: 'assetImage',
            attrs: {
              blockId: 'image',
              assetId: '11111111-1111-4111-8111-111111111111',
              filename: 'diagram.png',
              mimeType: 'image/png',
              size: 10,
              alt: 'diagram',
            },
          },
        ],
      },
    });
    render(
      <AssetContentProvider value={contentClient}>
        <EditorContent editor={editor} />
      </AssetContentProvider>,
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('重试');
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    fail = false;
    await userEvent.click(screen.getByRole('button', { name: '重试' }));
    expect(await screen.findByRole('img')).toHaveAttribute('src', 'blob:asset-0');
    act(() => logoutMedia());
    await waitFor(() => expect(screen.queryByRole('img')).not.toBeInTheDocument());
    expect(blobs.size).toBe(0);
  });
  it('aborts an unmounted image load and never creates an object URL for its late response', async () => {
    let finish = (_response: Response) => {};
    let signal: AbortSignal | null | undefined;
    const delayed = createAssetContent({
      fetch: async (_input, init) => {
        signal = init?.signal;
        return new Promise<Response>(resolve => {
          finish = resolve;
        });
      },
      createObjectURL: blob => {
        blobs.set('blob:late', blob);
        return 'blob:late';
      },
      revokeObjectURL: url => {
        blobs.delete(url);
      },
      subscribe: () => () => {},
    });
    editor = new Editor({
      extensions: extensions(),
      content: {
        type: 'doc',
        content: [
          {
            type: 'assetImage',
            attrs: {
              blockId: 'image',
              assetId: '11111111-1111-4111-8111-111111111111',
              filename: 'diagram.png',
              mimeType: 'image/png',
              size: 10,
              alt: '',
            },
          },
        ],
      },
    });
    const mounted = render(
      <AssetContentProvider value={delayed}>
        <EditorContent editor={editor} />
      </AssetContentProvider>,
    );
    expect(screen.getByRole('status')).toHaveTextContent('正在加载');
    mounted.unmount();
    expect(signal?.aborted).toBe(true);
    await act(async () => {
      finish(new Response('late image'));
    });
    expect(blobs.size).toBe(0);
  });
  it('cancels an active attachment download on logout and never clicks a late Blob URL', async () => {
    let finish!: (response: Response) => void;
    let logout = () => {};
    let downloadSignal: AbortSignal | null | undefined;
    const createObjectURL = vi.fn(() => 'blob:late-download');
    const delayed = createAssetContent({
      fetch: async (_input, init) => {
        downloadSignal = init?.signal;
        return new Promise<Response>(resolve => {
          finish = resolve;
        });
      },
      createObjectURL,
      revokeObjectURL: vi.fn(),
      subscribe: listener => {
        logout = () => listener('signed-out');
        return () => {};
      },
    });
    editor = new Editor({
      extensions: extensions(),
      content: {
        type: 'doc',
        content: [
          {
            type: 'attachment',
            attrs: {
              blockId: 'attachment',
              assetId: '22222222-2222-4222-8222-222222222222',
              filename: 'private.txt',
              mimeType: 'text/plain',
              size: 10,
              alt: null,
            },
          },
        ],
      },
    });
    render(
      <AssetContentProvider value={delayed}>
        <EditorContent editor={editor} />
      </AssetContentProvider>,
    );
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    await userEvent.click(screen.getByRole('button', { name: '下载 private.txt' }));
    expect(screen.getByRole('button', { name: '下载 private.txt' })).toBeDisabled();
    act(() => logout());
    expect(downloadSignal?.aborted).toBe(true);
    await act(async () => {
      finish(new Response('private bytes'));
    });
    expect(createObjectURL).not.toHaveBeenCalled();
    expect(click).not.toHaveBeenCalled();
  });
});
