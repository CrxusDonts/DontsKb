import { createEditorExtensions, type EditorDocument } from '@dontskb/editor';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Editor, EditorContent } from '@tiptap/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { type AskAgentAction, AskAgentContext } from '../../../../src/features/editor/selection/ask-agent-context';
import { INLINE_AI_INTENTS, InlineAiPopover } from '../../../../src/features/editor/toolbars/inline-ai-popover';

const content: EditorDocument = {
  type: 'doc',
  content: [
    {
      type: 'paragraph',
      attrs: { blockId: 'paragraph-ai' },
      content: [{ type: 'text', text: '这是一段需要润色和提炼的核心段落内容。' }],
    },
  ],
};

let editor: Editor | undefined;

function renderInlineAi(overrides?: { askAgent?: AskAgentAction['askAgent'] }) {
  editor = new Editor({ extensions: createEditorExtensions(), content });
  editor.view.focus();
  editor.commands.setTextSelection({ from: 1, to: 10 });
  const askAgent = overrides?.askAgent ?? vi.fn();
  const onOpenChange = vi.fn();
  render(
    <AskAgentContext.Provider value={{ askAgent }}>
      <EditorContent editor={editor} />
      <InlineAiPopover editor={editor} open onOpenChange={onOpenChange} />
    </AskAgentContext.Provider>,
  );
  return { editor, askAgent, onOpenChange };
}

afterEach(() => {
  editor?.destroy();
  editor = undefined;
});

describe('InlineAiPopover', () => {
  it('renders natural language input and all 6 preset intents, dispatching selection and prompt on click', async () => {
    const user = userEvent.setup();
    const { askAgent, onOpenChange } = renderInlineAi();

    const input = screen.getByRole('textbox', { name: '向 AI 输入处理指令' });
    await waitFor(() => expect(input).toHaveFocus());

    for (const intent of INLINE_AI_INTENTS) {
      expect(screen.getByRole('menuitem', { name: intent.label })).toBeVisible();
    }

    await user.click(screen.getByRole('menuitem', { name: '润色表达' }));
    expect(askAgent).toHaveBeenCalledWith({
      text: '这是一段需要润色和',
      from: 1,
      to: 10,
      prompt: INLINE_AI_INTENTS[0]!.prompt,
      autoSend: true,
    });
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
  });

  it('submits custom natural language instruction on Enter and protects IME composition', async () => {
    const { askAgent, onOpenChange } = renderInlineAi();
    const input = screen.getByRole('textbox', { name: '向 AI 输入处理指令' });
    await waitFor(() => expect(input).toHaveFocus());

    fireEvent.change(input, { target: { value: '改写成面向研发评审的结论' } });

    fireEvent.compositionStart(input);
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(askAgent).not.toHaveBeenCalled();

    fireEvent.compositionEnd(input);
    fireEvent.keyDown(input, { key: 'Enter', keyCode: 229 });
    expect(askAgent).not.toHaveBeenCalled();

    fireEvent.keyDown(input, { key: 'Enter' });
    expect(askAgent).toHaveBeenCalledWith({
      text: '这是一段需要润色和',
      from: 1,
      to: 10,
      prompt: '改写成面向研发评审的结论',
      autoSend: true,
    });
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
  });

  it('supports opening right-side agent chat without autoSend and closes on Escape', async () => {
    const user = userEvent.setup();
    const { askAgent, onOpenChange, editor: currentEditor } = renderInlineAi();

    await user.click(screen.getByRole('menuitem', { name: '在右侧对话自由提问' }));
    expect(askAgent).toHaveBeenCalledWith({
      text: '这是一段需要润色和',
      from: 1,
      to: 10,
      autoSend: false,
    });
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
    expect(currentEditor.isDestroyed).toBe(false);
  });

  it('cancels on Escape and restores editor focus', async () => {
    const { editor: currentEditor, onOpenChange, askAgent } = renderInlineAi();
    const input = screen.getByRole('textbox', { name: '向 AI 输入处理指令' });
    await waitFor(() => expect(input).toHaveFocus());

    await userEvent.keyboard('{Escape}');
    expect(askAgent).not.toHaveBeenCalled();
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
    expect(currentEditor.isFocused).toBe(true);
  });

  it('guards against dispatching into a destroyed editor when closing or submitting intents', async () => {
    const { editor: currentEditor, onOpenChange, askAgent } = renderInlineAi();
    currentEditor.destroy();
    expect(() =>
      fireEvent.keyDown(screen.getByRole('dialog', { name: '就地 AI 快捷动作' }), { key: 'Escape' }),
    ).not.toThrow();
    expect(onOpenChange).toHaveBeenCalledWith(false);

    await userEvent.click(screen.getByRole('menuitem', { name: '润色表达' }));
    expect(askAgent).toHaveBeenCalledWith(
      expect.objectContaining({
        text: '这是一段需要润色和',
        prompt: INLINE_AI_INTENTS[0]!.prompt,
      }),
    );
  });
});
