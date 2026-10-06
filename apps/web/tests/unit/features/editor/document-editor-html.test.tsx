import { createEmptyDocument, type EditorDocument } from '@dontskb/editor';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Editor } from '@tiptap/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { authSession } from '../../../../src/features/auth/auth-client';
import { DocumentEditor } from '../../../../src/features/editor/document-editor';

vi.mock('../../../../src/features/html/html-draft-account', () => ({
  getHtmlDraftAccount: async () => 'html-entry-account',
}));

const asset = {
  id: '88888888-8888-4888-8888-888888888888',
  filename: 'content.html',
  mimeType: 'text/html',
  size: 20,
  sha256: 'fixture',
  createdAt: '2026-10-05T00:00:00Z',
};
const textDocument: EditorDocument = {
  type: 'doc',
  content: [
    { type: 'paragraph', attrs: { blockId: 'anchor' }, content: [{ type: 'text', text: '前文后文' }] },
    { type: 'paragraph', attrs: { blockId: 'other' }, content: [{ type: 'text', text: '另一段' }] },
  ],
};
function instance(): Editor {
  return (screen.getByRole('textbox', { name: '正文编辑器' }) as HTMLElement & { editor: Editor }).editor;
}
async function fill() {
  const opener = await screen.findByRole('button', { name: '粘贴代码' });
  fireEvent.click(opener);
  fireEvent.change(await screen.findByLabelText('HTML 代码'), { target: { value: '<h1>交互报告</h1>' } });
  fireEvent.change(screen.getByLabelText('标题'), { target: { value: '报告' } });
}
async function openToolbar() {
  const expand = screen.getByRole('button', { name: '展开编辑工具栏' });
  expect(expand).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(expand);
  fireEvent.click(screen.getByText('插入'));
  fireEvent.click(await screen.findByRole('button', { name: '插入 HTML' }));
}
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  vi.spyOn(authSession, 'createSessionGuard').mockReturnValue(() => true);
});
afterEach(() => vi.restoreAllMocks());

it('keeps slash text on cancellation and confirms HTML plus slash removal in one undo step', async () => {
  const user = userEvent.setup();
  const upload = vi.fn().mockResolvedValue(asset);
  const onChange = vi.fn();
  render(
    <DocumentEditor
      workspaceId="html-slash-workspace"
      documentId="html-slash-document"
      content={createEmptyDocument('anchor')}
      onChange={onChange}
      assetApi={{ upload }}
    />,
  );
  const editor = instance();
  await user.click(editor.view.dom);
  await user.keyboard('/html{Enter}');
  await screen.findByLabelText('HTML 代码');
  expect(editor.getText()).toBe('/html');
  fireEvent.click(screen.getByRole('button', { name: '取消' }));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: '插入 HTML' })).toBeNull());
  expect(editor.getText()).toBe('/html');
  await waitFor(() => expect(document.activeElement).toBe(editor.view.dom));
  act(() => editor.commands.setContent(createEmptyDocument('anchor')));
  await user.click(editor.view.dom);
  await user.keyboard('/html{Enter}');
  await fill();
  fireEvent.click(screen.getByRole('button', { name: '插入文章' }));
  await waitFor(() => expect(editor.getJSON().content?.some(node => node.type === 'htmlEmbed')).toBe(true));
  expect(editor.getText()).not.toContain('/html');
  act(() => editor.commands.undo());
  expect(editor.getText()).toBe('/html');
  expect(editor.getJSON().content?.some(node => node.type === 'htmlEmbed')).toBe(false);
  expect(upload).toHaveBeenCalledTimes(1);
});

it('maps the captured toolbar selection through intervening text transactions', async () => {
  render(
    <DocumentEditor
      workspaceId="html-map-workspace"
      documentId="html-map-document"
      content={textDocument}
      onChange={() => {}}
      assetApi={{ upload: async () => asset }}
    />,
  );
  const editor = instance();
  act(() => editor.commands.setTextSelection(3));
  await openToolbar();
  await fill();
  act(() => editor.commands.insertContentAt(1, '更早的内容'));
  fireEvent.click(screen.getByRole('button', { name: '插入文章' }));
  await waitFor(() => expect(editor.getJSON().content?.some(node => node.type === 'htmlEmbed')).toBe(true));
  const blocks = editor.getJSON().content!;
  const html = blocks.findIndex(node => node.type === 'htmlEmbed');
  expect(
    blocks
      .slice(0, html)
      .flatMap(node => node.content ?? [])
      .map(node => ('text' in node ? (node.text ?? '') : ''))
      .join(''),
  ).toBe('更早的内容前文');
  expect(
    blocks
      .slice(html + 1)
      .flatMap(node => node.content ?? [])
      .map(node => ('text' in node ? (node.text ?? '') : ''))
      .join(''),
  ).toBe('后文另一段');
});

