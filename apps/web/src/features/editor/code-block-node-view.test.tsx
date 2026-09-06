import { createEditorExtensions, type EditorDocument } from '@dontskb/editor';
import { Editor, EditorContent } from '@tiptap/react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createCodeBlockNodeViewExtension } from './code-block-node-view';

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
    const codeBlock = screen.getByRole('group', { name: '代码块' });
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

    await userEvent.click(screen.getByRole('button', { name: '复制代码' }));

    expect(writeText).toHaveBeenCalledWith(codeText);
    expect(screen.getByRole('status')).toHaveTextContent('已复制');
  });

  it('reports clipboard failure without changing source text', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('denied'));
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const currentEditor = createEditor();

    await userEvent.click(screen.getByRole('button', { name: '复制代码' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('复制失败，请手动选择代码');
    expect(currentEditor.getText()).toBe(codeText);
  });

  it('highlights registered languages while leaving unknown languages readable', () => {
    createEditor();
    expect(document.querySelector('.hljs-keyword')).toHaveTextContent('const');
    editor?.destroy();
    editor = undefined;
    document.body.innerHTML = '';

    createEditor(true, {
      ...content,
      content: [{ ...content.content![0]!, attrs: { blockId: 'unknown-code', language: 'kotlin' } }],
    });
    expect(screen.getByRole('combobox', { name: '代码语言' })).toHaveValue('kotlin');
    expect(screen.getByText('kotlin（未启用高亮）')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: '代码块' })).toHaveTextContent(codeText);
  });

  it('indents, outdents and offers explicit keyboard exits from code', () => {
    const currentEditor = createEditor();
    currentEditor.commands.setTextSelection(1);

    expect(currentEditor.commands.keyboardShortcut('Tab')).toBe(true);
    expect(currentEditor.getText()).toBe(`    ${codeText}`);
    expect(currentEditor.commands.keyboardShortcut('Shift-Tab')).toBe(true);
    expect(currentEditor.getText()).toBe(codeText);
    expect(currentEditor.commands.keyboardShortcut('Mod-Enter')).toBe(true);
    expect(currentEditor.state.selection.$from.parent.type.name).toBe('paragraph');
  });

  it('keeps copy available but hides mutating language controls in read-only previews', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const currentEditor = createEditor(false);
    const before = currentEditor.getJSON();

    expect(screen.queryByRole('combobox', { name: '代码语言' })).not.toBeInTheDocument();
    expect(screen.getByText('TypeScript')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: '复制代码' }));

    expect(writeText).toHaveBeenCalledWith(codeText);
    expect(currentEditor.getJSON()).toEqual(before);
  });
});
