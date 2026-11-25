import { createEmptyDocument, type EditorDocument } from '@dontskb/editor';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Editor } from '@tiptap/react';
import { StrictMode, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AssetMetadata } from '../../../../src/features/assets/asset-api';
import { DocumentEditor } from '../../../../src/features/editor/document-editor';
import type { InternalLinkItem } from '../../../../src/features/editor/menus/internal-link-items';
import { AskAgentContext } from '../../../../src/features/editor/selection/ask-agent-context';

const architectureId = '11111111-1111-4111-8111-111111111111';

it('restores the empty writing hint when draft checking unlocks the editor without emitting edits', async () => {
  const content = createEmptyDocument('unlock-block');
  const onChange = vi.fn();
  const { rerender } = render(<DocumentEditor content={content} onChange={onChange} editable={false} />);
  const editor = screen.getByRole('textbox', { name: '正文编辑器' });
  expect(editor.querySelector('[data-placeholder]')).toBeNull();
  rerender(<DocumentEditor content={content} onChange={onChange} editable />);
  await waitFor(() =>
    expect(editor.querySelector('p')).toHaveAttribute(
      'data-placeholder',
      '开始写作，输入 / 插入内容，输入 [[ 链接页面…',
    ),
  );
  expect(onChange).not.toHaveBeenCalled();
});
const roadmapId = '22222222-2222-4222-8222-222222222222';
const archiveId = '33333333-3333-4333-8333-333333333333';
const internalLinkItems: readonly InternalLinkItem[] = [
  { documentId: architectureId, label: '架构' },
  { documentId: roadmapId, label: 'Roadmap' },
  { documentId: archiveId, label: 'Archive' },
];