it('refuses a deleted insertion anchor while retaining the confirmed source for retry', async () => {
  const upload = vi.fn().mockResolvedValue(asset);
  render(
    <DocumentEditor
      workspaceId="html-delete-workspace"
      documentId="html-delete-document"
      content={textDocument}
      onChange={() => {}}
      assetApi={{ upload }}
    />,
  );
  const editor = instance();
  act(() => editor.commands.setTextSelection(3));
  await openToolbar();
  await fill();
  act(() => editor.commands.deleteRange({ from: 0, to: editor.state.doc.firstChild!.nodeSize }));
  fireEvent.click(screen.getByRole('button', { name: '插入文章' }));
  expect(await screen.findByText(/插入位置已失效/)).toBeVisible();
  expect(editor.getJSON().content?.some(node => node.type === 'htmlEmbed')).toBe(false);
  expect(screen.getByLabelText('HTML 代码')).toHaveValue('<h1>交互报告</h1>');
  expect(upload).toHaveBeenCalledTimes(1);
});

it.each(['document', 'readonly'] as const)(
  'refuses a late completed upload after changing the %s target',
  async change => {
    let complete!: (value: typeof asset) => void;
    const upload = () =>
      new Promise<typeof asset>(resolve => {
        complete = resolve;
      });
    const props = {
      workspaceId: 'html-late-workspace-' + change,
      documentId: 'first',
      content: textDocument,
      onChange: vi.fn(),
      assetApi: { upload },
    };
    const result = render(<DocumentEditor {...props} />);
    await openToolbar();
    await fill();
    fireEvent.click(screen.getByRole('button', { name: '插入文章' }));
    await screen.findByRole('button', { name: '正在上传…' });
    result.rerender(
      <DocumentEditor
        {...props}
        documentId={change === 'document' ? 'second' : 'first'}
        editable={change !== 'readonly'}
      />,
    );
    await act(async () => complete(asset));
    expect(
      instance()
        .getJSON()
        .content?.some(node => node.type === 'htmlEmbed'),
    ).toBe(false);
    expect(screen.queryByRole('dialog', { name: '插入 HTML' })).toBeNull();
  },
);

it('routes a dropped HTML file through the dialog without uploading an attachment first', async () => {
  const upload = vi.fn().mockResolvedValue(asset);
  render(
    <DocumentEditor
      workspaceId="html-drop-workspace"
      documentId="html-drop-document"
      content={textDocument}
      onChange={() => {}}
      assetApi={{ upload }}
    />,
  );
  const editor = instance();
  vi.spyOn(editor.view, 'posAtCoords').mockReturnValue({ pos: 3, inside: 0 });
  const source = new TextEncoder().encode('<h1>拖入 HTML</h1>');
  const file = new File([source], 'report.html', { type: 'text/html' });
  Object.defineProperty(file, 'arrayBuffer', { value: async () => source.buffer });
  fireEvent.drop(editor.view.dom, {
    dataTransfer: { files: [file], getData: () => '', types: ['Files'] },
    clientX: 1,
    clientY: 1,
  });
  await screen.findByDisplayValue('<h1>拖入 HTML</h1>');
  expect(screen.getByRole('region', { name: 'HTML 预览' })).toBeVisible();
  expect(upload).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '插入文章' }));
  await waitFor(() => expect(editor.getJSON().content?.some(node => node.type === 'htmlEmbed')).toBe(true));
  expect(editor.getJSON().content?.some(node => node.type === 'attachment')).toBe(false);
});

