import { createEditorExtensions, type EditorDocument } from '@dontskb/editor';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Editor, EditorContent } from '@tiptap/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AskAgentContext } from '../../../../src/features/editor/selection/ask-agent-context';
import { SelectionToolbar, selectionToolbarOptions } from '../../../../src/features/editor/toolbars/selection-toolbar';

let editor: Editor | undefined;

function renderToolbar(content: EditorDocument, documentId?: string, isComposing = () => false) {
  editor = new Editor({ extensions: createEditorExtensions(), content });
  render(
    <main className="workspace-main">
      <header data-shell-top-bar />
      <button type="button">侧栏操作</button>
      <EditorContent editor={editor} />
      <SelectionToolbar editor={editor} documentId={documentId} isComposing={isComposing} />
    </main>,
  );
  return editor;
}

afterEach(() => {
  editor?.destroy();
  editor = undefined;
});

describe('SelectionToolbar', () => {
  it('uses the visible workspace column for collision and available-width calculations', () => {
    const boundary = document.createElement('main');
    const topbar = document.createElement('header');
    topbar.dataset.shellTopBar = '';
    topbar.getBoundingClientRect = () => ({ height: 48 }) as DOMRect;
    boundary.append(topbar);

    const options = selectionToolbarOptions(boundary, false);

    expect(options.strategy).toBe('fixed');
    expect(options.placement).toBe('top');
    expect(options.shift).toMatchObject({ boundary, padding: { top: 56, right: 8, bottom: 8, left: 8 } });
    expect(options.flip).toMatchObject({ boundary, padding: { top: 56, right: 8, bottom: 8, left: 8 } });
    const size = options.size;
    if (size === undefined || typeof size === 'boolean' || typeof size === 'function' || size.apply === undefined)
      throw new Error('Selection toolbar size middleware is missing.');
    const floating = document.createElement('div');
    size.apply({ availableWidth: 312, elements: { floating } } as unknown as Parameters<typeof size.apply>[0]);
    expect(floating.style.getPropertyValue('--selection-toolbar-available-width')).toBe('312px');
    expect(floating).toHaveAttribute('data-compact');

    size.apply({ availableWidth: 720, elements: { floating } } as unknown as Parameters<typeof size.apply>[0]);
    expect(floating.style.getPropertyValue('--selection-toolbar-available-width')).toBe('720px');
    expect(floating).not.toHaveAttribute('data-compact');
  });

  it('does not show text formatting for a selected image node', async () => {
    const currentEditor = renderToolbar({
      type: 'doc',
      content: [
        {
          type: 'assetImage',
          attrs: {
            blockId: 'image-block',
            assetId: '11111111-1111-4111-8111-111111111111',
            filename: 'diagram.png',
            mimeType: 'image/png',
            size: 8,
            alt: '',
          },
        },
      ],
    });

    currentEditor.commands.focus();
    currentEditor.commands.setNodeSelection(0);

    await waitFor(() => expect(screen.queryByLabelText('文字格式')).not.toBeInTheDocument());
  });

  it('does not show a stale text toolbar while focus remains in the sidebar', async () => {
    const currentEditor = renderToolbar({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { blockId: 'paragraph-block' },
          content: [{ type: 'text', text: 'Selected text' }],
        },
      ],
    });
    screen.getByRole('button', { name: '侧栏操作' }).focus();

    currentEditor.commands.setTextSelection({ from: 1, to: 9 });

    await waitFor(() => expect(screen.queryByLabelText('文字格式')).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: '侧栏操作' })).toHaveFocus();
  });

  it('keeps a valid text selection and editor focus when applying bold', async () => {
    const currentEditor = renderToolbar({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { blockId: 'paragraph-block' },
          content: [{ type: 'text', text: 'Selected text' }],
        },
      ],
    });
    currentEditor.commands.focus();
    currentEditor.commands.setTextSelection({ from: 1, to: 9 });
    await waitFor(() => expect(screen.getByLabelText('文字格式')).toBeVisible());

    await userEvent.click(screen.getByRole('button', { name: '加粗' }));

    expect(currentEditor.isFocused).toBe(true);
    expect(currentEditor.state.selection.from).toBe(1);
    expect(currentEditor.state.selection.to).toBe(9);
    expect(currentEditor.getHTML()).toContain('<strong>Selected</strong>');
  });

  it('opens the accessible link editor for selected text and applies without changing block identity', async () => {
    const currentEditor = renderToolbar({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { blockId: 'link-paragraph' },
          content: [{ type: 'text', text: 'Selected text' }],
        },
      ],
    });
    currentEditor.view.focus();
    currentEditor.commands.setTextSelection({ from: 1, to: 9 });
    await waitFor(() => expect(screen.getByLabelText('文字格式')).toBeVisible());

    await userEvent.click(screen.getByRole('button', { name: '添加链接' }));
    const input = screen.getByRole('textbox', { name: '链接地址' });
    await waitFor(() => expect(input).toHaveFocus());
    await userEvent.type(input, 'https://example.test');
    await userEvent.click(screen.getByRole('button', { name: '应用链接' }));

    expect(currentEditor.getAttributes('link').href).toBe('https://example.test');
    expect(currentEditor.isFocused).toBe(true);
    expect(currentEditor.getJSON().content?.[0]?.attrs?.blockId).toBe('link-paragraph');
  });

  it('highlights selected text from the primary color popover while preserving focus, selection and block identity', async () => {
    const currentEditor = renderToolbar({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { blockId: 'highlight-paragraph' },
          content: [{ type: 'text', text: 'Selected text' }],
        },
      ],
    });
    currentEditor.commands.focus();
    currentEditor.commands.setTextSelection({ from: 1, to: 9 });
    await waitFor(() => expect(screen.getByLabelText('文字格式')).toBeVisible());

    await userEvent.click(screen.getByRole('button', { name: '文字色与高亮' }));
    await userEvent.click(screen.getByRole('button', { name: '高亮' }));

    expect(currentEditor.isFocused).toBe(true);
    expect(currentEditor.state.selection).toMatchObject({ from: 1, to: 9 });
    expect(currentEditor.getJSON().content?.[0]).toMatchObject({
      attrs: { blockId: 'highlight-paragraph' },
      content: [{ text: 'Selected', marks: [{ type: 'highlight' }] }, { text: ' text' }],
    });
  });
});

