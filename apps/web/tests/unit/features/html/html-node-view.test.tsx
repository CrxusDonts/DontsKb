import { createEditorExtensions, type EditorDocument, type HtmlEmbedAttributes } from '@dontskb/editor';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Editor, EditorContent } from '@tiptap/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AssetContentProvider, createAssetContent } from '../../../../src/features/assets/asset-content';
import { nativeContent, toDocumentSnapshot } from '../../../../src/features/documents/document-contract';
import { createHtmlNodeViewExtension } from '../../../../src/features/html/html-node-view';
import { HtmlPreviewPolicyProvider } from '../../../../src/features/html/html-preview-policy';
import { HtmlServicesProvider } from '../../../../src/features/html/html-services';

const replacement = {
  blockId: 'other-block',
  assetId: '22222222-2222-4222-8222-222222222222',
  filename: 'new.html',
  mimeType: 'text/html',
  size: 17,
  title: '新 HTML',
  caption: '新说明',
  height: 540,
  externalResources: false,
} satisfies HtmlEmbedAttributes;
let submit: (() => Promise<void>) | undefined;
let beforeClose: () => Promise<void> = async () => {};
vi.mock('../../../../src/features/html/html-dialog', () => ({
  rememberHtmlDialogTrigger: () => {},
  HtmlDialog: ({
    onSubmit,
    onClose,
  }: {
    onSubmit: (attrs: HtmlEmbedAttributes, draft: never) => Promise<void> | void;
    onClose: () => void;
  }) => {
    submit = async () => {
      await onSubmit(replacement, undefined as never);
      await beforeClose();
      onClose();
    };
    return <div role="dialog" aria-label="HTML 编辑夹具" />;
  },
}));
vi.mock('../../../../src/features/html/html-preview', () => ({
  HtmlPreview: ({ source, active = true }: { source: string; active?: boolean }) =>
    active ? <iframe title="HTML 预览夹具" data-source={source} /> : <p>预览已暂停</p>,
}));
vi.mock('../../../../src/features/auth/auth-client', () => ({
  authenticatedFetch: vi.fn(),
  authSession: { subscribe: () => () => {}, createSessionGuard: () => () => true },
}));