function lastDocument(onChange: ReturnType<typeof vi.fn>): EditorDocument {
  const lastCall = onChange.mock.calls.at(-1) as [EditorDocument] | undefined;
  if (lastCall === undefined) {
    throw new Error('Expected the editor to emit a document');
  }
  return lastCall[0];
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(resolvePromise => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

const uploadedImage: AssetMetadata = {
  id: '44444444-4444-4444-8444-444444444444',
  filename: 'workspace.png',
  mimeType: 'image/png',
  size: 9,
  sha256: 'image-sha',
  createdAt: '2026-09-05T00:00:00.000Z',
};

function visibleBlockActions(): HTMLButtonElement {
  const button = screen.getByLabelText<HTMLButtonElement>('块操作', { selector: 'button' });
  const dragHandle = button.closest<HTMLElement>('.block-drag-handle');
  if (dragHandle === null) {
    throw new Error('Expected the block controls to be rendered by DragHandle');
  }
  dragHandle.style.visibility = 'visible';
  return button;
}

function selectText(editor: HTMLElement, from: number, to = from): void {
  const text = editor.querySelector('p')?.firstChild;
  if (text === undefined || text === null) {
    throw new Error('Expected an editable paragraph text node');
  }
  const range = document.createRange();
  range.setStart(text, from);
  range.setEnd(text, to);
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
  fireEvent(document, new Event('selectionchange'));
}

function placeCursor(editor: HTMLElement, offset: number): void {
  selectText(editor, offset);
}

async function typeInternalLinkTrigger(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  // In user-event keyboard syntax, `[[` emits one literal `[` key.
  await user.keyboard('[[');
  await user.keyboard('[[');
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('DocumentEditor', () => {
  it.each(['image', 'attachment'] as const)(
    'selects %s from the slash menu and keeps editing at the mapped upload position',
    async kind => {
      const pending = deferred<AssetMetadata>();
      const onChange = vi.fn();
      const user = userEvent.setup();
      render(
        <DocumentEditor
          content={createEmptyDocument('block-1')}
          onChange={onChange}
          assetApi={{ upload: () => pending.promise }}
        />,
      );
      const editor = screen.getByRole('textbox', { name: '正文编辑器' });

      await user.click(editor);
      await user.keyboard(`/${kind}{Enter}`);
      const picker = document.querySelector<HTMLInputElement>(`input[type="file"][data-asset-kind="${kind}"]`);
      expect(picker).not.toBeNull();
      await user.upload(
        picker!,
        kind === 'image'
          ? new File(['png-bytes'], 'workspace.png', { type: 'image/png' })
          : new File(['file-bytes'], 'notes.txt', { type: 'text/plain' }),
      );

      expect(
        screen.getByRole('status', { name: kind === 'image' ? '图片上传状态' : '附件上传状态' }),
      ).toHaveTextContent('上传中');
      await user.click(editor);
      await user.keyboard('上传时继续写');
      expect(JSON.stringify(lastDocument(onChange))).not.toContain('blob:');
      pending.resolve(
        kind === 'image' ? uploadedImage : { ...uploadedImage, filename: 'notes.txt', mimeType: 'text/plain' },
      );

      await waitFor(() =>
        expect(lastDocument(onChange).content?.[0]?.type).toBe(kind === 'image' ? 'assetImage' : 'attachment'),
      );
      expect(editor).toHaveTextContent('上传时继续写');
      expect(editor).toHaveFocus();
      expect(JSON.stringify(lastDocument(onChange))).not.toContain('blob:');
    },
  );

  it('starts a pasted image upload and warns before leaving while file bytes are pending', async () => {
    const pending = deferred<AssetMetadata>();
    render(
      <DocumentEditor
        content={createEmptyDocument('block-1')}
        onChange={vi.fn()}
        assetApi={{ upload: () => pending.promise }}
      />,
    );
    const editor = screen.getByRole('textbox', { name: '正文编辑器' });
    fireEvent.paste(editor, {
      clipboardData: {
        files: [new File(['png-bytes'], 'pasted.png', { type: 'image/png' })],
        getData: () => '',
        items: [],
        types: ['Files'],
      },
    });

    expect(screen.getByRole('status', { name: '图片上传状态' })).toHaveTextContent('上传中');
    const beforeUnload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(beforeUnload);
    expect(beforeUnload.defaultPrevented).toBe(true);

    await userEvent.click(screen.getByRole('button', { name: '移除上传' }));
    expect(screen.queryByRole('status', { name: '图片上传状态' })).not.toBeInTheDocument();
    pending.resolve(uploadedImage);
  });
  it('opens slash commands and applies the highlighted block type from the keyboard', async () => {
    const user = userEvent.setup();
    render(<DocumentEditor content={createEmptyDocument('block-1')} onChange={vi.fn()} />);
    const editor = screen.getByRole('textbox');

    await user.click(editor);
    await user.keyboard('/head{ArrowDown}{Enter}');

    expect(screen.queryByRole('listbox', { name: '插入块' })).not.toBeInTheDocument();
    expect(editor.querySelector('h2')).not.toBeNull();
  });

  it.each([0, 2, 4])('preserves text around a slash divider at offset %s', async offset => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <DocumentEditor
        content={{
          type: 'doc',
          content: [
            { type: 'paragraph', attrs: { blockId: 'original' }, content: [{ type: 'text', text: '前文后文' }] },
          ],
        }}
        onChange={onChange}
      />,
    );
    const editor = screen.getByRole('textbox', { name: '正文编辑器' });
    await user.click(editor);
    placeCursor(editor, offset);
    await user.keyboard('/divider{Enter}');
    expect(editor.querySelector('hr')).not.toBeNull();
    expect(editor.textContent).toBe('前文后文');
    const blocks = lastDocument(onChange).content ?? [];
    const dividerIndex = blocks.findIndex(block => block.type === 'horizontalRule');
    const textOf = (nodes: typeof blocks) =>
      nodes
        .flatMap(block => block.content ?? [])
        .map(node => node.text ?? '')
        .join('');
    expect(textOf(blocks.slice(0, dividerIndex))).toBe('前文后文'.slice(0, offset));
    expect(textOf(blocks.slice(dividerIndex + 1))).toBe('前文后文'.slice(offset));
  });

  it('keeps editor focus while exposing the highlighted slash option to assistive technology', async () => {
    const user = userEvent.setup();
    render(<DocumentEditor content={createEmptyDocument('block-1')} onChange={vi.fn()} />);
    const editor = screen.getByRole('textbox');

    await user.click(editor);
    await user.keyboard('/h1');

    expect(editor).toHaveFocus();
    expect(editor).toHaveAttribute('aria-controls', 'slash-menu');
    expect(editor).toHaveAttribute('aria-activedescendant', 'slash-item-heading-1');
  });

  it('derives the slash query after Chinese IME composition before applying Enter', async () => {
    const user = userEvent.setup();
    render(<DocumentEditor content={createEmptyDocument('block-1')} onChange={vi.fn()} />);
    const editor = screen.getByRole('textbox');

    await user.click(editor);
    await user.keyboard('/');
    fireEvent.compositionStart(editor);
    const paragraph = editor.querySelector('p');
    if (paragraph === null) {
      throw new Error('Expected an editable paragraph');
    }
    paragraph.textContent = '/代办';
    fireEvent.input(editor, { data: '代办', inputType: 'insertCompositionText', isComposing: true });
    placeCursor(editor, 3);
    fireEvent.compositionEnd(editor, { data: '代办' });

    await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(1));
    expect(screen.getByRole('option', { name: /待办列表/ })).toBeVisible();

    // ProseMirror ignores the keydown paired with compositionend; the next Enter is the command.
    fireEvent.keyDown(editor, { key: 'Enter' });
    fireEvent.keyDown(editor, { key: 'Enter' });
    expect(editor.querySelector("ul[data-type='taskList']")).not.toBeNull();
  });

  it('derives the slash query from pasted text', async () => {
    const user = userEvent.setup();
    render(<DocumentEditor content={createEmptyDocument('block-1')} onChange={vi.fn()} />);
    const editor = screen.getByRole('textbox');

    await user.click(editor);
    await user.keyboard('/');
    fireEvent.paste(editor, {
      clipboardData: {
        files: [],
        getData: (type: string) => (type === 'text/plain' ? 'code' : ''),
        items: [],
        types: ['text/plain'],
      },
    });

    await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(1));
    expect(screen.getByRole('option', { name: /代码块/ })).toBeVisible();
    expect(editor).toHaveTextContent('/code');
  });

  it('derives the slash query after editing inside its mapped range', async () => {
    const user = userEvent.setup();
    render(<DocumentEditor content={createEmptyDocument('block-1')} onChange={vi.fn()} />);
    const editor = screen.getByRole('textbox');

    await user.click(editor);
    await user.keyboard('/head');
    placeCursor(editor, 2);
    await user.keyboard('3');

    expect(editor).toHaveTextContent('/h3ead');
    expect(screen.getByRole('status')).toHaveTextContent('没有找到匹配的内容块');
  });

  it('closes the slash session when the external document replaces its range', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<DocumentEditor content={createEmptyDocument('block-1')} onChange={vi.fn()} />);
    const editor = screen.getByRole('textbox');
    await user.click(editor);
    await user.keyboard('/head');
    expect(screen.getByRole('listbox', { name: '插入块' })).toBeVisible();

    rerender(<DocumentEditor content={createEmptyDocument('replacement-block')} onChange={vi.fn()} />);

    await waitFor(() => {
      expect(screen.queryByRole('listbox', { name: '插入块' })).not.toBeInTheDocument();
    });
  });

  it('keeps a block id when converting a paragraph to a heading from block actions', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<DocumentEditor content={createEmptyDocument('block-1')} onChange={onChange} />);

    await user.click(visibleBlockActions());
    await user.click(screen.getByRole('menuitem', { name: '二级标题' }));

    await waitFor(() => expect(lastDocument(onChange).content?.[0]?.type).toBe('heading'));
    expect(lastDocument(onChange).content?.[0]?.attrs?.blockId).toBe('block-1');
  });

  it('dismisses the block menu when clicking outside and resumes editing', async () => {
    const user = userEvent.setup();
    render(<DocumentEditor content={createEmptyDocument('block-1')} onChange={vi.fn()} />);
    await user.click(visibleBlockActions());
    expect(screen.getByRole('menu', { name: '块操作菜单' })).toBeVisible();
    await user.click(screen.getByRole('textbox', { name: '正文编辑器' }));
    expect(screen.queryByRole('menu', { name: '块操作菜单' })).not.toBeInTheDocument();
    await user.keyboard('continued');
    expect(screen.getByRole('textbox', { name: '正文编辑器' })).toHaveTextContent('continued');
  });

  it.each(['before', 'after'] as const)('inserts a sibling %s from the block menu with a new ID', async side => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<DocumentEditor content={createEmptyDocument('block-1')} onChange={onChange} />);
    await user.click(visibleBlockActions());
    await user.click(screen.getByRole('menuitem', { name: side === 'before' ? '在上方插入块' : '在下方插入块' }));
    const content = lastDocument(onChange).content!;
    expect(content).toHaveLength(2);
    expect(content[side === 'before' ? 1 : 0]?.attrs?.blockId).toBe('block-1');
    expect(content[side === 'before' ? 0 : 1]?.attrs?.blockId).not.toBe('block-1');
    expect(screen.queryByRole('menu', { name: '块操作菜单' })).not.toBeInTheDocument();
  });

  it('does not emit an update when external content is synchronized', async () => {
    const onChange = vi.fn();
    const { rerender } = render(<DocumentEditor content={createEmptyDocument('block-1')} onChange={onChange} />);
    const replacement: EditorDocument = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { blockId: 'block-2' },
          content: [{ type: 'text', text: 'Synced from server' }],
        },
      ],
    };

    rerender(<DocumentEditor content={replacement} onChange={onChange} />);

    await waitFor(() => expect(screen.getByRole('textbox')).toHaveTextContent('Synced from server'));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('repairs missing ids once in StrictMode and reports the normalized initial document once', async () => {
    const user = userEvent.setup();
    const generatedId = '11111111-1111-4111-8111-111111111111';
    const randomUUID = vi.spyOn(globalThis.crypto, 'randomUUID').mockReturnValue(generatedId);
    const onChange = vi.fn();
    const missingIdDocument = {
      type: 'doc',
      content: [{ type: 'paragraph' }],
    } as EditorDocument;

    render(
      <StrictMode>
        <DocumentEditor content={missingIdDocument} onChange={onChange} />
      </StrictMode>,
    );

    await waitFor(() => expect(onChange).toHaveBeenCalledTimes(1));
    expect(lastDocument(onChange).content?.[0]?.attrs?.blockId).toBe(generatedId);
    expect(screen.getByRole('textbox').querySelector('p')).toHaveAttribute('data-blockid', generatedId);
    expect(randomUUID).toHaveBeenCalledTimes(1);

    const editor = screen.getByRole('textbox');
    await user.click(editor);
    await user.keyboard('x');
    await user.keyboard('{Control>}z{/Control}');
    expect(editor).not.toHaveTextContent('x');
    expect(editor.querySelector('p')).toHaveAttribute('data-blockid', generatedId);
    expect(lastDocument(onChange).content?.[0]?.attrs?.blockId).toBe(generatedId);
  });

  it('preserves paste undo when parent state returns parsed content containing marks', async () => {
    const initial: EditorDocument = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { blockId: 'linked' },
          content: [{ type: 'text', text: 'link', marks: [{ type: 'link', attrs: { href: 'https://example.test' } }] }],
        },
        {
          type: 'codeBlock',
          attrs: { blockId: 'code', language: 'java' },
          content: [{ type: 'text', text: 'old code' }],
        },
      ],
    };
    function ControlledEditor() {
      const [content, setContent] = useState(initial);
      return <DocumentEditor content={content} onChange={setContent} />;
    }
    render(<ControlledEditor />);
    const element = screen.getByRole('textbox', { name: '正文编辑器' });
    const editor = (element as HTMLElement & { editor: Editor }).editor;
    editor.commands.setTextSelection({ from: 7, to: 15 });
    fireEvent.paste(element, {
      clipboardData: {
        files: [],
        types: ['text/plain'],
        getData: (type: string) => (type === 'text/plain' ? '# literal\n- item' : ''),
      },
    });
    await waitFor(() => expect(element.querySelector('pre > code')).toHaveTextContent('# literal'));
    fireEvent.keyDown(element, { key: 'z', ctrlKey: true });
    await waitFor(() => expect(element.querySelector('pre > code')).toHaveTextContent('old code'));
    expect(element.querySelector('[data-blockid="linked"] a')).toHaveTextContent('link');
    expect(element.querySelector('[data-blockid="code"]')).not.toBeNull();
  });

  it('keeps external synchronization out of undo history', async () => {
    const user = userEvent.setup();
    const before: EditorDocument = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { blockId: 'before-block' },
          content: [{ type: 'text', text: 'Before sync' }],
        },
      ],
    };
    const after: EditorDocument = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { blockId: 'after-block' },
          content: [{ type: 'text', text: 'After sync' }],
        },
      ],
    };
    const { rerender } = render(<DocumentEditor content={before} onChange={vi.fn()} />);
    const editor = screen.getByRole('textbox');

    rerender(<DocumentEditor content={after} onChange={vi.fn()} />);
    await waitFor(() => expect(editor).toHaveTextContent('After sync'));
    await user.click(editor);
    await user.keyboard('{Control>}z{/Control}');

    expect(editor).toHaveTextContent('After sync');
    expect(editor).not.toHaveTextContent('Before sync');
  });

  it('does not replace the rendered block for semantically identical external content', () => {
    const content: EditorDocument = {
      type: 'doc',
      content: [
        {
          type: 'heading',
          attrs: { blockId: 'block-1', level: 2 },
          content: [{ type: 'text', text: 'Stable selection surface' }],
        },
      ],
    };
    const { rerender } = render(<DocumentEditor content={content} onChange={vi.fn()} />);
    const heading = screen.getByRole('heading', { level: 2 });

    rerender(<DocumentEditor content={{ ...content }} onChange={vi.fn()} />);

    expect(screen.getByRole('heading', { level: 2 })).toBe(heading);
  });

  it('does not intercept slash commands during IME composition', () => {
    const onCompositionChange = vi.fn();
    render(
      <DocumentEditor
        content={createEmptyDocument('block-1')}
        onChange={vi.fn()}
        onCompositionChange={onCompositionChange}
      />,
    );
    const editor = screen.getByRole('textbox');

    fireEvent.compositionStart(editor);
    fireEvent.keyDown(editor, { key: '/', isComposing: true });

    expect(screen.queryByRole('listbox', { name: '插入块' })).not.toBeInTheDocument();
    expect(onCompositionChange).toHaveBeenLastCalledWith(true);

    fireEvent.compositionEnd(editor);
    expect(onCompositionChange).toHaveBeenLastCalledWith(false);
  });

  it('removes open command UI and formatting entry points when switched to read only', async () => {
    const user = userEvent.setup();
    const content = createEmptyDocument('block-1');
    const onChange = vi.fn();
    const { rerender } = render(<DocumentEditor content={content} onChange={onChange} />);
    const editor = screen.getByRole('textbox');
    await user.click(editor);
    await user.keyboard('/');
    expect(screen.getByRole('listbox', { name: '插入块' })).toBeVisible();

    rerender(<DocumentEditor content={content} onChange={onChange} editable={false} />);

    expect(editor).toHaveAttribute('contenteditable', 'false');
    expect(screen.queryByRole('listbox', { name: '插入块' })).not.toBeInTheDocument();
    expect(document.querySelector('.selection-toolbar')).toBeNull();
    expect(screen.queryByLabelText('块操作')).not.toBeInTheDocument();
  });

  it('keeps the browser text range when the editor switches to read only', async () => {
    const content: EditorDocument = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { blockId: 'block-1' },
          content: [{ type: 'text', text: 'Selection remains readable' }],
        },
      ],
    };
    const { rerender } = render(<DocumentEditor content={content} onChange={vi.fn()} />);
    const editor = screen.getByRole('textbox');
    selectText(editor, 0, 9);

    rerender(<DocumentEditor content={content} onChange={vi.fn()} editable={false} />);

    await waitFor(() => expect(window.getSelection()?.toString()).toBe('Selection'));
    expect(editor).toHaveAttribute('contenteditable', 'false');
  });

  it('closes an active formatting menu and rejects formatting after switching to read only', async () => {
    const content: EditorDocument = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { blockId: 'block-1' },
          content: [{ type: 'text', text: 'Read only text' }],
        },
      ],
    };
    const onChange = vi.fn();
    const { rerender } = render(<DocumentEditor content={content} onChange={onChange} />);
    const editor = screen.getByRole('textbox');
    await userEvent.setup().click(editor);
    selectText(editor, 0, 9);
    await waitFor(() => expect(document.querySelector('.selection-toolbar')).not.toBeNull());

    rerender(<DocumentEditor content={content} onChange={onChange} editable={false} />);
    fireEvent.keyDown(editor, { key: 'b', metaKey: true });
    fireEvent.keyDown(editor, { key: 'b', ctrlKey: true });

    expect(document.querySelector('.selection-toolbar')).toBeNull();
    expect(editor.querySelector('strong')).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('duplicates a block with a fresh id and deletes the duplicate through block actions', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<DocumentEditor content={createEmptyDocument('block-1')} onChange={onChange} />);

    await user.click(visibleBlockActions());
    await user.click(screen.getByRole('menuitem', { name: '复制块' }));

    await waitFor(() => expect(lastDocument(onChange).content).toHaveLength(2));
    const duplicatedId = lastDocument(onChange).content?.[1]?.attrs?.blockId;
    expect(duplicatedId).toEqual(expect.any(String));
    expect(duplicatedId).not.toBe('block-1');

    await user.click(visibleBlockActions());
    await user.click(screen.getByRole('menuitem', { name: '删除块' }));

    await waitFor(() => expect(lastDocument(onChange).content).toHaveLength(1));
  });

  it('destroys its Tiptap editor when unmounted', async () => {
    const destroy = vi.spyOn(Editor.prototype, 'destroy');
    const { unmount } = render(<DocumentEditor content={createEmptyDocument('block-1')} onChange={vi.fn()} />);

    unmount();

    await waitFor(() => expect(destroy).toHaveBeenCalledTimes(1));
  });

  it('replaces the complete [[ query with a canonical internal-link atom and trailing space', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <DocumentEditor
        content={createEmptyDocument('block-1')}
        onChange={onChange}
        internalLinkItems={internalLinkItems}
      />,
    );
    const editor = screen.getByRole('textbox');

    await user.click(editor);
    await typeInternalLinkTrigger(user);
    await user.keyboard('架构{Enter}');

    await waitFor(() =>
      expect(lastDocument(onChange).content?.[0]?.content).toEqual([
        {
          type: 'internalLink',
          attrs: {
            targetDocumentId: architectureId,
            targetBlockId: null,
            label: '架构',
          },
        },
        { type: 'text', text: ' ' },
      ]),
    );
    expect(editor).not.toHaveTextContent('[[架构');
    expect(screen.queryByRole('listbox', { name: '链接到页面' })).not.toBeInTheDocument();
  });

  it('cycles internal-link results in both keyboard directions', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { unmount } = render(
      <DocumentEditor
        content={createEmptyDocument('block-1')}
        onChange={onChange}
        internalLinkItems={internalLinkItems}
      />,
    );
    let editor = screen.getByRole('textbox');

    await user.click(editor);
    await typeInternalLinkTrigger(user);
    await user.keyboard('{ArrowDown}{Enter}');
    await waitFor(() =>
      expect(lastDocument(onChange).content?.[0]?.content?.[0]?.attrs).toMatchObject({
        targetDocumentId: roadmapId,
      }),
    );

    unmount();
    const secondChange = vi.fn();
    render(
      <DocumentEditor
        content={createEmptyDocument('block-2')}
        onChange={secondChange}
        internalLinkItems={internalLinkItems}
      />,
    );
    editor = screen.getByRole('textbox');
    await user.click(editor);
    await typeInternalLinkTrigger(user);
    await user.keyboard('{ArrowUp}{Enter}');

    await waitFor(() =>
      expect(lastDocument(secondChange).content?.[0]?.content?.[0]?.attrs).toMatchObject({
        targetDocumentId: archiveId,
      }),
    );
  });

  it('closes an internal-link session on Escape, blur, or selection leaving its mapped range', async () => {
    const user = userEvent.setup();
    render(
      <DocumentEditor
        content={createEmptyDocument('block-1')}
        onChange={vi.fn()}
        internalLinkItems={internalLinkItems}
      />,
    );
    const editor = screen.getByRole('textbox');

    await user.click(editor);
    await typeInternalLinkTrigger(user);
    await user.keyboard('Road');
    expect(screen.getByRole('listbox', { name: '链接到页面' })).toBeVisible();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('listbox', { name: '链接到页面' })).not.toBeInTheDocument();

    await user.keyboard(' ');
    await typeInternalLinkTrigger(user);
    await user.keyboard('Road');
    expect(screen.getByRole('listbox', { name: '链接到页面' })).toBeVisible();
    placeCursor(editor, 0);
    await waitFor(() => {
      expect(screen.queryByRole('listbox', { name: '链接到页面' })).not.toBeInTheDocument();
    });

    placeCursor(editor, editor.textContent?.length ?? 0);
    await user.keyboard(' ');
    await typeInternalLinkTrigger(user);
    await user.keyboard('Road');
    expect(screen.getByRole('listbox', { name: '链接到页面' })).toBeVisible();
    fireEvent.blur(editor);
    expect(screen.queryByRole('listbox', { name: '链接到页面' })).not.toBeInTheDocument();
  });

  it('keeps the mapped internal-link query attached to pasted and in-range edits', async () => {
    const user = userEvent.setup();
    render(
      <DocumentEditor
        content={createEmptyDocument('block-1')}
        onChange={vi.fn()}
        internalLinkItems={internalLinkItems}
      />,
    );
    const editor = screen.getByRole('textbox');

    await user.click(editor);
    await typeInternalLinkTrigger(user);
    fireEvent.paste(editor, {
      clipboardData: {
        files: [],
        getData: (type: string) => (type === 'text/plain' ? 'Road' : ''),
        items: [],
        types: ['text/plain'],
      },
    });
    await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(1));
    expect(screen.getByRole('option', { name: 'Roadmap' })).toBeVisible();

    placeCursor(editor, 4);
    await user.keyboard('x');
    expect(editor).toHaveTextContent('[[Roxad');
    expect(screen.getByRole('status')).toHaveTextContent('没有找到匹配的页面');
  });

  it('shows an empty result and keeps focus when a link target is chosen by pointer', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <DocumentEditor
        content={createEmptyDocument('block-1')}
        onChange={onChange}
        internalLinkItems={internalLinkItems}
      />,
    );
    const editor = screen.getByRole('textbox');

    await user.click(editor);
    await typeInternalLinkTrigger(user);
    await user.keyboard('unknown');
    expect(screen.getByRole('status')).toHaveTextContent('没有找到匹配的页面');
    await user.keyboard('{Escape}');
    await typeInternalLinkTrigger(user);
    await user.keyboard('Road');
    const option = screen.getByRole('option', { name: 'Roadmap' });
    fireEvent.pointerDown(option);
    expect(editor).toHaveFocus();
    fireEvent.click(option);

    await waitFor(() =>
      expect(
        lastDocument(onChange).content?.[0]?.content?.find(node => node.type === 'internalLink')?.attrs,
      ).toMatchObject({
        targetDocumentId: roadmapId,
        targetBlockId: null,
      }),
    );
    expect(editor).toHaveFocus();
  });

  it('does not open or commit internal links during IME composition', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <DocumentEditor
        content={createEmptyDocument('block-1')}
        onChange={onChange}
        internalLinkItems={internalLinkItems}
      />,
    );
    const editor = screen.getByRole('textbox');

    fireEvent.compositionStart(editor);
    fireEvent.keyDown(editor, { key: '[', isComposing: true });
    fireEvent.keyDown(editor, { key: '[', isComposing: true });
    expect(screen.queryByRole('listbox', { name: '链接到页面' })).not.toBeInTheDocument();
    fireEvent.compositionEnd(editor);

    await user.click(editor);
    await typeInternalLinkTrigger(user);
    fireEvent.compositionStart(editor);
    fireEvent.keyDown(editor, { key: 'Enter', isComposing: true });
    expect(editor.querySelector('[data-internal-link]')).toBeNull();
    fireEvent.compositionEnd(editor);
  });

  it('does not expose the internal-link picker in read-only mode', () => {
    render(
      <DocumentEditor
        content={createEmptyDocument('block-1')}
        onChange={vi.fn()}
        internalLinkItems={internalLinkItems}
        editable={false}
      />,
    );
    const editor = screen.getByRole('textbox');

    fireEvent.keyDown(editor, { key: '[' });
    fireEvent.keyDown(editor, { key: '[' });

    expect(screen.queryByRole('listbox', { name: '链接到页面' })).not.toBeInTheDocument();
    expect(editor).toHaveAttribute('contenteditable', 'false');
  });

  it('wraps the current paragraph as a callout from its Chinese slash alias', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<DocumentEditor content={createEmptyDocument('callout-child')} onChange={onChange} />);
    const editor = screen.getByRole('textbox');

    await user.click(editor);
    await user.keyboard('/提示块{Enter}');

    await waitFor(() => expect(lastDocument(onChange).content?.[0]?.type).toBe('callout'));
    const callout = lastDocument(onChange).content?.[0];
    expect(callout?.attrs).toMatchObject({ kind: 'note', blockId: expect.any(String) });
    expect(callout?.attrs?.blockId).not.toBe('callout-child');
    expect(callout?.content?.[0]?.attrs?.blockId).toBe('callout-child');
  });

  it('renders callouts and unknown code languages in read-only history content', async () => {
    const content: EditorDocument = {
      type: 'doc',
      content: [
        {
          type: 'callout',
          attrs: { blockId: 'history-callout', kind: 'warning' },
          content: [
            {
              type: 'paragraph',
              attrs: { blockId: 'history-callout-child' },
              content: [{ type: 'text', text: '历史提示' }],
            },
          ],
        },
        {
          type: 'codeBlock',
          attrs: { blockId: 'history-code', language: 'unknown-example' },
          content: [{ type: 'text', text: 'val answer = 42' }],
        },
      ],
    };
    const onChange = vi.fn();
    render(<DocumentEditor content={content} onChange={onChange} editable={false} />);

    expect(await screen.findByRole('group', { name: '提示块' })).toHaveAttribute('data-blockid', 'history-callout');
    expect(screen.getByText('警告')).toBeVisible();
    const codeBlock = await screen.findByRole('group', { name: '代码块' });
    expect(codeBlock).toHaveAttribute('data-blockid', 'history-code');
    expect(screen.getByText('unknown-example（未启用高亮）')).toBeVisible();
    expect(codeBlock.querySelector('pre code')?.textContent).toBe('val answer = 42');
    expect(screen.queryByRole('combobox', { name: '代码语言' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '移除提示框' })).not.toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('opens a rendered internal link with its document and block target', async () => {
    const onOpenInternalLink = vi.fn();
    const content: EditorDocument = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { blockId: 'source-block' },
          content: [
            {
              type: 'internalLink',
              attrs: {
                targetDocumentId: architectureId,
                targetBlockId: 'target-block',
                label: '架构',
              },
            },
          ],
        },
      ],
    };
    render(<DocumentEditor content={content} onChange={vi.fn()} onOpenInternalLink={onOpenInternalLink} />);

    await userEvent.click(screen.getByRole('link', { name: '架构' }));

    expect(onOpenInternalLink).toHaveBeenCalledWith(architectureId, 'target-block');
  });
});