const textDocument: EditorDocument = {
  type: 'doc',
  content: [
    { type: 'paragraph', attrs: { blockId: 'format-block' }, content: [{ type: 'text', text: 'Selected text' }] },
  ],
};
async function selectParagraph(isComposing = () => false) {
  const current = renderToolbar(textDocument, 'document-1', isComposing);
  act(() => {
    current.view.focus();
    current.commands.setTextSelection({ from: 1, to: 9 });
  });
  return current;
}
it('exposes a text formatting toolbar only for a focused text selection', async () => {
  await selectParagraph();
  expect(await screen.findByRole('toolbar', { name: '文字格式' })).toBeVisible();
});
it.each([
  ['正文', 'paragraph', undefined],
  ['一级标题', 'heading', 1],
  ['二级标题', 'heading', 2],
  ['三级标题', 'heading', 3],
  ['引用', 'blockquote', undefined],
  ['无序列表', 'bulletList', undefined],
  ['有序列表', 'orderedList', undefined],
  ['待办列表', 'taskList', undefined],
  ['代码块', 'codeBlock', undefined],
] as const)('paragraph menu executes %s and retains block identity', async (label, type, level) => {
  const current = await selectParagraph();
  if (type === 'paragraph')
    act(() => {
      current.commands.setHeading({ level: 2 });
    });
  await userEvent.click(await screen.findByRole('button', { name: '段落类型' }));
  await userEvent.click(screen.getByRole('menuitem', { name: label }));
  expect(current.getJSON().content?.[0]).toMatchObject({ type, ...(level ? { attrs: { level } } : {}) });
  expect(current.getHTML()).toContain('data-blockid="format-block"');
  expect(current.isFocused).toBe(true);
});
it.each([
  ['下划线', 'underline'],
  ['删除线', 'strike'],
  ['行内代码', 'code'],
] as const)('primary toolbar executes %s in one click on the retained selection', async (label, mark) => {
  const current = await selectParagraph();
  await userEvent.click(await screen.findByRole('button', { name: label }));
  expect(current.isActive(mark)).toBe(true);
  expect(current.state.selection).toMatchObject({ from: 1, to: 9 });
  expect(current.isFocused).toBe(true);
});
it('color popover applies text color and background highlight swatches and supports resetting them', async () => {
  const current = await selectParagraph();
  await userEvent.click(await screen.findByRole('button', { name: '文字色与高亮' }));
  await userEvent.click(screen.getByRole('button', { name: '文字色：蓝色' }));
  expect(current.isActive('textColor')).toBe(true);
  expect(current.getAttributes('textColor').color).toBe('#245ea8');

  await userEvent.click(screen.getByRole('button', { name: '高亮：绿色' }));
  expect(current.isActive('highlight')).toBe(true);
  expect(current.getAttributes('highlight').color).toBe('#dcecdf');

  await userEvent.click(screen.getByRole('button', { name: '默认文字色' }));
  expect(current.isActive('textColor')).toBe(false);

  await userEvent.click(screen.getByRole('button', { name: '无背景高亮' }));
  expect(current.isActive('highlight')).toBe(false);
  expect(current.state.selection).toMatchObject({ from: 1, to: 9 });
});
it.each([
  ['左对齐', 'left'],
  ['居中对齐', 'center'],
  ['右对齐', 'right'],
] as const)('more formatting executes %s', async (label, align) => {
  const current = await selectParagraph();
  await userEvent.click(await screen.findByRole('button', { name: '更多格式' }));
  await userEvent.click(screen.getByRole('menuitem', { name: label }));
  expect(current.getAttributes('paragraph').textAlign).toBe(align);
});
it('clears selected marks from more formatting without altering text or block ids', async () => {
  const current = await selectParagraph();
  act(() => {
    current.chain().toggleBold().toggleUnderline().run();
  });
  await userEvent.click(await screen.findByRole('button', { name: '更多格式' }));
  await userEvent.click(screen.getByRole('menuitem', { name: '清除文字格式' }));
  expect(current.state.doc.firstChild?.firstChild?.marks).toHaveLength(0);
  expect(current.getText()).toBe('Selected text');
  expect(current.getJSON().content?.[0]?.attrs?.blockId).toBe('format-block');
});
it('applies italic and quote from the main buttons', async () => {
  const current = await selectParagraph();
  await userEvent.click(await screen.findByRole('button', { name: '斜体' }));
  expect(current.isActive('italic')).toBe(true);
  await userEvent.click(screen.getByRole('button', { name: '引用' }));
  expect(current.isActive('blockquote')).toBe(true);
});
it('suppresses the toolbar and formatting during composition', async () => {
  const current = await selectParagraph(() => true);
  await waitFor(() => expect(screen.queryByRole('toolbar', { name: '文字格式' })).not.toBeInTheDocument());
  expect(current.getHTML()).not.toContain('<strong>');
});
it('dismisses with Escape while retaining the editor selection and focus', async () => {
  const current = await selectParagraph();
  await screen.findByRole('toolbar', { name: '文字格式' });
  fireEvent.keyDown(current.view.dom, { key: 'Escape', keyCode: 229 });
  expect(screen.getByRole('toolbar', { name: '文字格式' })).toBeVisible();
  fireEvent.keyDown(current.view.dom, { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('toolbar', { name: '文字格式' })).not.toBeInTheDocument());
  expect(current.isFocused).toBe(true);
  expect(current.state.selection).toMatchObject({ from: 1, to: 9 });
});

