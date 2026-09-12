// @vitest-environment jsdom

import { generateJSON } from '@tiptap/core';
import { describe, expect, it } from 'vitest';

import { createTestEditor } from '../support/create-test-editor';
import { normalizeSafeLink } from '../../src/safe-link';
import { createEditorExtensions } from '../../src/tiptap/create-editor-extensions';

describe('normalizeSafeLink', () => {
  it.each([
    ['https://example.test/path?q=1', 'https://example.test/path?q=1'],
    [' http://example.test/docs ', 'http://example.test/docs'],
    ['mailto:hello@example.test', 'mailto:hello@example.test'],
    ['example.test/notes', 'https://example.test/notes'],
    ['https://localhost:3000', 'https://localhost:3000'],
    ['HTTP://Example.test/Path', 'HTTP://Example.test/Path'],
    ['Mailto:User@Example.test', 'Mailto:User@Example.test'],
  ])('normalizes an allowed link %s', (value, expected) => {
    expect(normalizeSafeLink(value)).toBe(expected);
  });

  it.each([
    ['localhost:3000', 'https://localhost:3000'],
    ['localhost:3000/docs', 'https://localhost:3000/docs'],
    ['example.test:8080', 'https://example.test:8080'],
  ])('treats host:port as a bare host rather than a scheme: %s', (value, expected) => {
    expect(normalizeSafeLink(value)).toBe(expected);
  });

  it.each([
    '',
    '   ',
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'file:///tmp/private.txt',
    'vbscript:msgbox(1)',
    'mailto:',
    'mailto:no-at-sign',
    'https:',
    'JAVASCRIPT:alert(1)',
    'DATA:text/html,<b>demo</b>',
    'https://example.test/a\u0000b',
    'https://ex\tample.test',
    'https://example.test/a b',
    'https://example.test/\u007f',
  ])('rejects unsafe or unusable input %s', value => {
    expect(normalizeSafeLink(value)).toBeNull();
  });

  it('keeps safe imported link marks and strips executable links', () => {
    expect(
      generateJSON(
        '<p><a href="https://example.test/safe">safe</a> <a href="javascript:alert(1)">unsafe</a></p>',
        createEditorExtensions(),
      ).content?.[0]?.content,
    ).toEqual([
      {
        type: 'text',
        marks: [
          {
            type: 'link',
            attrs: {
              href: 'https://example.test/safe',
              target: '_blank',
              rel: 'noopener noreferrer nofollow',
              class: null,
              title: null,
            },
          },
        ],
        text: 'safe',
      },
      { type: 'text', text: ' unsafe' },
    ]);
  });
});

describe('link extension autolink gating', () => {
  it.each([
    ['https://example.test/docs', 'https://example.test/docs'],
    ['localhost:3000/docs', 'https://localhost:3000/docs'],
    ['MAILTO:hello@example.test', 'MAILTO:hello@example.test'],
  ])('autolinks typed safe text and keeps the normalized href: %s', (text, href) => {
    const editor = createTestEditor('<p></p>');
    editor.commands.insertContent(`${text} `);
    const firstTextNode = editor.getJSON().content?.[0]?.content?.[0];
    expect(firstTextNode).toMatchObject({
      type: 'text',
      text,
      marks: [{ type: 'link', attrs: { href } }],
    });
    editor.destroy();
  });

  it.each(['javascript:alert(1)', 'file:///tmp/private.txt'])(
    'leaves typed disallowed-scheme text unlinked: %s',
    text => {
      const editor = createTestEditor('<p></p>');
      editor.commands.insertContent(`${text} `);
      const nodes = editor.getJSON().content?.[0]?.content ?? [];
      expect(nodes).toHaveLength(1);
      expect(nodes[0]?.marks).toBeUndefined();
      editor.destroy();
    },
  );
});