const original: HtmlEmbedAttributes = {
  blockId: 'html-block',
  assetId: '11111111-1111-4111-8111-111111111111',
  filename: 'old.html',
  mimeType: 'text/html',
  size: 17,
  title: '报告',
  caption: '说明',
  height: 420,
  externalResources: true,
};
let editor: Editor | undefined;
const release = vi.fn();
let logout = () => {};
const assets = createAssetContent({
  access: { load: async () => new Blob(['<h1>原始 HTML</h1>'], { type: 'text/html' }) },
  fetch: vi.fn(),
  createObjectURL: () => 'blob:html-fixture',
  revokeObjectURL: release,
  subscribe: listener => {
    logout = () => listener('signed-out');
    return () => {};
  },
});
const services = {
  workspaceId: 'workspace',
  documentId: 'document',
  assetApi: { upload: vi.fn() },
  onPending: vi.fn(),
};
function mount(
  editable = true,
  manualPreview = false,
  content: EditorDocument = { type: 'doc', content: [{ type: 'htmlEmbed', attrs: original }] },
) {
  editor = new Editor({
    extensions: [
      ...createEditorExtensions().filter(extension => extension.name !== 'htmlEmbed'),
      createHtmlNodeViewExtension(),
    ],
    editable,
    content,
  });
  return render(
    <AssetContentProvider value={assets}>
      <HtmlServicesProvider value={services}>
        <HtmlPreviewPolicyProvider value={manualPreview ? 'manual' : 'automatic'}>
          <EditorContent editor={editor ?? null} />
        </HtmlPreviewPolicyProvider>
      </HtmlServicesProvider>
    </AssetContentProvider>,
  );
}
beforeEach(() => {
  submit = undefined;
  beforeClose = async () => {};
  release.mockClear();
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('<h1>原始 HTML</h1>')),
  );
});
afterEach(() => {
  act(() => editor?.destroy());
  editor = undefined;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('HTML node view', () => {
  it('loads a document whose HTML block has no caption', async () => {
    const { caption: _caption, ...withoutCaption } = original;
    const { content } = toDocumentSnapshot({
      id: 'document',
      ownerId: 'workspace',
      title: '旧图',
      revision: 1,
      createdAt: '2025-01-01T00:00:00Z',
      updatedAt: '2025-01-01T00:00:00Z',
      content: nativeContent({ type: 'doc', content: [{ type: 'htmlEmbed', attrs: withoutCaption }] }),
    });
    mount(true, false, content);
    await screen.findByTitle('HTML 预览夹具');
    expect(editor?.getJSON().content?.[0]?.attrs?.caption).toBeNull();
  });

  it('reads private bytes, releases temporary URL, preserves iframe across source toggle and pauses runtime', async () => {
    mount();
    const iframe = await screen.findByTitle('HTML 预览夹具');
    expect(iframe).toHaveAttribute('data-source', '<h1>原始 HTML</h1>');
    await waitFor(() => expect(release).toHaveBeenCalledWith('blob:html-fixture'));
    await userEvent.click(screen.getByRole('button', { name: '源码' }));
    expect(iframe).not.toBeVisible();
    expect(screen.getByRole('textbox', { name: 'HTML 源码' })).toHaveValue('<h1>原始 HTML</h1>');
    await userEvent.click(screen.getByRole('button', { name: '预览' }));
    expect(screen.getByTitle('HTML 预览夹具')).toBe(iframe);
    expect(iframe).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'HTML 更多操作' }));
    await userEvent.click(screen.getByRole('menuitem', { name: '暂停预览' }));
    expect(screen.queryByTitle('HTML 预览夹具')).toBeNull();
  });

  it('replaces only the current block and makes the replacement one undo step', async () => {
    mount();
    await screen.findByTitle('HTML 预览夹具');
    await userEvent.click(screen.getByRole('button', { name: '编辑 HTML' }));
    await act(async () => submit?.());
    expect(editor?.getJSON().content?.[0]?.attrs).toMatchObject({ ...replacement, blockId: original.blockId });
    act(() => editor?.commands.undo());
    expect(editor?.getJSON().content?.[0]?.attrs).toMatchObject(original);
  });

  it('keeps the dialog alive after replacement until draft cleanup closes it', async () => {
    mount();
    await screen.findByTitle('HTML 预览夹具');
    await userEvent.click(screen.getByRole('button', { name: '编辑 HTML' }));
    let finish!: () => void;
    beforeClose = () =>
      new Promise<void>(resolve => {
        finish = resolve;
      });
    let saving: Promise<void> | undefined;
    await act(async () => {
      saving = submit?.();
    });
    expect(screen.getByRole('dialog', { name: 'HTML 编辑夹具' })).toBeInTheDocument();
    await act(async () => {
      finish();
      await saving;
    });
    expect(screen.queryByRole('dialog', { name: 'HTML 编辑夹具' })).toBeNull();
  });

  it('rejects a late replacement after its node was removed', async () => {
    mount();
    await screen.findByTitle('HTML 预览夹具');
    await userEvent.click(screen.getByRole('button', { name: '编辑 HTML' }));
    const late = submit;
    act(() => editor?.commands.deleteRange({ from: 0, to: 1 }));
    const snapshot = editor?.getJSON();
    await expect(late?.()).rejects.toThrow();
    expect(editor?.getJSON()).toEqual(snapshot);
  });

  it('keeps history read-only and clears loaded source on logout', async () => {
    mount(false);
    await screen.findByTitle('HTML 预览夹具');
    expect(screen.queryByRole('button', { name: '编辑 HTML' })).toBeNull();
    expect(screen.queryByRole('spinbutton', { name: 'HTML 高度' })).toBeNull();
    act(logout);
    await waitFor(() => expect(screen.queryByTitle('HTML 预览夹具')).toBeNull());
    expect(screen.queryByRole('textbox', { name: 'HTML 源码' })).toBeNull();
  });

  it('downloads the original UTF-8 bytes and filename including a BOM', async () => {
    const bytes = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode('<h1>原始 HTML</h1>\r\n')]);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(bytes)),
    );
    let downloaded: Blob | undefined;
    let filename = '';
    const BrowserURL = URL;
    vi.stubGlobal(
      'URL',
      class extends BrowserURL {
        static createObjectURL(blob: Blob) {
          downloaded = blob;
          return 'blob:html-download';
        }
        static revokeObjectURL() {}
      },
    );
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      filename = this.download;
    });
    mount();
    await screen.findByTitle('HTML 预览夹具');
    await userEvent.click(screen.getByRole('button', { name: 'HTML 更多操作' }));
    await userEvent.click(screen.getByRole('menuitem', { name: '下载 old.html' }));
    expect(filename).toBe('old.html');
    expect(downloaded).toBeDefined();
    const content = await new Promise<ArrayBuffer>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.onerror = () => reject(reader.error);
      reader.readAsArrayBuffer(downloaded!);
    });
    expect(new Uint8Array(content)).toEqual(bytes);
  });

  it('rejects a replacement from the previous document context', async () => {
    const mounted = mount();
    await screen.findByTitle('HTML 预览夹具');
    await userEvent.click(screen.getByRole('button', { name: '编辑 HTML' }));
    const late = submit;
    mounted.rerender(
      <AssetContentProvider value={assets}>
        <HtmlServicesProvider value={{ ...services, documentId: 'another-document' }}>
          <EditorContent editor={editor ?? null} />
        </HtmlServicesProvider>
      </AssetContentProvider>,
    );
    const snapshot = editor?.getJSON();
    await expect(late?.()).rejects.toThrow();
    expect(editor?.getJSON()).toEqual(snapshot);
  });

  it('bounds the saved height and creates an isolated undo step', async () => {
    mount();
    await screen.findByTitle('HTML 预览夹具');
    await userEvent.click(screen.getByLabelText('HTML设置'));
    fireEvent.change(screen.getByRole('spinbutton', { name: 'HTML块高度' }), { target: { value: '2000' } });
    fireEvent.blur(screen.getByRole('spinbutton', { name: 'HTML块高度' }));
    expect(editor?.getJSON().content?.[0]?.attrs?.blockHeight).toBe(1600);
    expect(editor?.getJSON().content?.[0]?.attrs?.height).toBe(420);
    act(() => editor?.commands.undo());
    expect(editor?.getJSON().content?.[0]?.attrs?.height).toBe(420);
    expect(editor?.getJSON().content?.[0]?.attrs?.blockHeight).toBeNull();
  });
});

it('does not run HTML in an approval preview until the user explicitly activates it', async () => {
  mount(false, true);
  await screen.findByText('预览已暂停');
  expect(screen.queryByTitle('HTML 预览夹具')).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'HTML 更多操作' }));
  await userEvent.click(screen.getByRole('menuitem', { name: '重新运行预览' }));
  expect(await screen.findByTitle('HTML 预览夹具')).toBeVisible();
});