it('shows Ask Agent only with context, opens InlineAiPopover, and passes the selected text and range', async () => {
  editor = new Editor({ extensions: createEditorExtensions(), content: textDocument });
  const current = editor;
  const askAgent = vi.fn();
  const { rerender } = render(
    <>
      <EditorContent editor={current} />
      <SelectionToolbar editor={current} isComposing={() => false} />
    </>,
  );
  act(() => {
    current.view.focus();
    current.commands.setTextSelection({ from: 1, to: 9 });
  });
  await screen.findByRole('toolbar', { name: '文字格式' });
  expect(screen.queryByRole('button', { name: '问 Agent' })).not.toBeInTheDocument();
  rerender(
    <AskAgentContext.Provider value={{ askAgent }}>
      <EditorContent editor={current} />
      <SelectionToolbar editor={current} isComposing={() => false} />
    </AskAgentContext.Provider>,
  );
  act(() => {
    current.view.focus();
    current.commands.setTextSelection({ from: 1, to: 9 });
  });
  const askButton = await screen.findByRole('button', { name: '问 Agent' });
  expect(askButton.textContent?.trim()).toBe('');
  await userEvent.click(askButton);
  expect(await screen.findByRole('dialog', { name: '就地 AI 快捷动作' })).toBeVisible();
  await userEvent.click(screen.getByRole('menuitem', { name: '润色表达' }));
  expect(askAgent).toHaveBeenCalledWith({
    text: 'Selected',
    from: 1,
    to: 9,
    prompt: expect.stringContaining('润色'),
    autoSend: true,
  });

  act(() => {
    current.view.focus();
    current.commands.setTextSelection({ from: 1, to: 9 });
  });
  const customAskButton = await screen.findByRole('button', { name: '问 Agent' });
  expect(customAskButton.textContent?.trim()).toBe('');
  await userEvent.click(customAskButton);
  await userEvent.click(await screen.findByRole('menuitem', { name: '在右侧对话自由提问' }));
  expect(askAgent).toHaveBeenLastCalledWith({
    text: 'Selected',
    from: 1,
    to: 9,
    autoSend: false,
  });
});

