import { expect, it } from 'vitest';
import { codeBlockLanguage } from '../src/lib/code-block';

const code = (dataset: Record<string, string>, classes: string[] = []) =>
  ({ dataset, classList: classes }) as unknown as HTMLElement;

it('reads Java projection data-language so Mermaid and highlighting are enabled', () => {
  expect(codeBlockLanguage(code({ language: 'Mermaid' }))).toBe('mermaid');
  expect(codeBlockLanguage(code({ language: 'javascript' }))).toBe('javascript');
});
it('retains language class support and plain code behavior', () => {
  expect(codeBlockLanguage(code({}, ['language-TypeScript']))).toBe('typescript');
  expect(codeBlockLanguage(code({}))).toBeUndefined();
});
