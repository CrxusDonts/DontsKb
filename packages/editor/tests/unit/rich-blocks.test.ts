import { describe, expect, it } from 'vitest';
import { parseRichBlock } from '../../src/rich-blocks';
import cases from '../fixtures/rich-blocks-v1.json';

describe('Rich Block v1 contract', () => {
  it.each(cases)('$name', ({ language, source, valid }) => {
    const result = parseRichBlock(language, source);
    expect(result.ok).toBe(valid);
    expect(result.language).toBe(language.trim().toLowerCase());
  });
});