it('inserts a Mermaid code block by typing mer in the slash menu and pressing Enter', async () => {
  const user = userEvent.setup();
  const onChange = vi.fn();
  render(<DocumentEditor content={createEmptyDocument('mermaid-menu-block')} onChange={onChange} editable />);
  await user.click(screen.getByRole('textbox', { name: '正文编辑器' }));
  await user.keyboard('/mer');
  expect(await screen.findByRole('option', { name: /Mermaid 图表/ })).toBeVisible();
  await user.keyboard('{Enter}');
  expect(lastDocument(onChange).content?.[0]).toMatchObject({
    type: 'codeBlock',
    attrs: { language: 'mermaid', blockId: 'mermaid-menu-block' },
  });
});
it('opens find with Mod F only from the focused editor and ignores composition keyCode 229', async () => {
  render(<DocumentEditor content={createEmptyDocument('find-block')} onChange={vi.fn()} editable />);
  const body = screen.getByRole('textbox', { name: '正文编辑器' });
  fireEvent.keyDown(document, { key: 'f', metaKey: true });
  expect(screen.queryByRole('region', { name: '查找与替换' })).not.toBeInTheDocument();
  body.focus();
  fireEvent.keyDown(body, { key: 'f', metaKey: true, keyCode: 229 });
  expect(screen.queryByRole('region', { name: '查找与替换' })).not.toBeInTheDocument();
  fireEvent.keyDown(body, { key: 'f', metaKey: true });
  expect(await screen.findByRole('region', { name: '查找与替换' })).toBeVisible();
});

