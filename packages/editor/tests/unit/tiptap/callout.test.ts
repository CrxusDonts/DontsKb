// @vitest-environment jsdom

import { Editor, getSchema } from '@tiptap/core';
import { describe, expect, it } from 'vitest';

import { createEditorExtensions } from '../../../src/tiptap/create-editor-extensions';
import { parseCalloutAttributes } from '../../../src/tiptap/callout';

const calloutFixture = {
  type: 'doc',
  content: [
    {
      type: 'callout',
      attrs: { blockId: 'callout-v2', kind: 'tip' },
      content: [
        {
          type: 'paragraph',
          attrs: { blockId: 'callout-paragraph-v2', textAlign: null },
          content: [{ type: 'text', text: 'Keep this', marks: [{ type: 'highlight', attrs: { color: null } }] }],
        },
      ],
    },
  ],
};

describe('callout extension', () => {
  it('registers a block container that keeps existing child block ids', () => {
    const schema = getSchema(createEditorExtensions());
    const callout = calloutFixture.content[0]!;

    const parsed = schema.nodeFromJSON(calloutFixture);

    expect(parsed.toJSON()).toEqual(calloutFixture);
    expect(parsed.firstChild?.type.name).toBe('callout');
    expect(parsed.firstChild?.content.toJSON()).toEqual(callout.content);
  });

  it('preserves child block ids while wrapping and unwrapping a callout', () => {
    const original = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { blockId: 'kept-paragraph', textAlign: null },
          content: [{ type: 'text', text: 'Keep my identity' }],
        },
      ],
    };
    const editor = new Editor({ extensions: createEditorExtensions(), content: original });
    editor.commands.selectAll();

    expect(editor.commands.wrapIn('callout', { blockId: 'callout-wrapper', kind: 'note' })).toBe(true);
    const wrapped = editor.getJSON() as {
      content?: Array<{ content?: Array<{ attrs?: Record<string, unknown> }> }>;
    };
    expect(wrapped.content?.[0]?.content?.[0]?.attrs?.blockId).toBe('kept-paragraph');
    editor.commands.setTextSelection(2);
    expect(editor.commands.lift('callout')).toBe(true);
    expect(editor.getJSON().content?.[0]).toEqual(original.content[0]);

    editor.destroy();
  });

  it('undoes and redoes a callout wrap without changing container or child identities', () => {
    const original = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { blockId: 'undo-paragraph', textAlign: null },
          content: [{ type: 'text', text: 'Undo-safe callout' }],
        },
      ],
    };
    const editor = new Editor({ extensions: createEditorExtensions(), content: original });
    editor.commands.selectAll();
    expect(editor.commands.wrapIn('callout', { blockId: 'undo-callout', kind: 'warning' })).toBe(true);
    const wrapped = editor.getJSON();

    expect(editor.commands.undo()).toBe(true);
    expect(editor.getJSON()).toEqual(original);
    expect(editor.commands.redo()).toBe(true);
    expect(editor.getJSON()).toEqual(wrapped);
    const redone = editor.getJSON() as {
      content?: Array<{
        attrs?: Record<string, unknown>;
        content?: Array<{ attrs?: Record<string, unknown> }>;
      }>;
    };
    expect(redone.content?.[0]?.attrs).toEqual({ blockId: 'undo-callout', kind: 'warning' });
    expect(redone.content?.[0]?.content?.[0]?.attrs?.blockId).toBe('undo-paragraph');

    editor.destroy();
  });

  it('undoes and redoes highlight with the default highlight color', () => {
    const editor = new Editor({
      extensions: createEditorExtensions(),
      content: {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            attrs: { blockId: 'highlight-paragraph' },
            content: [{ type: 'text', text: 'Highlight history' }],
          },
        ],
      },
    });
    editor.commands.selectAll();
    expect(editor.commands.toggleHighlight()).toBe(true);
    const highlighted = editor.getJSON();
    expect(highlighted.content?.[0]?.content?.[0]?.marks).toEqual([{ type: 'highlight', attrs: { color: null } }]);

    expect(editor.commands.undo()).toBe(true);
    expect(editor.getJSON().content?.[0]?.content?.[0]?.marks).toBeUndefined();
    expect(editor.commands.redo()).toBe(true);
    expect(editor.getJSON()).toEqual(highlighted);

    editor.destroy();
  });

  it.each(['note', 'tip', 'warning'] as const)('accepts the canonical %s kind', kind => {
    expect(parseCalloutAttributes({ blockId: `callout-${kind}`, kind })).toEqual({
      blockId: `callout-${kind}`,
      kind,
    });
  });

  it('rejects unknown kinds and custom attributes', () => {
    expect(() => parseCalloutAttributes({ blockId: 'callout-danger', kind: 'danger' })).toThrow();
    expect(() => parseCalloutAttributes({ blockId: 'callout-note', kind: 'note', color: 'red' })).toThrow();
  });
});