it('hides an already visible toolbar immediately when composition starts without unmounting BubbleMenu, and recovers on compositionend', async () => {
  const current = await selectParagraph();
  const unregisterSpy = vi.spyOn(current, 'unregisterPlugin');
  await screen.findByRole('toolbar', { name: '文字格式' });
  fireEvent.compositionStart(current.view.dom);
  await waitFor(() => expect(screen.queryByRole('toolbar', { name: '文字格式' })).not.toBeInTheDocument());
  expect(unregisterSpy).not.toHaveBeenCalled();

  fireEvent.compositionEnd(current.view.dom);
  expect(await screen.findByRole('toolbar', { name: '文字格式' })).toBeVisible();
});

it('auto-clears the readonly quote copied status notice', async () => {
  const user = userEvent.setup();
  vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
  const current = renderToolbar(textDocument, 'readonly-document');
  act(() => {
    current.setEditable(false);
    const range = document.createRange();
    const text = current.view.dom.querySelector('p')!.firstChild!;
    range.setStart(text, 0);
    range.setEnd(text, 8);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
    current.commands.setTextSelection({ from: 1, to: 9 });
  });
  await user.click(await screen.findByRole('button', { name: '引用选区' }));
  expect(screen.getByRole('status')).toHaveTextContent('已复制引用');

  await waitFor(() => expect(screen.queryByText('已复制引用')).not.toBeInTheDocument(), { timeout: 3500 });
});

