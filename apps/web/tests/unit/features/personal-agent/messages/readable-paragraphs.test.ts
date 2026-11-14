import { expect, it } from 'vitest';
import { readableParagraphs } from '../../../../../src/features/personal-agent/messages/readable-paragraphs';

it('preserves English text while separating long prose and leaves code blocks untouched', () => {
  const text = 'This is a long explanation with enough detail to make a readable paragraph. '.repeat(6);
  const code = { type: 'code', value: text };
  const tree: {
    type: string;
    children: { type: string; value?: string; children?: { type: string; value: string }[] }[];
  } = { type: 'root', children: [{ type: 'paragraph', children: [{ type: 'text', value: text }] }, code] };
  readableParagraphs()(tree);
  expect(tree.children.filter(node => node.type === 'paragraph').length).toBeGreaterThan(1);
  expect(tree.children.at(-1)).toBe(code);
  expect(
    tree.children
      .slice(0, -1)
      .flatMap(node => node.children ?? [])
      .map(node => node.value)
      .join(''),
  ).toBe(text);
});
