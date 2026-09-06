import { describe, expect, it } from 'vitest';

import { normalizeSafeLink } from './safe-link';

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
  ])('rejects unsafe or unusable input %s', (value) => {
    expect(normalizeSafeLink(value)).toBeNull();
  });
});
