import { createEditorExtensions } from '@dontskb/editor';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { Editor, EditorContent } from '@tiptap/react';
import { afterEach, expect, it } from 'vitest';

let editor: Editor | undefined;
afterEach(() => editor?.destroy());

it.each([true, false])('preserves the text selection when a task checkbox is clicked (editable=%s)', editable => {
  editor = new Editor({
    extensions: createEditorExtensions(),
    editable,
    content: {
      type: 'doc',
      content: [
        {
          type: 'taskList',
          content: [
            {
              type: 'taskItem',
              attrs: { checked: false },
              content: [{ type: 'paragraph', content: [{ type: 'text', text: '待办内容' }] }],
            },
          ],
        },
      ],
    },
  });
  render(<EditorContent editor={editor} />);
  act(() => {
    editor!.commands.setTextSelection({ from: 4, to: 6 });
  });
  const before = editor.state.selection.toJSON();
  const checkbox = screen.getByRole('checkbox');
  fireEvent.mouseDown(checkbox);
  fireEvent.click(checkbox);
  expect(editor.state.doc.firstChild?.firstChild?.attrs.checked).toBe(editable);
  expect(checkbox).toHaveProperty('checked', editable);
  expect(editor.state.selection.toJSON()).toEqual(before);
});
