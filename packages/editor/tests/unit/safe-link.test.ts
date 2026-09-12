// @vitest-environment jsdom

import { generateJSON } from '@tiptap/core';
import { describe, expect, it } from 'vitest';

import { normalizeSafeLink } from '../../src/safe-link';
import { createEditorExtensions } from '../../src/tiptap/create-editor-extensions';

describe('normalizeSafeLink', () => {
  it.each([
    ['https://example.test/path?q=1', 'https://example.test/path?q=1'],
    [' http://example.test/docs ', 'http://example.test/docs'],
    ['mailto:hello@example.test', 'mailto:hello@example.test'],
    ['example.test/notes', 'https://example.test/notes'],
  ])('normalizes an allowed link %s', (value, expected) => {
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