it('shows the toolbar when a previously dismissed range is selected again', async () => {
  const current = await selectParagraph();
  await screen.findByRole('toolbar', { name: '文字格式' });
  fireEvent.keyDown(current.view.dom, { key: 'Escape' });
  act(() => {
    current.commands.setTextSelection(1);
  });
  act(() => {
    current.commands.setTextSelection({ from: 1, to: 9 });
  });
  expect(await screen.findByRole('toolbar', { name: '文字格式' })).toBeVisible();
});

it.each(['一级标题', '正文', '无序列表', '有序列表', '待办列表', '引用'])(
  'preserves every block id when converting multiple paragraphs to %s',
  async label => {
    const current = renderToolbar({
      type: 'doc',
      content: [
        {
          type: label === '正文' ? 'heading' : 'paragraph',
          attrs: { blockId: 'multi-a', level: 2 },
          content: [{ type: 'text', text: 'First' }],
        },
        {
          type: label === '正文' ? 'heading' : 'paragraph',
          attrs: { blockId: 'multi-b', level: 2 },
          content: [{ type: 'text', text: 'Second' }],
        },
      ],
    });
    act(() => {
      current.view.focus();
      current.commands.setTextSelection({ from: 1, to: 13 });
    });
    await userEvent.click(await screen.findByRole('button', { name: '段落类型' }));
    await userEvent.click(screen.getByRole('menuitem', { name: label }));
    const ids: string[] = [];
    current.state.doc.descendants(node => {
      if (node.isTextblock && node.textContent) ids.push(node.attrs.blockId);
    });
    expect(ids).toEqual(['multi-a', 'multi-b']);
  },
);

it('copies a readonly selection as a quote without changing content', async () => {
  const user = userEvent.setup();
  const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
  const current = renderToolbar(textDocument, 'readonly-document');
  act(() => {
    current.setEditable(false);
    const range = document.createRange();
    const text = current.view.dom.querySelector('p')!.firstChild!;
    range.setStart(text, 0);
    range.setEnd(text, 8);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
    current.commands.setTextSelection({ from: 1, to: 9 });
  });
  const before = current.getJSON();
  await user.click(await screen.findByRole('button', { name: '引用选区' }));
  expect(writeText).toHaveBeenCalledWith('> Selected');
  expect(current.getJSON()).toEqual(before);
});

it('keeps BubbleMenu mounted inside workspace-main when InlineAiPopover focuses its input without mousedown', async () => {
  editor = new Editor({ extensions: createEditorExtensions(), content: textDocument });
  const current = editor;
  const askAgent = vi.fn();
  render(
    <div className="workspace-main">
      <AskAgentContext.Provider value={{ askAgent }}>
        <EditorContent editor={current} />
        <SelectionToolbar editor={current} isComposing={() => false} />
      </AskAgentContext.Provider>
    </div>,
  );
  act(() => {
    current.view.focus();
    current.commands.setTextSelection({ from: 1, to: 9 });
  });
  const toolbar = await screen.findByRole('toolbar', { name: '文字格式' });
  const askButton = await screen.findByRole('button', { name: '问 Agent' });

  // Mirror real Chromium/WebKit behavior: pointerdown.preventDefault() suppresses compatibility mousedown,
  // then click opens InlineAiPopover and moves focus from editor.view.dom into the popover input.
  fireEvent.pointerDown(askButton);
  fireEvent.click(askButton);

  const input = await screen.findByRole('textbox', { name: '向 AI 输入处理指令' });
  await waitFor(() => expect(input).toHaveFocus());
  expect(toolbar.isConnected).toBe(true);
  expect(screen.getByRole('toolbar', { name: '文字格式' })).toBeInTheDocument();
  expect(screen.getByRole('dialog', { name: '就地 AI 快捷动作' })).toBeVisible();

  // Defense-in-depth: if BubbleMenu hides (e.g. dragstart), open submenus must also close instead of floating orphaned.
  fireEvent(current.view.dom, new Event('dragstart'));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: '就地 AI 快捷动作' })).not.toBeInTheDocument());
});