it('unfolds a details block from block actions while preserving its contents and ids', async () => {
  const user = userEvent.setup();
  render(
    <DocumentEditor
      content={{
        type: 'doc',
        content: [
          {
            type: 'details',
            attrs: { blockId: 'details-menu' },
            content: [
              { type: 'detailsSummary', content: [{ type: 'text', text: '摘要' }] },
              {
                type: 'detailsContent',
                content: [
                  {
                    type: 'paragraph',
                    attrs: { blockId: 'details-text' },
                    content: [{ type: 'text', text: '保留正文' }],
                  },
                ],
              },
            ],
          },
        ],
      }}
      onChange={vi.fn()}
    />,
  );
  const dom = screen.getByRole('textbox', { name: '正文编辑器' }) as HTMLElement & { editor: Editor };
  dom.editor.commands.setNodeSelection(0);
  await user.click(visibleBlockActions());
  await user.click(await screen.findByRole('menuitem', { name: '取消折叠，保留内容' }));
  expect(dom.querySelector('[data-type="details"]')).toBeNull();
  expect(dom.querySelector('[data-blockid="details-text"]')).toHaveTextContent('保留正文');
});
it.each([
  ['一级标题', 'heading'],
  ['无序列表', 'bulletList'],
  ['有序列表', 'orderedList'],
  ['待办列表', 'taskList'],
  ['Draw.io 图表', 'diagram'],
  ['双列排版', 'columns'],
  ['三列排版', 'columns'],
  ['折叠块', 'details'],
  ['表格', 'table'],
  ['代码块', 'codeBlock'],
  ['提示块', 'callout'],
  ['分隔线', 'horizontalRule'],
])('slash entry executes %s', async (label, type) => {
  const user = userEvent.setup();
  const onChange = vi.fn();
  render(<DocumentEditor content={createEmptyDocument('slash-insert')} onChange={onChange} />);
  await user.click(screen.getByRole('textbox', { name: '正文编辑器' }));
  await user.keyboard('/');
  const option = screen.getAllByRole('option').find(item => item.textContent?.includes(label));
  expect(option).toBeDefined();
  await user.click(option!);
  expect(lastDocument(onChange).content?.some(node => node.type === type)).toBe(true);
});

