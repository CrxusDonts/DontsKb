import bash from 'highlight.js/lib/languages/bash';
import css from 'highlight.js/lib/languages/css';
import java from 'highlight.js/lib/languages/java';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import markdown from 'highlight.js/lib/languages/markdown';
import python from 'highlight.js/lib/languages/python';
import plaintext from 'highlight.js/lib/languages/plaintext';
import sql from 'highlight.js/lib/languages/sql';
import typescript from 'highlight.js/lib/languages/typescript';
import xml from 'highlight.js/lib/languages/xml';
import { createLowlight } from 'lowlight';

export interface SyntaxLanguage {
  value: string;
  label: string;
}

export const syntaxLanguages: readonly SyntaxLanguage[] = [
  { value: '', label: '纯文本' },
  { value: 'java', label: 'Java' },
  { value: 'typescript', label: 'TypeScript' },
  { value: 'javascript', label: 'JavaScript' },
  { value: 'json', label: 'JSON' },
  { value: 'sql', label: 'SQL' },
  { value: 'bash', label: 'Shell / Bash' },
  { value: 'python', label: 'Python' },
  { value: 'html', label: 'HTML' },
  { value: 'css', label: 'CSS' },
  { value: 'markdown', label: 'Markdown' },
  { value: 'mermaid', label: 'Mermaid' },
];

export const codeLowlight = createLowlight({
  bash,
  css,
  java,
  javascript,
  json,
  markdown,
  mermaid: plaintext,
  python,
  sql,
  typescript,
  xml,
});
codeLowlight.registerAlias({
  bash: ['sh', 'shell'],
  javascript: ['js', 'jsx'],
  markdown: ['md'],
  typescript: ['ts', 'tsx'],
  xml: ['html'],
});

export function syntaxLanguageLabel(value: unknown): string {
  if (typeof value !== 'string' || value.length === 0) return '纯文本';
  return syntaxLanguages.find((language) => language.value === value)?.label
    ?? `${value}（未启用高亮）`;
}
