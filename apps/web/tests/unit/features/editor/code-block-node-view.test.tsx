import { createEditorExtensions, type EditorDocument } from '@dontskb/editor';
import { Editor, EditorContent } from '@tiptap/react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createCodeBlockNodeViewExtension } from '../../../../src/features/editor/code-block-node-view';

const codeText = 'const ready: boolean = true;\nconsole.log(ready);';
const content: EditorDocument = {
  type: 'doc',
  content: [{
    type: 'codeBlock',
    attrs: { blockId: 'code-block-stable', language: 'typescript' },
    content: [{ type: 'text', text: codeText }],
  }],
};

let editor: Editor | undefined;

function createEditor(editable = true, document: EditorDocument = content) {
  editor = new Editor({
    extensions: createEditorExtensions({ codeBlock: createCodeBlockNodeViewExtension() }),
    content: document,
    editable,
  });
  render(<EditorContent editor={editor} />);
  return editor;
}

afterEach(() => {
  editor?.destroy();
  editor = undefined;
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
});

describe('code block node view', () => {
  it('changes language without touching literal code or its stable block id', async () => {
    const currentEditor = createEditor();
    const codeBlock = await screen.findByRole('group', { name: '代码块' });
    expect(codeBlock).toHaveAttribute('data-blockid', 'code-block-stable');
    const beforeOpening = currentEditor.getJSON();

    await userEvent.click(screen.getByRole('combobox', { name: '代码语言' }));
    expect(currentEditor.getJSON()).toEqual(beforeOpening);
    await userEvent.selectOptions(screen.getByRole('combobox', { name: '代码语言' }), 'java');

    expect(currentEditor.getJSON().content?.[0]?.attrs).toEqual({
      blockId: 'code-block-stable',
      language: 'java',
    });
    expect((currentEditor.getJSON().content?.[0]?.content?.[0] as { text?: string } | undefined)?.text)
      .toBe(codeText);
  });

  it('copies only exact source bytes and reports clipboard success', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    createEditor();

    await userEvent.click(await screen.findByRole('button', { name: '复制代码' }));

    expect(writeText).toHaveBeenCalledWith(codeText);
    expect(screen.getByRole('status')).toHaveTextContent('已复制');
  });

  it('reports clipboard failure without changing source text', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('denied'));
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const currentEditor = createEditor();

    await userEvent.click(await screen.findByRole('button', { name: '复制代码' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('复制失败，请手动选择代码');
    expect(currentEditor.state.doc.firstChild?.textContent).toBe(codeText);
  });

  it('highlights registered languages while leaving unknown languages readable', async () => {
    createEditor();
    await waitFor(() => expect(document.querySelector('.hljs-keyword')).toHaveTextContent('const'));
    editor?.destroy();
    editor = undefined;
    document.body.innerHTML = '';

    createEditor(true, {
      ...content,
      content: [{ ...content.content![0]!, attrs: { blockId: 'unknown-code', language: 'kotlin' } }],
    });
    expect(await screen.findByRole('combobox', { name: '代码语言' })).toHaveValue('kotlin');
    expect(screen.getByText('kotlin（未启用高亮）')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: '代码块' }).querySelector('pre code')?.textContent)
      .toBe(codeText);
  });

  it('indents, outdents and offers explicit keyboard exits from code', async () => {
    const currentEditor = createEditor();
    await screen.findByRole('group', { name: '代码块' });
    currentEditor.commands.setTextSelection(1);

    expect(currentEditor.commands.keyboardShortcut('Tab')).toBe(true);
    expect(currentEditor.state.doc.firstChild?.textContent).toBe(`    ${codeText}`);
    expect(currentEditor.commands.keyboardShortcut('Shift-Tab')).toBe(true);
    expect(currentEditor.state.doc.firstChild?.textContent).toBe(codeText);
    fireEvent.keyDown(currentEditor.view.dom, { key: 'Enter', ctrlKey: true });
    expect(currentEditor.state.selection.$from.parent.type.name).toBe('paragraph');
  });

  it('keeps copy available but hides mutating language controls in read-only previews', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const currentEditor = createEditor(false);
    expect(await screen.findByText('TypeScript')).toBeVisible();
    const before = currentEditor.getJSON();
    expect(screen.queryByRole('combobox', { name: '代码语言' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '复制代码' }));

    expect(writeText).toHaveBeenCalledWith(codeText);
    expect(currentEditor.getJSON()).toEqual(before);
  });
});
