import { createEmptyDocument } from '@dontskb/editor';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { expect, it, vi } from 'vitest';
import { DocumentEditor } from '../../../../src/features/editor/document-editor';
import { EditorToolbarHost, type ToolbarBinding } from '../../../../src/features/editor/toolbars/format-toolbar';

it('publishes openFind and undo/redo through the current editor and releases stale bindings', async () => {
  let current: ToolbarBinding | null = null;
  const onChange = vi.fn();
  const content = createEmptyDocument('binding-block');
  function Workspace({
    id,
    editable = true,
    preview = false,
  }: {
    id: string | null;
    editable?: boolean;
    preview?: boolean;
  }) {
    const [binding, setBinding] = useState<ToolbarBinding | null>(null);
    current = binding;
    return (
      <EditorToolbarHost.Provider value={setBinding}>
        {id ? (
          <DocumentEditor key={id} documentId={id} content={content} onChange={onChange} editable={editable} />
        ) : null}
        {preview ? (
          <DocumentEditor content={content} onChange={onChange} editable={false} ariaLabel="历史预览" />
        ) : null}
      </EditorToolbarHost.Provider>
    );
  }
  const { rerender } = render(<Workspace id="first" />);
  await waitFor(() => expect(current).not.toBeNull());
  expect(screen.queryByRole('group', { name: '编辑工具栏' })).not.toBeInTheDocument();
  const first = current! as ToolbarBinding;
  act(() => first.openFind());
  expect(screen.getByRole('region', { name: '查找与替换' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '关闭查找替换' }));
  act(() => {
    first.editor.commands.insertContent('hello');
    first.editor.commands.undo();
  });
  expect(first.editor.getText()).toBe('');
  act(() => {
    first.editor.commands.redo();
  });
  expect(first.editor.getText()).toBe('hello');
  rerender(<Workspace id={null} />);
  expect(current).toBeNull();
  rerender(<Workspace id="second" editable={false} />);
  expect(current).toBeNull();
  rerender(<Workspace id="second" preview />);
  await waitFor(() => expect(current).not.toBeNull());
  const second = current! as ToolbarBinding;
  expect(second.editor).not.toBe(first.editor);
  act(() => second.openFind());
  expect(screen.getAllByRole('region', { name: '查找与替换' })).toHaveLength(1);
  expect(screen.getByRole('textbox', { name: '历史预览' })).toHaveAttribute('contenteditable', 'false');
  rerender(<Workspace id="second" editable={false} />);
  expect(screen.queryByRole('region', { name: '查找与替换' })).not.toBeInTheDocument();
});