it('maps a dropped-file bookmark while its original bytes are still being read', async () => {
  render(
    <DocumentEditor
      workspaceId="html-delayed-drop-workspace"
      documentId="html-delayed-drop-document"
      content={textDocument}
      onChange={() => {}}
      assetApi={{ upload: async () => asset }}
    />,
  );
  const editor = instance();
  vi.spyOn(editor.view, 'posAtCoords').mockReturnValue({ pos: 3, inside: 0 });
  const bytes = new TextEncoder().encode('<h1>慢读取</h1>');
  let complete!: (value: ArrayBuffer) => void;
  const file = new File([bytes], 'slow.html', { type: 'text/html' });
  Object.defineProperty(file, 'arrayBuffer', {
    value: () =>
      new Promise<ArrayBuffer>(resolve => {
        complete = resolve;
      }),
  });
  fireEvent.drop(editor.view.dom, {
    dataTransfer: { files: [file], getData: () => '', types: ['Files'] },
    clientX: 1,
    clientY: 1,
  });
  act(() => editor.commands.insertContentAt(1, '早'));
  await act(async () => complete(bytes.buffer));
  await screen.findByDisplayValue('<h1>慢读取</h1>');
  fireEvent.click(screen.getByRole('button', { name: '插入文章' }));
  await waitFor(() => expect(editor.getJSON().content?.some(node => node.type === 'htmlEmbed')).toBe(true));
  const blocks = editor.getJSON().content!;
  const html = blocks.findIndex(node => node.type === 'htmlEmbed');
  expect(
    blocks
      .slice(0, html)
      .flatMap(node => node.content ?? [])
      .map(node => ('text' in node ? (node.text ?? '') : ''))
      .join(''),
  ).toBe('早前文');
});

it('keeps immediate typing after HTML confirmation in its own undo event', async () => {
  render(
    <DocumentEditor
      workspaceId="html-history-workspace"
      documentId="html-history-document"
      content={textDocument}
      onChange={() => {}}
      assetApi={{ upload: async () => asset }}
    />,
  );
  const editor = instance();
  const initialDocument = editor.getJSON();
  act(() => editor.commands.setTextSelection(3));
  await openToolbar();
  await fill();
  fireEvent.click(screen.getByRole('button', { name: '插入文章' }));
  await waitFor(() => expect(editor.getJSON().content?.some(node => node.type === 'htmlEmbed')).toBe(true));
  const htmlDocument = editor.getJSON();
  act(() => editor.commands.insertContent('x'));
  expect(editor.getText()).toContain('x');
  act(() => editor.commands.undo());
  expect(editor.getJSON()).toEqual(htmlDocument);
  act(() => editor.commands.undo());
  expect(editor.getJSON()).toEqual(initialDocument);
});

it('asks before replacing an unfinished insertion draft with a dropped HTML file', async () => {
  const upload = vi.fn().mockResolvedValue(asset);
  render(
    <DocumentEditor
      workspaceId="html-choice-workspace"
      documentId="html-choice-document"
      content={textDocument}
      onChange={() => {}}
      assetApi={{ upload }}
    />,
  );
  const editor = instance();
  await openToolbar();
  await fill();
  fireEvent.click(screen.getByRole('button', { name: '取消' }));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: '插入 HTML' })).toBeNull());
  vi.spyOn(editor.view, 'posAtCoords').mockReturnValue({ pos: 3, inside: 0 });
  const bytes = new TextEncoder().encode('<h1>新拖入的文件</h1>');
  const file = new File([bytes], 'new-report.html', { type: 'text/html' });
  Object.defineProperty(file, 'arrayBuffer', { value: async () => bytes.buffer });
  fireEvent.drop(editor.view.dom, {
    dataTransfer: { files: [file], getData: () => '', types: ['Files'] },
    clientX: 1,
    clientY: 1,
  });
  expect(await screen.findByText('发现未完成草稿')).toBeVisible();
  expect(screen.getByRole('button', { name: '插入文章' })).toBeDisabled();
  expect(screen.getByLabelText('HTML 代码')).toHaveValue('<h1>交互报告</h1>');
  fireEvent.click(screen.getByRole('button', { name: '使用拖入文件（替换当前草稿）' }));
  await screen.findByDisplayValue('<h1>新拖入的文件</h1>');
  fireEvent.click(screen.getByRole('button', { name: '插入文章' }));
  await waitFor(() => expect(editor.getJSON().content?.some(node => node.type === 'htmlEmbed')).toBe(true));
  const reader = new FileReader();
  const uploaded = new Promise<string>(resolve => {
    reader.onload = () => resolve(String(reader.result));
  });
  reader.readAsText(upload.mock.calls[0]![0] as File);
  expect(await uploaded).toBe('<h1>新拖入的文件</h1>');
});
