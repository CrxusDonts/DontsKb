// @vitest-environment jsdom
import { Editor } from '@tiptap/core';
import { describe, expect, it } from 'vitest';
import { createEditorExtensions, menuTriggerAtSelection } from '../../../src';

function createEditor(text: string, cursorOffset?: number, blockType: 'paragraph' | 'codeBlock' = 'paragraph') {
  const editor = new Editor({
    extensions: createEditorExtensions(),
    content: {
      type: 'doc',
      content: [
        {
          type: blockType,
          attrs: { blockId: 'block-1' },
          ...(text ? { content: [{ type: 'text', text }] } : {}),
        },
      ],
    },
  });
  const offset = cursorOffset ?? text.length;
  editor.commands.setTextSelection(1 + offset);
  return editor;
}

describe('menuTriggerAtSelection', () => {
  it('detects slash triggers at block start or after whitespace', () => {
    const atStart = createEditor('/h1');
    expect(menuTriggerAtSelection(atStart)).toEqual({
      kind: 'slash',
      session: { from: 1, to: 4 },
      query: 'h1',
    });
    atStart.destroy();

    const afterSpace = createEditor('hello ／ai');
    expect(menuTriggerAtSelection(afterSpace)).toEqual({
      kind: 'slash',
      session: { from: 7, to: 10 },
      query: 'ai',
    });
    afterSpace.destroy();

    const fullWidthCommaAtStart = createEditor('、表格');
    expect(menuTriggerAtSelection(fullWidthCommaAtStart)).toEqual({
      kind: 'slash',
      session: { from: 1, to: 4 },
      query: '表格',
    });
    fullWidthCommaAtStart.destroy();
  });

  it('ignores non-start 、, inline paths, and code blocks', () => {
    const midComma = createEditor('前缀 、表格');
    expect(menuTriggerAtSelection(midComma)).toBeNull();
    midComma.destroy();

    const url = createEditor('https://example.com/path');
    expect(menuTriggerAtSelection(url)).toBeNull();
    url.destroy();

    const code = createEditor('/ai', undefined, 'codeBlock');
    expect(menuTriggerAtSelection(code)).toBeNull();
    code.destroy();
  });

  it('detects [[ and 【【 internal link triggers', () => {
    const ascii = createEditor('参考 [[架构');
    expect(menuTriggerAtSelection(ascii)).toEqual({
      kind: 'internalLink',
      session: { from: 4, to: 8 },
      query: '架构',
    });
    ascii.destroy();

    const cjk = createEditor('【【');
    expect(menuTriggerAtSelection(cjk)).toEqual({
      kind: 'internalLink',
      session: { from: 1, to: 3 },
      query: '',
    });
    cjk.destroy();

    const closed = createEditor('[[done]] ');
    expect(menuTriggerAtSelection(closed)).toBeNull();
    closed.destroy();
  });
});