it('opens slash menu with full-width ／ and line-start 、 while ignoring mid-sentence 、', async () => {
  const user = userEvent.setup();
  render(<DocumentEditor content={createEmptyDocument('cn-slash')} onChange={vi.fn()} />);
  const editor = screen.getByRole('textbox', { name: '正文编辑器' });
  await user.click(editor);

  fireEvent.keyDown(editor, { key: '／' });
  expect(await screen.findByRole('listbox', { name: '插入块' })).toBeVisible();
  await user.keyboard('dm{Enter}');
  expect(editor.querySelector('pre')).not.toBeNull();

  const { unmount } = render(<DocumentEditor content={createEmptyDocument('cn-dunhao')} onChange={vi.fn()} />);
  const editors = screen.getAllByRole('textbox', { name: '正文编辑器' });
  const secondEditor = editors[1]!;
  await user.click(secondEditor);
  fireEvent.keyDown(secondEditor, { key: '、' });
  expect(await screen.findByRole('listbox', { name: '插入块' })).toBeVisible();
  fireEvent.keyDown(secondEditor, { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('listbox', { name: '插入块' })).not.toBeInTheDocument());
  unmount();

  render(
    <DocumentEditor
      content={{
        type: 'doc',
        content: [{ type: 'paragraph', attrs: { blockId: 'mid-line' }, content: [{ type: 'text', text: '苹果' }] }],
      }}
      onChange={vi.fn()}
    />,
  );
  const thirdEditor = screen.getAllByRole('textbox', { name: '正文编辑器' }).at(-1)!;
  await user.click(thirdEditor);
  placeCursor(thirdEditor, 2);
  fireEvent.keyDown(thirdEditor, { key: '、' });
  expect(screen.queryByRole('listbox', { name: '插入块' })).not.toBeInTheDocument();
});

