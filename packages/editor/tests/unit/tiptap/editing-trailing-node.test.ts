// @vitest-environment jsdom
import { Editor } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { EditorBlock, EditorDocument } from '../../../src/content-schema';
import { NodeRangeSelection } from '../../../src/tiptap/block-range-selection';
import { createEditorExtensions } from '../../../src/tiptap/create-editor-extensions';

const editors: Editor[] = [];

function mount(content: EditorDocument, options: { editable?: boolean; onUpdate?: () => void } = {}): Editor {
  const editor = new Editor({
    extensions: createEditorExtensions(),
    content,
    editable: options.editable ?? true,
    ...(options.onUpdate ? { onUpdate: options.onUpdate } : {}),
  });
  editors.push(editor);
  return editor;
}

afterEach(() => {
  while (editors.length > 0) {
    editors.pop()!.destroy();
  }
});

function nonParagraphFixtures(): Array<[string, EditorBlock]> {
  return [
    [
      'orderedList',
      {
        type: 'orderedList',
        attrs: { blockId: 'ol-end', start: 1 },
        content: [
          {
            type: 'listItem',
            attrs: { blockId: 'li-end' },
            content: [{ type: 'paragraph', attrs: { blockId: 'p-ol' }, content: [{ type: 'text', text: '条目' }] }],
          },
        ],
      },
    ],
    [
      'bulletList',
      {
        type: 'bulletList',
        attrs: { blockId: 'bl-end' },
        content: [
          {
            type: 'listItem',
            attrs: { blockId: 'bli-end' },
            content: [{ type: 'paragraph', attrs: { blockId: 'p-bl' }, content: [{ type: 'text', text: '项目' }] }],
          },
        ],
      },
    ],
    [
      'codeBlock',
      {
        type: 'codeBlock',
        attrs: { blockId: 'cb-end', language: 'ts', widthPercent: 100, alignment: 'left', blockHeight: null },
        content: [{ type: 'text', text: 'const x = 1;' }],
      },
    ],
    [
      'table',
      {
        type: 'table',
        attrs: { blockId: 'tbl-end' },
        content: [
          {
            type: 'tableRow',
            attrs: { blockId: 'tr-end' },
            content: [
              {
                type: 'tableCell',
                attrs: { blockId: 'tc-end', colspan: 1, rowspan: 1, colwidth: null },
                content: [{ type: 'paragraph', attrs: { blockId: 'p-tc' }, content: [{ type: 'text', text: '格' }] }],
              },
            ],
          },
        ],
      },
    ],
    [
      'callout',
      {
        type: 'callout',
        attrs: { blockId: 'co-end', kind: 'note' },
        content: [{ type: 'paragraph', attrs: { blockId: 'p-co' }, content: [{ type: 'text', text: '提示' }] }],
      },
    ],
    [
      'diagram',
      {
        type: 'diagram',
        attrs: {
          blockId: 'dg-end',
          title: '图表',
          sourceAssetId: null,
          previewAssetId: null,
          widthPercent: 100,
          alignment: 'left',
          blockHeight: null,
        },
      },
    ],
    [
      'heading',
      {
        type: 'heading',
        attrs: { blockId: 'h-end', level: 2, textAlign: null },
        content: [{ type: 'text', text: '结尾标题' }],
      },
    ],
    [
      'details',
      {
        type: 'details',
        attrs: { blockId: 'dt-end' },
        content: [
          { type: 'detailsSummary', attrs: { blockId: 'ds-end' }, content: [{ type: 'text', text: '摘要' }] },
          {
            type: 'detailsContent',
            attrs: { blockId: 'dc-end' },
            content: [{ type: 'paragraph', attrs: { blockId: 'p-dc' }, content: [{ type: 'text', text: '内容' }] }],
          },
        ],
      },
    ],
    [
      'columns',
      {
        type: 'columns',
        attrs: { blockId: 'cols-end', ratios: [50, 50] },
        content: [
          {
            type: 'column',
            attrs: { blockId: 'col-1' },
            content: [{ type: 'paragraph', attrs: { blockId: 'p-c1' }, content: [{ type: 'text', text: '左' }] }],
          },
          {
            type: 'column',
            attrs: { blockId: 'col-2' },
            content: [{ type: 'paragraph', attrs: { blockId: 'p-c2' }, content: [{ type: 'text', text: '右' }] }],
          },
        ],
      },
    ],
    ['horizontalRule', { type: 'horizontalRule', attrs: { blockId: 'hr-end' } }],
  ];
}

