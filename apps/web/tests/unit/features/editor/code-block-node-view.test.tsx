import { createEditorExtensions, type EditorDocument } from '@dontskb/editor';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Editor, EditorContent } from '@tiptap/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createCodeBlockNodeViewExtension } from '../../../../src/features/editor/node-views/code-block-node-view';
import { EditorEditabilityProvider } from '../../../../src/features/editor/editability-context';

const codeText = 'const ready: boolean = true;\nconsole.log(ready);';
const content: EditorDocument = {
  type: 'doc',
  content: [
    {
      type: 'codeBlock',
      attrs: { blockId: 'code-block-stable', language: 'typescript' },
      content: [{ type: 'text', text: codeText }],
    },
  ],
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
  it('keeps reading preferences out of content and copies the complete collapsed source', async () => {
    const source = Array.from({ length: 24 }, (_, index) => `const item${index} = ${index};`).join('\n');
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const current = createEditor(false, {
      ...content,
      content: [{ ...content.content![0]!, content: [{ type: 'text', text: source }] }],
    });
    const block = await screen.findByRole('group', { name: '代码块' });
    const before = current.getJSON();
    await userEvent.click(screen.getByRole('button', { name: '自动换行' }));
    expect(screen.getByRole('button', { name: '自动换行' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: '自动换行' })).toHaveAttribute(
      'title',
      '超长行按代码块宽度折行，不改变代码内容',
    );
    await userEvent.click(screen.getByRole('button', { name: '收起代码' }));
    expect(block.querySelector('pre')).not.toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: '复制代码' }));
    expect(writeText).toHaveBeenCalledWith(source);
    await userEvent.click(screen.getByRole('button', { name: '展开代码' }));
    expect(block.querySelector('pre')).toBeVisible();
    expect(current.getJSON()).toEqual(before);
  });

  it('changes language without touching literal code or its stable block id', async () => {
    const currentEditor = createEditor();
    const codeBlock = await screen.findByRole('group', { name: '代码块' });
    expect(codeBlock).toHaveAttribute('data-blockid', 'code-block-stable');
    const beforeOpening = currentEditor.getJSON();

    await userEvent.click(screen.getByRole('combobox', { name: '代码语言' }));
    expect(currentEditor.getJSON()).toEqual(beforeOpening);
    await userEvent.click(screen.getByRole('option', { name: 'Java' }));

    expect(currentEditor.getJSON().content?.[0]?.attrs).toEqual({
      blockId: 'code-block-stable',
      language: 'java',
      blockHeight: null,
      widthPercent: 100,
      alignment: 'left',
    });
    expect((currentEditor.getJSON().content?.[0]?.content?.[0] as { text?: string } | undefined)?.text).toBe(codeText);
  });

  it('copies only exact source bytes and reports clipboard success', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    createEditor();

    await userEvent.click(await screen.findByRole('button', { name: '复制代码' }));

    expect(writeText).toHaveBeenCalledWith(codeText);
    expect(screen.getByRole('status')).toHaveTextContent('已复制');
    expect(screen.getByRole('button', { name: '复制代码' }).querySelector('svg.lucide-check')).not.toBeNull();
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
    cleanup();

    const unknownEditor = createEditor(true, {
      ...content,
      content: [{ ...content.content![0]!, attrs: { blockId: 'unknown-code', language: 'unknown-example' } }],
    });
    expect(await screen.findByRole('combobox', { name: '代码语言' })).toHaveTextContent(
      'unknown-example（未启用高亮）',
    );
    expect(unknownEditor.getJSON().content?.[0]?.attrs?.language).toBe('unknown-example');
    expect(screen.getByRole('group', { name: '代码块' }).querySelector('pre code')?.textContent).toBe(codeText);
  });

  it('shows aliases as supported without rewriting stored source or language', async () => {
    const current = createEditor(true, {
      ...content,
      content: [{ ...content.content![0]!, attrs: { blockId: 'alias', language: 'ts' } }],
    });
    await waitFor(() => expect(document.querySelector('.hljs-keyword')).toHaveTextContent('const'));
    expect(screen.getByRole('combobox', { name: '代码语言' })).toHaveTextContent('TypeScript');
    expect(current.getJSON().content?.[0]?.attrs?.language).toBe('ts');
    expect(current.state.doc.firstChild?.textContent).toBe(codeText);
  });

  it.each([null, 'unknown-example'])('does not auto-detect a language for %s', async language => {
    createEditor(true, { ...content, content: [{ ...content.content![0]!, attrs: { blockId: 'plain', language } }] });
    const block = await screen.findByRole('group', { name: '代码块' });
    expect(block.querySelector('[class*="hljs-"]')).toBeNull();
    expect(block.querySelector('code')?.textContent).toBe(codeText);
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

  it('restores editing controls on an unchanged document when editability returns', async () => {
    const currentEditor = new Editor({
      extensions: createEditorExtensions({ codeBlock: createCodeBlockNodeViewExtension() }),
      content,
      editable: false,
    });
    editor = currentEditor;
    const view = render(
      <EditorEditabilityProvider value={false}>
        <EditorContent editor={currentEditor} />
      </EditorEditabilityProvider>,
    );
    expect(await screen.findByText('TypeScript')).toBeVisible();
    expect(screen.queryByRole('combobox', { name: '代码语言' })).not.toBeInTheDocument();
    const before = currentEditor.getJSON();

    // The document does not change: only the mode flag and the provider value move.
    currentEditor.setEditable(true, false);
    view.rerender(
      <EditorEditabilityProvider value={true}>
        <EditorContent editor={currentEditor} />
      </EditorEditabilityProvider>,
    );

    expect(screen.getByRole('combobox', { name: '代码语言' })).toBeInTheDocument();
    expect(document.querySelector('.code-block-language')).toBeNull();
    expect(currentEditor.getJSON()).toEqual(before);

    view.rerender(
      <EditorEditabilityProvider value={false}>
        <EditorContent editor={currentEditor} />
      </EditorEditabilityProvider>,
    );
    expect(screen.queryByRole('combobox', { name: '代码语言' })).not.toBeInTheDocument();
    expect(document.querySelector('.code-block-language')).not.toBeNull();
    expect(currentEditor.getJSON()).toEqual(before);
  });
});

it('keeps the secondary block menu closed during composition key events', async () => {
  createEditor();
  const trigger = await screen.findByRole('button', { name: '代码块更多操作' });
  fireEvent.keyDown(trigger, { key: 'Enter', isComposing: true });
  expect(screen.queryByRole('menu', { name: '代码块更多操作' })).not.toBeInTheDocument();
  fireEvent.keyDown(trigger, { key: ' ', keyCode: 229 });
  expect(screen.queryByRole('menu', { name: '代码块更多操作' })).not.toBeInTheDocument();
});

it('shows the plain-text language name when no language is stored', async () => {
  const current = createEditor(true, {
    ...content,
    content: [{ ...content.content![0]!, attrs: { blockId: 'plain', language: null } }],
  });
  expect(await screen.findByRole('combobox', { name: '代码语言' })).toHaveTextContent('纯文本');
  expect(current.getJSON().content?.[0]?.attrs?.language).toBeNull();
});