it('opens internal link menu with Chinese 【【 and respects IME composing state', async () => {
  const user = userEvent.setup();
  const onChange = vi.fn();
  render(
    <DocumentEditor
      content={createEmptyDocument('cn-link')}
      onChange={onChange}
      internalLinkItems={internalLinkItems}
    />,
  );
  const editor = screen.getByRole('textbox', { name: '正文编辑器' });
  await user.click(editor);

  // Typing 【【 opens the internal link menu and inserts the selected internal link
  const dom = editor as HTMLElement & { editor: Editor };
  dom.editor.commands.insertContent('【');
  fireEvent.keyDown(editor, { key: '【' });
  expect(await screen.findByRole('listbox', { name: '链接到页面' })).toBeVisible();
  await user.keyboard('{Enter}');
  expect(editor.querySelector('a[data-internal-link]')).toHaveTextContent('架构');
});

it('guards Chinese menu triggers during IME composition and activates after compositionEnd commits', async () => {
  const user = userEvent.setup();
  render(<DocumentEditor content={createEmptyDocument('cn-ime-guard')} onChange={vi.fn()} />);
  const editor = screen.getByRole('textbox', { name: '正文编辑器' });
  await user.click(editor);

  fireEvent.compositionStart(editor);
  fireEvent.keyDown(editor, { key: '／', isComposing: true, keyCode: 229 });
  expect(screen.queryByRole('listbox', { name: '插入块' })).not.toBeInTheDocument();

  const dom = editor as HTMLElement & { editor: Editor };
  dom.editor.commands.insertContent('／');
  fireEvent.compositionEnd(editor, { data: '／' });
  expect(await screen.findByRole('listbox', { name: '插入块' })).toBeVisible();
});

