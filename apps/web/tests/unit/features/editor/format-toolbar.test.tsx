import { createEditorExtensions, createEmptyDocument, parseEditorDocument } from '@dontskb/editor';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Editor } from '@tiptap/react';
import { useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { DocumentEditor } from '../../../../src/features/editor/document-editor';
import {
  EditorToolbarHost,
  FormatToolbar,
  FormatToolbarView,
  type ToolbarBinding,
} from '../../../../src/features/editor/format-toolbar';

let editor: Editor;
afterEach(() => editor?.destroy());
it('formats the retained selection, clears marks and inserts a table from the header', async () => {
  editor = new Editor({ extensions: createEditorExtensions(), content: '<p>hello world</p>' });
  editor.commands.setTextSelection({ from: 1, to: 6 });
  render(<FormatToolbar editor={editor} isComposing={() => false} requestAsset={() => {}} />);
  fireEvent.click(screen.getByRole('button', { name: '展开编辑工具栏' }));
  fireEvent.click(screen.getByText('更多'));
  fireEvent.click(await screen.findByRole('button', { name: '下划线' }));
  expect(editor.isActive('underline')).toBe(true);
  fireEvent.click(screen.getByText('更多'));
  fireEvent.click(await screen.findByRole('button', { name: '文字色：蓝色' }));
  expect(editor.getAttributes('textColor').color).toBe('#245ea8');
  expect(() => parseEditorDocument(editor.getJSON())).not.toThrow();
  fireEvent.click(screen.getByText('更多'));
  fireEvent.click(await screen.findByRole('button', { name: '清除文字格式' }));
  expect(editor.state.doc.firstChild?.firstChild?.marks).toHaveLength(0);
  editor.commands.setTextSelection(12);
  fireEvent.click(screen.getByText('插入'));
  fireEvent.click(await screen.findByRole('button', { name: '插入表格' }));
  expect(editor.getHTML()).toContain('<table');
});
it('does not apply formatting during composition', () => {
  editor = new Editor({ extensions: createEditorExtensions(), content: '<p>hello</p>' });
  editor.commands.setTextSelection({ from: 1, to: 6 });
  render(<FormatToolbar editor={editor} isComposing={() => true} requestAsset={() => {}} />);
  fireEvent.click(screen.getByRole('button', { name: '展开编辑工具栏' }));
  fireEvent.click(screen.getByRole('button', { name: '加粗' }));
  expect(editor.getHTML()).not.toContain('<strong>');
});

it('does not evaluate closed menu commands until the menu opens', async () => {
  editor = new Editor({ extensions: createEditorExtensions(), content: '<p>hello</p>' });
  const commands = editor.can.bind(editor);
  const insertTable = vi.fn(() => true);
  vi.spyOn(editor, 'can').mockImplementation(() => ({ ...commands(), insertTable }));
  render(<FormatToolbar editor={editor} isComposing={() => false} requestAsset={() => {}} />);
  fireEvent.click(screen.getByRole('button', { name: '展开编辑工具栏' }));
  expect(insertTable).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('插入'));
  expect(await screen.findByRole('button', { name: '插入表格' })).toBeEnabled();
  expect(insertTable).toHaveBeenCalled();
});

it('hides editing controls while unbinding an old editor and restores them for the next document', async () => {
  const onChange = vi.fn();
  const content = createEmptyDocument('toolbar-block');
  function Workspace({
    id,
    editable = true,
    preview = false,
  }: {
    id: string | null;
    editable?: boolean;
    preview?: boolean;
  }) {
    const [binding, setBinding] = useState<ToolbarBinding | null>(null);
    return (
      <EditorToolbarHost.Provider value={setBinding}>
        <FormatToolbarView binding={binding} />
        {id ? (
          <DocumentEditor
            showToolbar
            key={id}
            documentId={id}
            content={content}
            onChange={onChange}
            editable={editable}
          />
        ) : null}
        {preview ? (
          <DocumentEditor content={content} onChange={onChange} editable={false} ariaLabel="历史预览" />
        ) : null}
      </EditorToolbarHost.Provider>
    );
  }
  const { rerender } = render(<Workspace id="first" />);
  fireEvent.click(screen.getByRole('button', { name: '展开编辑工具栏' }));
  const bold = screen.getByRole('button', { name: '加粗' });
  await waitFor(() => expect(bold).toBeEnabled());
  fireEvent.click(screen.getByText('插入'));
  expect(await screen.findByRole('button', { name: '插入表格' })).toBeVisible();
  rerender(<Workspace id={null} />);
  expect(screen.queryByRole('group', { name: '编辑工具栏' })).toBeNull();
  expect(screen.queryByRole('button', { name: '插入表格' })).toBeNull();
  expect(onChange).not.toHaveBeenCalled();
  rerender(<Workspace id="second" editable={false} />);
  expect(screen.queryByRole('group', { name: '编辑工具栏' })).toBeNull();
  rerender(<Workspace id="second" />);
  fireEvent.click(await screen.findByRole('button', { name: '展开编辑工具栏' }));
  const secondBold = await screen.findByRole('button', { name: '加粗' });
  await waitFor(() => expect(secondBold).toBeEnabled());
  expect(screen.getAllByRole('group', { name: '编辑工具栏' })).toHaveLength(1);
  expect(onChange).not.toHaveBeenCalled();
  rerender(<Workspace id="second" preview />);
  expect(secondBold).toBeEnabled();
  expect(screen.getAllByRole('group', { name: '编辑工具栏' })).toHaveLength(1);
  rerender(<Workspace id="second" />);
  expect(bold).toBeEnabled();
});

