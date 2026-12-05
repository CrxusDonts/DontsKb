import { createEditorExtensions, type EditorDocument } from '@dontskb/editor';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Editor, EditorContent } from '@tiptap/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCodeBlockNodeViewExtension } from '../../../../src/features/editor/node-views/code-block-node-view';

const renderDiagram = vi.hoisted(() => vi.fn());
vi.mock('@dontskb/editor/browser/mermaid-renderer', () => ({ renderMermaid: renderDiagram }));
let editor: Editor;
const source = 'flowchart LR\n  A[开始] --> B[完成]';
function mount(editable = true, text = source) {
  const content: EditorDocument = {
    type: 'doc',
    content: [
      {
        type: 'codeBlock',
        attrs: { blockId: 'diagram-stable', language: 'mermaid' },
        ...(text ? { content: [{ type: 'text', text }] } : {}),
      },
      { type: 'paragraph', attrs: { blockId: 'after' } },
    ],
  };
  editor = new Editor({
    extensions: createEditorExtensions({ codeBlock: createCodeBlockNodeViewExtension() }),
    content,
    editable,
  });
  const result = render(<EditorContent editor={editor} />);
  return result;
}
beforeEach(() => {
  renderDiagram
    .mockReset()
    .mockResolvedValue('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><text>diagram</text></svg>');
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:diagram'), revokeObjectURL: vi.fn() }));
});
afterEach(() => {
  editor?.destroy();
  vi.unstubAllGlobals();
});

describe('Mermaid code blocks', () => {
  it('reveals Mermaid source after a collapsed long code block changes language', async () => {
    mount(true, Array.from({ length: 20 }, (_, index) => `A${index} --> A${index + 1}`).join('\n'));
    act(() => editor.commands.updateAttributes('codeBlock', { language: 'javascript' }));
    await userEvent.click(await screen.findByRole('button', { name: '收起代码' }));
    expect(document.querySelector('pre')).not.toBeVisible();
    act(() => editor.commands.updateAttributes('codeBlock', { language: 'mermaid' }));
    await userEvent.click(await screen.findByRole('radio', { name: '查看源码' }));
    expect(document.querySelector('pre')).toBeVisible();
    expect(document.querySelector('pre')).toHaveTextContent('A19 --> A20');
  });
  it('previews existing Mermaid source without changing document JSON, and keeps source editable', async () => {
    mount();
    const before = editor.getJSON();
    expect(await screen.findByRole('img', { name: 'Mermaid 图表' })).toBeVisible();
    expect(screen.queryByRole('combobox', { name: '代码语言' })).not.toBeInTheDocument();
    const code = screen.getByRole('group', { name: '代码块' }).querySelector('pre')!;
    expect(code).not.toBeVisible();
    await userEvent.click(screen.getByRole('radio', { name: '查看源码' }));
    expect(code).toBeVisible();
    expect(screen.getByRole('combobox', { name: '代码语言' })).toHaveTextContent('Mermaid');
    expect(code).toHaveTextContent('flowchart LR');
    await userEvent.click(screen.getByRole('radio', { name: '查看图表' }));
    expect(await screen.findByRole('img', { name: 'Mermaid 图表' })).toBeVisible();
    expect(editor.getJSON()).toEqual(before);
  });
  it('keeps source and recovery controls when rendering fails', async () => {
    renderDiagram.mockRejectedValueOnce(new Error('invalid syntax'));
    mount();
    expect(await screen.findByRole('alert')).toHaveTextContent('无法渲染');
    await userEvent.click(screen.getByRole('radio', { name: '查看源码' }));
    expect(document.querySelector('pre')).toBeVisible();
    act(() => {
      editor.commands.setTextSelection({ from: 1, to: editor.state.doc.firstChild!.nodeSize - 1 });
      editor.commands.insertContent('flowchart LR\nA --> C');
    });
    await userEvent.click(screen.getByRole('radio', { name: '查看图表' }));
    expect(await screen.findByRole('img', { name: 'Mermaid 图表' })).toBeVisible();
    expect(renderDiagram).toHaveBeenLastCalledWith('flowchart LR\nA --> C');
  });
  it('supports source inspection in read-only history without mutating content', async () => {
    mount(false);
    const before = editor.getJSON();
    expect(await screen.findByRole('img', { name: 'Mermaid 图表' })).toBeVisible();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('radio', { name: '查看源码' }));
    expect(document.querySelector('pre')).toBeVisible();
    expect(editor.isEditable).toBe(false);
    expect(editor.getJSON()).toEqual(before);
  });
  it('does not render empty blocks and lets the user enter source', async () => {
    mount(true, '');
    expect(await screen.findByRole('radio', { name: '查看源码' })).toHaveAttribute('aria-checked', 'true');
    expect(document.querySelector('pre')).toBeVisible();
    expect(renderDiagram).not.toHaveBeenCalled();
  });
  it('discards pending renders when switching to source, preserves rendered SVG across unchanged toggles, and revokes on unmount', async () => {
    let finish!: (svg: string) => void;
    renderDiagram.mockReturnValueOnce(
      new Promise<string>(resolve => {
        finish = resolve;
      }),
    );
    const view = mount();
    await waitFor(() => expect(renderDiagram).toHaveBeenCalledTimes(1));
    await userEvent.click(screen.getByRole('radio', { name: '查看源码' }));
    await act(async () => finish('<svg/>'));
    expect(screen.queryByRole('img', { name: 'Mermaid 图表' })).not.toBeInTheDocument();
    expect(URL.createObjectURL).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('radio', { name: '查看图表' }));
    const renderedImg = await screen.findByRole('img', { name: 'Mermaid 图表' });
    expect(renderDiagram).toHaveBeenCalledTimes(2);

    // Toggling to source and back with unchanged source preserves the exact rendered image without re-rendering Mermaid.
    await userEvent.click(screen.getByRole('radio', { name: '查看源码' }));
    expect(renderedImg).not.toBeVisible();
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('radio', { name: '查看图表' }));
    expect(screen.getByRole('img', { name: 'Mermaid 图表' })).toBe(renderedImg);
    expect(renderedImg).toBeVisible();
    expect(renderDiagram).toHaveBeenCalledTimes(2);

    // Unmounting releases the object URL cleanly.
    view.unmount();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:diagram');
  });
});