it('mounts LinkHoverCard in editable mode when clicking an external link', async () => {
  render(
    <DocumentEditor
      content={{
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            attrs: { blockId: 'ext-link' },
            content: [
              { type: 'text', text: '官网', marks: [{ type: 'link', attrs: { href: 'https://dontskb.test/home' } }] },
            ],
          },
        ],
      }}
      onChange={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByRole('link', { name: '官网' }));
  const card = await screen.findByRole('dialog', { name: '链接操作' });
  expect(card).toBeVisible();
  expect(card).toHaveTextContent('https://dontskb.test/home');
});

it('exposes /问 AI 写作 only inside AskAgentContext and triggers askAgent after removing the slash command', async () => {
  const user = userEvent.setup();
  const askAgent = vi.fn();

  const { unmount } = render(<DocumentEditor content={createEmptyDocument('slash-no-ai')} onChange={vi.fn()} />);
  const standaloneEditor = screen.getByRole('textbox', { name: '正文编辑器' });
  await user.click(standaloneEditor);
  await user.keyboard('/ai');
  expect(screen.queryByRole('option', { name: /问 AI 写作/ })).not.toBeInTheDocument();
  unmount();

  render(
    <AskAgentContext.Provider value={{ askAgent }}>
      <DocumentEditor content={createEmptyDocument('slash-with-ai')} onChange={vi.fn()} />
    </AskAgentContext.Provider>,
  );
  const editor = screen.getByRole('textbox', { name: '正文编辑器' });
  await user.click(editor);
  await user.keyboard('/ai');
  const option = await screen.findByRole('option', { name: /问 AI 写作/ });
  expect(option).toBeVisible();
  await user.keyboard('{Enter}');

  expect(askAgent).toHaveBeenCalledWith({ text: '', from: 1, to: 1 });
  expect(editor.textContent).toBe('');

  await user.type(editor, '待提炼段落/ai');
  const intentsGroup = await screen.findByRole('group', { name: '快捷 AI 意图' });
  await user.click(within(intentsGroup).getByRole('button', { name: '提取关键信息' }));
  expect(askAgent).toHaveBeenLastCalledWith({
    text: '待提炼段落',
    from: 1,
    to: 6,
    prompt: expect.stringContaining('提取关键信息'),
    autoSend: true,
  });
  expect(editor.textContent).toBe('待提炼段落');
});

