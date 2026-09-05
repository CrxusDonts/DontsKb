// @vitest-environment jsdom

import { Editor, getSchema } from '@tiptap/core';
import { describe, expect, it } from 'vitest';

import { createEditorExtensions } from './create-editor-extensions';
import { parseCalloutAttributes } from './callout';

const calloutFixture = {
  type: 'doc',
  content: [{
    type: 'callout',
    attrs: { blockId: 'callout-v2', kind: 'tip' },
    content: [{
      type: 'paragraph',
      attrs: { blockId: 'callout-paragraph-v2' },
      content: [{ type: 'text', text: 'Keep this', marks: [{ type: 'highlight' }] }],
    }],
  }],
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
      content: [{
        type: 'paragraph',
        attrs: { blockId: 'kept-paragraph' },
        content: [{ type: 'text', text: 'Keep my identity' }],
      }],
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

  it.each(['note', 'tip', 'warning'] as const)('accepts the canonical %s kind', (kind) => {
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