it('only applies commands to the newly bound editor', () => {
  const first = new Editor({ extensions: createEditorExtensions(), content: '<p>first</p>' });
  editor = new Editor({ extensions: createEditorExtensions(), content: '<p>second</p>' });
  first.commands.setTextSelection({ from: 1, to: 6 });
  editor.commands.setTextSelection({ from: 1, to: 7 });
  const props = { isComposing: () => false, requestAsset: () => {} };
  const { rerender } = render(<FormatToolbarView binding={{ ...props, editor: first }} />);
  rerender(<FormatToolbarView binding={null} />);
  act(() => first.destroy());
  rerender(<FormatToolbarView binding={{ ...props, editor }} />);
  fireEvent.click(screen.getByRole('button', { name: '展开编辑工具栏' }));
  fireEvent.click(screen.getByRole('button', { name: '加粗' }));
  expect(editor.getHTML()).toContain('<strong>second</strong>');
});

it('keeps the fixed toolbar empty in browse mode because selection actions live beside the selection', () => {
  editor = new Editor({ extensions: createEditorExtensions(), content: '<p>hello world</p>' });
  editor.setEditable(false, false);
  editor.commands.setTextSelection({ from: 1, to: 12 });
  render(
    <FormatToolbarView
      binding={{
        editor,
        enabled: false,
        documentId: 'doc-1',
        isComposing: () => false,
        requestAsset: () => undefined,
      }}
    />,
  );
  expect(screen.queryByRole('group', { name: '编辑工具栏' })).not.toBeInTheDocument();
  expect(screen.queryByRole('group', { name: '阅读工具' })).not.toBeInTheDocument();
  expect(screen.queryByText('更多')).not.toBeInTheDocument();
  expect(screen.queryByText('插入')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '交给助手' })).not.toBeInTheDocument();
});

it('closes editing popovers after entering browse mode', () => {
  editor = new Editor({ extensions: createEditorExtensions(), content: '<p>hello world</p>' });
  editor.commands.setTextSelection({ from: 1, to: 6 });
  const binding = {
    editor,
    documentId: 'doc-1',
    isComposing: () => false,
    requestAsset: () => undefined,
  };
  const rendered = render(<FormatToolbarView binding={{ ...binding, enabled: true }} />);
  fireEvent.click(screen.getByRole('button', { name: '展开编辑工具栏' }));

  fireEvent.click(screen.getByRole('button', { name: '添加或编辑链接' }));
  expect(screen.getByRole('dialog', { name: '编辑链接' })).toBeVisible();

  act(() => editor.setEditable(false, false));
  rendered.rerender(<FormatToolbarView binding={{ ...binding, enabled: false }} />);

  expect(screen.queryByRole('dialog', { name: '编辑链接' })).not.toBeInTheDocument();
});

it('hides a previously collapsed editing toolbar in browse mode', async () => {
  editor = new Editor({ extensions: createEditorExtensions(), content: '<p>hello world</p>' });
  const binding = {
    editor,
    documentId: 'doc-1',
    isComposing: () => false,
    requestAsset: () => undefined,
  };
  const rendered = render(<FormatToolbarView binding={{ ...binding, enabled: true }} />);
  fireEvent.click(screen.getByRole('button', { name: '展开编辑工具栏' }));

  fireEvent.click(screen.getByText('更多'));
  fireEvent.click(await screen.findByRole('button', { name: '收起编辑工具栏' }));

  act(() => editor.setEditable(false, false));
  rendered.rerender(<FormatToolbarView binding={{ ...binding, enabled: false }} />);

  expect(screen.queryByRole('button', { name: '展开编辑工具栏' })).not.toBeInTheDocument();
  expect(screen.queryByRole('group', { name: '编辑工具栏' })).not.toBeInTheDocument();
});

it('keeps advanced commands behind More and formats the original selection', async () => {
  editor = new Editor({ extensions: createEditorExtensions(), content: '<p>hello world</p>' });
  editor.commands.setTextSelection({ from: 1, to: 6 });
  render(<FormatToolbar editor={editor} isComposing={() => false} requestAsset={() => {}} />);
  fireEvent.click(screen.getByRole('button', { name: '展开编辑工具栏' }));
  expect(screen.queryByText('颜色')).not.toBeInTheDocument();
  expect(screen.queryByText('对齐')).not.toBeInTheDocument();
  expect(screen.queryByText('列表')).not.toBeInTheDocument();
  fireEvent.click(screen.getByText('更多'));
  fireEvent.click(await screen.findByRole('button', { name: '居中对齐' }));
  expect(editor.getAttributes('paragraph').textAlign).toBe('center');
  expect(editor.state.selection).toMatchObject({ from: 1, to: 6 });
});

it('starts collapsed and protects the retained selection when revealing commands', () => {
  editor = new Editor({ extensions: createEditorExtensions(), content: '<p>hello world</p>' });
  editor.commands.setTextSelection({ from: 1, to: 6 });
  render(<FormatToolbar editor={editor} isComposing={() => false} requestAsset={() => {}} />);
  const reveal = screen.getByRole('button', { name: '展开编辑工具栏' });
  expect(reveal).toHaveAttribute('aria-expanded', 'false');
  expect(screen.queryByRole('button', { name: '加粗' })).not.toBeInTheDocument();
  expect(fireEvent.mouseDown(reveal)).toBe(false);
  fireEvent.click(reveal);
  const bold = screen.getByRole('button', { name: '加粗' });
  expect(fireEvent.mouseDown(bold)).toBe(false);
  fireEvent.click(bold);
  expect(editor.state.selection).toMatchObject({ from: 1, to: 6 });
  expect(editor.getHTML()).toContain('<strong>hello</strong>');
});
