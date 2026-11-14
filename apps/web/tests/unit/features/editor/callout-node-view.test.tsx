import { createEditorExtensions, type EditorDocument } from '@dontskb/editor';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Editor, EditorContent } from '@tiptap/react';
import { afterEach, describe, expect, it } from 'vitest';

import { createCalloutNodeViewExtension } from '../../../../src/features/editor/node-views/callout-node-view';

const content: EditorDocument = {
  type: 'doc',
  content: [
    {
      type: 'callout',
      attrs: { blockId: 'callout-stable', kind: 'tip' },
      content: [
        {
          type: 'paragraph',
          attrs: { blockId: 'callout-child-stable', textAlign: null },
          content: [{ type: 'text', text: '保留这条提示' }],
        },
      ],
    },
  ],
};

let editor: Editor | undefined;

function createEditor(editable = true) {
  editor = new Editor({
    extensions: createEditorExtensions({ callout: createCalloutNodeViewExtension() }),
    content,
    editable,
  });
  render(<EditorContent editor={editor} />);
  return editor;
}

afterEach(() => {
  editor?.destroy();
  editor = undefined;
});

describe('callout node view', () => {
  it('changes kind and unwraps while preserving child content and block identity', async () => {
    const currentEditor = createEditor();
    const callout = await screen.findByRole('group', { name: '提示块' });
    expect(callout).toHaveAttribute('data-blockid', 'callout-stable');
    expect(callout.querySelector('svg.lucide-lightbulb')).not.toBeNull();

    await userEvent.click(screen.getByRole('button', { name: '提示类型' }));
    await userEvent.click(screen.getByRole('menuitem', { name: '警告' }));
    expect(currentEditor.getJSON().content?.[0]?.attrs).toEqual({
      blockId: 'callout-stable',
      kind: 'warning',
    });
    await userEvent.click(screen.getByRole('button', { name: '移除提示框' }));

    expect(currentEditor.getJSON().content?.[0]).toEqual(content.content?.[0]?.content?.[0]);
    expect(currentEditor.state.doc.firstChild?.textContent).toBe('保留这条提示');
    expect(currentEditor.isFocused).toBe(true);
  });

  it('renders semantic callout context without mutating controls in read-only previews', async () => {
    const currentEditor = createEditor(false);
    expect(await screen.findByRole('group', { name: '提示块' })).toHaveAttribute('data-callout-kind', 'tip');
    const before = currentEditor.getJSON();
    expect(screen.getByText('提示')).toBeVisible();
    expect(screen.queryByRole('button', { name: '提示类型' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '移除提示框' })).not.toBeInTheDocument();
    expect(currentEditor.getJSON()).toEqual(before);
  });
});

it('does not open the callout menu for composition key events', async () => {
  createEditor();
  const trigger = await screen.findByRole('button', { name: '提示类型' });
  fireEvent.keyDown(trigger, { key: 'Enter', isComposing: true });
  expect(screen.queryByRole('menu', { name: '提示类型' })).not.toBeInTheDocument();
});
