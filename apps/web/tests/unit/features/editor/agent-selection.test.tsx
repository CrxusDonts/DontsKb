import { createEditorExtensions } from '@dontskb/editor';
import { Editor } from '@tiptap/react';
import { expect, it } from 'vitest';
import { captureAgentSelection } from '../../../../src/features/editor/agent-selection';

it('captures exact UTF16 positions of repeated text without expanding the block', () => {
  const editor = new Editor({
    extensions: createEditorExtensions(),
    content: {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { blockId: 'p' },
          content: [{ type: 'text', text: '😀同样 同样结尾', marks: [{ type: 'bold' }] }],
        },
      ],
    },
  });
  editor.commands.setTextSelection({ from: 6, to: 8 });
  expect(captureAgentSelection(editor).selectionRanges).toEqual([
    { blockId: 'p', from: 5, to: 7, selectedText: '同样' },
  ]);
  editor.destroy();
});

it('rejects complex inline editing while retaining a readable frozen selection', () => {
  const editor = new Editor({
    extensions: createEditorExtensions(),
    content: {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { blockId: 'p' },
          content: [{ type: 'text', text: 'before' }, { type: 'hardBreak' }, { type: 'text', text: 'after' }],
        },
      ],
    },
  });
  editor.commands.setTextSelection({ from: 1, to: 13 });
  const captured = captureAgentSelection(editor);
  expect(captured.selectionRanges).toEqual([]);
  expect(captured.text).toContain('before');
  expect(captured.editError).toContain('纯文字');
  editor.destroy();
});