it.each<readonly [string, EditorDocument, string, string]>([
  [
    'orderedList with link mark omitted defaults',
    {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { blockId: 'lead-p' },
          content: [
            { type: 'text', text: '参考' },
            { type: 'text', text: '官网', marks: [{ type: 'link', attrs: { href: 'https://dontskb.test' } }] },
          ],
        },
        {
          type: 'orderedList',
          attrs: { blockId: 'ol-tail', start: 1 },
          content: [
            {
              type: 'listItem',
              attrs: { blockId: 'li-tail' },
              content: [
                { type: 'paragraph', attrs: { blockId: 'p-tail' }, content: [{ type: 'text', text: '末尾条目' }] },
              ],
            },
          ],
        },
      ],
    },
    'orderedList',
    'ol-tail',
  ],
  [
    'codeBlock',
    {
      type: 'doc',
      content: [
        {
          type: 'codeBlock',
          attrs: { blockId: 'cb-tail', language: 'ts' },
          content: [{ type: 'text', text: 'const ok = true;' }],
        },
      ],
    },
    'codeBlock',
    'cb-tail',
  ],
  [
    'table',
    {
      type: 'doc',
      content: [
        {
          type: 'table',
          attrs: { blockId: 'tbl-tail' },
          content: [
            {
              type: 'tableRow',
              attrs: { blockId: 'tr-tail' },
              content: [
                {
                  type: 'tableCell',
                  attrs: { blockId: 'tc-tail' },
                  content: [
                    { type: 'paragraph', attrs: { blockId: 'p-cell' }, content: [{ type: 'text', text: '格' }] },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
    'table',
    'tbl-tail',
  ],
  [
    'callout',
    {
      type: 'doc',
      content: [
        {
          type: 'callout',
          attrs: { blockId: 'co-tail', kind: 'note' },
          content: [{ type: 'paragraph', attrs: { blockId: 'p-co' }, content: [{ type: 'text', text: '提示' }] }],
        },
      ],
    },
    'callout',
    'co-tail',
  ],
  [
    'diagram',
    {
      type: 'doc',
      content: [{ type: 'diagram', attrs: { blockId: 'dg-tail' } }],
    },
    'diagram',
    'dg-tail',
  ],
])(
  'does not emit onChange when opening and unlocking a document ending with %s',
  async (_label, content, expectedTailType, expectedTailBlockId) => {
    const onChange = vi.fn();
    const { rerender } = render(<DocumentEditor content={content} onChange={onChange} editable={false} />);
    const editor = screen.getByRole('textbox', { name: '正文编辑器' });
    const dom = editor as HTMLElement & { editor?: Editor };
    expect(dom.editor?.state.doc.childCount).toBe(content.content?.length ?? 0);

    rerender(<DocumentEditor content={content} onChange={onChange} editable />);
    await new Promise(resolve => setTimeout(resolve, 60));

    expect(onChange).not.toHaveBeenCalled();
    const blocks = dom.editor?.getJSON().content ?? [];
    expect(blocks).toHaveLength(content.content?.length ?? 0);
    expect(blocks.at(-1)?.type).toBe(expectedTailType);
    expect(blocks.at(-1)?.attrs?.blockId).toBe(expectedTailBlockId);
  },
);
