import { describe, expect, it } from 'vitest';
import { codeLowlight, syntaxLanguageLabel, syntaxLanguages } from '@dontskb/editor/browser/syntax-languages';

const samples = [
  ['kotlin', 'fun main() { val name = "hello" }'],
  ['go', 'package main\nfunc main() { println("hello") }'],
  ['rust', 'fn main() { let value = 42; }'],
  ['yaml', 'services:\n  web:\n    image: "nginx"'],
  ['dockerfile', 'FROM node:22\nRUN npm install'],
  ['protobuf', 'syntax = "proto3";\nmessage User { string name = 1; }'],
  ['mermaid', 'flowchart LR\n%% comment\nA["Start"] --> B["Done"]'],
] as const;
describe('syntax language coverage', () => {
  it.each(samples)('tokenizes %s while retaining exact source text', (language, source) => {
    const tree = codeLowlight.highlight(language, source);
    type TextTree = { type: string; value?: string; children?: readonly TextTree[] };
    const flatten = (node: TextTree): string =>
      typeof node.value === 'string' ? node.value : (node.children ?? []).map(flatten).join('');
    expect(flatten(tree)).toBe(source);
    expect(JSON.stringify(tree)).toContain('hljs-');
  });
  it.each([
    ['ts', 'TypeScript'],
    ['yml', 'YAML'],
    ['C++', 'C++'],
    ['py', 'Python'],
    ['sh', 'Shell / Bash'],
    ['html', 'HTML / XML'],
  ])('labels %s as supported', (alias, label) => {
    expect(syntaxLanguageLabel(alias)).toBe(label);
  });
  it('registers every selectable grammar and keeps unknown languages explicit', () => {
    for (const item of syntaxLanguages) if (item.value) expect(codeLowlight.registered(item.value)).toBe(true);
    expect(syntaxLanguageLabel('unknown-example')).toContain('未启用高亮');
  });
  it('registers dontskb rich block languages with Chinese labels and highlighting', () => {
    expect(syntaxLanguageLabel('dontskb-chart')).toBe('图表');
    expect(syntaxLanguageLabel('dontskb-metrics')).toBe('指标卡');
    expect(syntaxLanguageLabel('dontskb-timeline')).toBe('时间线');
    expect(syntaxLanguageLabel('dontskb-tabs')).toBe('分栏视图');
    expect(syntaxLanguageLabel('dontskb-mindmap')).toBe('思维导图');
    for (const lang of ['dontskb-chart', 'dontskb-metrics', 'dontskb-timeline', 'dontskb-tabs', 'dontskb-mindmap']) {
      expect(codeLowlight.registered(lang)).toBe(true);
    }
  });
});
