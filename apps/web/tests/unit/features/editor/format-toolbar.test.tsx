import { render, screen, fireEvent } from '@testing-library/react';
import { Editor } from '@tiptap/react';
import { createEditorExtensions, parseEditorDocument } from '@dontskb/editor';
import { afterEach, expect, it, vi } from 'vitest';
import { FormatToolbar } from '../../../../src/features/editor/format-toolbar';
let editor: Editor;
afterEach(() => editor?.destroy());
it('formats the retained selection, clears marks and inserts a table from the header', async () => {
  editor = new Editor({ extensions: createEditorExtensions(), content: '<p>hello world</p>' });
  editor.commands.setTextSelection({ from: 1, to: 6 });
  render(<FormatToolbar editor={editor} isComposing={() => false} requestAsset={() => {}} />);
  fireEvent.click(screen.getByRole('button', { name: '下划线' }));
  expect(editor.isActive('underline')).toBe(true);
  fireEvent.click(screen.getByText('颜色'));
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
  fireEvent.click(screen.getByRole('button', { name: '加粗' }));
  expect(editor.getHTML()).not.toContain('<strong>');
});

it('does not evaluate closed menu commands until the menu opens', async () => {
  editor = new Editor({ extensions: createEditorExtensions(), content: '<p>hello</p>' });
  const commands = editor.can.bind(editor);
  const insertTable = vi.fn(() => true);
  vi.spyOn(editor, 'can').mockImplementation(() => ({ ...commands(), insertTable }));
  render(<FormatToolbar editor={editor} isComposing={() => false} requestAsset={() => {}} />);
  expect(insertTable).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('插入'));
  expect(await screen.findByRole('button', { name: '插入表格' })).toBeEnabled();
  expect(insertTable).toHaveBeenCalled();
});