describe('EditingTrailingNode & UniqueID open behavior', () => {
  it.each(nonParagraphFixtures())(
    'does not mutate a document ending with %s on mount, selection change, or meta dispatch',
    async (name, tailBlock) => {
      const onUpdate = vi.fn();
      const content: EditorDocument = {
        type: 'doc',
        content: [
          { type: 'paragraph', attrs: { blockId: 'lead' }, content: [{ type: 'text', text: '导语' }] },
          tailBlock,
        ],
      };
      const editor = mount(content, { onUpdate });
      await new Promise(resolve => setTimeout(resolve, 40));

      editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, 2)));
      editor.view.dispatch(editor.state.tr.setMeta('syntaxRefresh', true));
      await new Promise(resolve => setTimeout(resolve, 20));

      expect(onUpdate).not.toHaveBeenCalled();
      const blocks = editor.getJSON().content ?? [];
      expect(blocks).toHaveLength(2);
      expect(blocks[1]!.type).toBe(name);
    },
  );

  it('does not append a trailing paragraph when editing an earlier block or calling non-history setContent', () => {
    const content: EditorDocument = {
      type: 'doc',
      content: [
        { type: 'paragraph', attrs: { blockId: 'lead' }, content: [{ type: 'text', text: '第一段' }] },
        {
          type: 'orderedList',
          attrs: { blockId: 'ol-end', start: 1 },
          content: [
            {
              type: 'listItem',
              attrs: { blockId: 'li-end' },
              content: [{ type: 'paragraph', attrs: { blockId: 'p-ol' }, content: [{ type: 'text', text: '条目' }] }],
            },
          ],
        },
      ],
    };
    const editor = mount(content);
    const original = editor.getJSON();

    editor.view.dispatch(editor.state.tr.insertText('新增', 2));
    expect(editor.getJSON().content).toHaveLength(2);
    expect(editor.getJSON().content![1]!.type).toBe('orderedList');

    expect(editor.commands.undo()).toBe(true);
    expect(editor.getJSON()).toEqual(original);

    editor.chain().setContent(original, { emitUpdate: false }).setMeta('addToHistory', false).run();
    expect(editor.getJSON()).toEqual(original);
  });

  it('still appends a trailing paragraph when converting the final paragraph to taskList and undoes cleanly', async () => {
    const editor = mount({
      type: 'doc',
      content: [
        { type: 'paragraph', attrs: { blockId: 'p1' }, content: [{ type: 'text', text: 'one' }] },
        { type: 'paragraph', attrs: { blockId: 'p2' }, content: [{ type: 'text', text: 'two' }] },
      ],
    });
    const original = editor.getJSON();
    editor.view.dispatch(
      editor.state.tr.setSelection(NodeRangeSelection.create(editor.state.doc, 0, editor.state.doc.content.size, 0)),
    );
    expect(editor.commands.convertSelectedBlocks('taskList')).toBe(true);

    const blocks = editor.getJSON().content ?? [];
    expect(blocks).toHaveLength(2);
    expect(blocks[0]!.type).toBe('taskList');
    expect(blocks[1]!.type).toBe('paragraph');
    expect(typeof blocks[1]!.attrs?.blockId).toBe('string');

    expect(editor.commands.undo()).toBe(true);
    expect(editor.getJSON()).toEqual(original);
  });
});
