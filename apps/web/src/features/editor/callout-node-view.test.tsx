import { createEditorExtensions, type EditorDocument } from '@dontskb/editor';
import { Editor, EditorContent } from '@tiptap/react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';

import { createCalloutNodeViewExtension } from './callout-node-view';

const content: EditorDocument = {
  type: 'doc',
  content: [{
    type: 'callout',
    attrs: { blockId: 'callout-stable', kind: 'tip' },
    content: [{
      type: 'paragraph',
      attrs: { blockId: 'callout-child-stable' },
      content: [{ type: 'text', text: '保留这条提示' }],
    }],
  }],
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
    const callout = screen.getByRole('group', { name: '提示块' });
    expect(callout).toHaveAttribute('data-blockid', 'callout-stable');

    await userEvent.selectOptions(screen.getByRole('combobox', { name: '提示类型' }), 'warning');
    expect(currentEditor.getJSON().content?.[0]?.attrs).toEqual({
      blockId: 'callout-stable',
      kind: 'warning',
    });
    await userEvent.click(screen.getByRole('button', { name: '移除提示框' }));

    expect(currentEditor.getJSON().content?.[0]).toEqual(content.content?.[0]?.content?.[0]);
    expect(currentEditor.getText()).toBe('保留这条提示');
    expect(currentEditor.isFocused).toBe(true);
  });

  it('renders semantic callout context without mutating controls in read-only previews', () => {
    const currentEditor = createEditor(false);
    const before = currentEditor.getJSON();

    expect(screen.getByRole('group', { name: '提示块' })).toHaveAttribute('data-callout-kind', 'tip');
    expect(screen.getByText('提示')).toBeVisible();
    expect(screen.queryByRole('combobox', { name: '提示类型' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '移除提示框' })).not.toBeInTheDocument();
    expect(currentEditor.getJSON()).toEqual(before);
  });
});
