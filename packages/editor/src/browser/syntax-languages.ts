import type { LanguageFn } from 'highlight.js';
import dart from 'highlight.js/lib/languages/dart';
import dockerfile from 'highlight.js/lib/languages/dockerfile';
import groovy from 'highlight.js/lib/languages/groovy';
import http from 'highlight.js/lib/languages/http';
import nginx from 'highlight.js/lib/languages/nginx';
import powershell from 'highlight.js/lib/languages/powershell';
import protobuf from 'highlight.js/lib/languages/protobuf';
import scala from 'highlight.js/lib/languages/scala';
import { common, createLowlight } from 'lowlight';

export interface SyntaxLanguage {
  value: string;
  label: string;
}

// Mermaid's source remains editable text; this grammar only decorates its tokens.
const mermaid: LanguageFn = hljs => ({
  name: 'Mermaid',
  keywords: {
    keyword:
      'graph flowchart sequenceDiagram classDiagram stateDiagram stateDiagram-v2 erDiagram gantt pie journey gitGraph mindmap timeline quadrantChart requirementDiagram architecture-beta block-beta packet-beta xychart-beta sankey-beta kanban radar-beta treemap-beta subgraph end direction participant actor activate deactivate autonumber loop alt else opt par and rect note Note over right left of as title section class classDef style linkStyle click accTitle accDescr',
    literal: 'TB TD BT LR RL true false',
  },
  contains: [
    hljs.COMMENT(/%%/, /$/),
    hljs.QUOTE_STRING_MODE,
    hljs.APOS_STRING_MODE,
    { scope: 'operator', match: /(?:--+|==+|\.\.+)[>|x)o]?|<--+|[|]/ },
    hljs.NUMBER_MODE,
  ],
});

const definitions: Record<string, [string, LanguageFn]> = {
  java: ['Java', common.java!],
  typescript: ['TypeScript', common.typescript!],
  javascript: ['JavaScript', common.javascript!],
  python: ['Python', common.python!],
  go: ['Go', common.go!],
  rust: ['Rust', common.rust!],
  kotlin: ['Kotlin', common.kotlin!],
  swift: ['Swift', common.swift!],
  c: ['C', common.c!],
  cpp: ['C++', common.cpp!],
  csharp: ['C#', common.csharp!],
  objectivec: ['Objective-C', common.objectivec!],
  dart: ['Dart', dart],
  ruby: ['Ruby', common.ruby!],
  php: ['PHP', common.php!],
  lua: ['Lua', common.lua!],
  perl: ['Perl', common.perl!],
  r: ['R', common.r!],
  scala: ['Scala', scala],
  groovy: ['Groovy / Gradle', groovy],
  json: ['JSON', common.json!],
  yaml: ['YAML', common.yaml!],
  ini: ['INI / TOML', common.ini!],
  sql: ['SQL', common.sql!],
  graphql: ['GraphQL', common.graphql!],
  protobuf: ['Protocol Buffers', protobuf],
  bash: ['Shell / Bash', common.bash!],
  powershell: ['PowerShell', powershell],
  console: ['终端会话', common.shell!],
  dockerfile: ['Dockerfile', dockerfile],
  nginx: ['Nginx', nginx],
  makefile: ['Makefile', common.makefile!],
  xml: ['HTML / XML', common.xml!],
  css: ['CSS', common.css!],
  scss: ['SCSS', common.scss!],
  less: ['Less', common.less!],
  markdown: ['Markdown', common.markdown!],
  diff: ['Diff / Patch', common.diff!],
  http: ['HTTP', http],
  mermaid: ['Mermaid', mermaid],
  'dontskb-chart': ['图表', common.json!],
  'dontskb-metrics': ['指标卡', common.json!],
  'dontskb-timeline': ['时间线', common.json!],
  'dontskb-tabs': ['分栏视图', common.json!],
  'dontskb-mindmap': ['思维导图', common.markdown!],
};
const aliases: Record<string, string[]> = {
  bash: ['sh', 'shell', 'zsh'],
  javascript: ['js', 'jsx'],
  typescript: ['ts', 'tsx'],
  python: ['py', 'python3'],
  ruby: ['rb'],
  rust: ['rs'],
  kotlin: ['kt', 'kts'],
  cpp: ['c++', 'cc', 'cxx'],
  csharp: ['c#', 'cs'],
  objectivec: ['objc', 'objective-c'],
  groovy: ['gradle'],
  yaml: ['yml'],
  ini: ['toml'],
  xml: ['html', 'htm', 'vue', 'svelte', 'svg'],
  markdown: ['md'],
  dockerfile: ['docker'],
  protobuf: ['proto'],
  powershell: ['ps1'],
  console: ['shellsession', 'shell-session'],
  diff: ['patch'],
  plaintext: ['text', 'txt', 'plain'],
};

export const syntaxLanguages: readonly SyntaxLanguage[] = [
  { value: '', label: '纯文本' },
  ...Object.entries(definitions).map(([value, [label]]) => ({ value, label })),
];
export const codeLowlight = createLowlight({
  ...Object.fromEntries(Object.entries(definitions).map(([value, [, grammar]]) => [value, grammar])),
  plaintext: common.plaintext!,
});
codeLowlight.registerAlias(aliases);

export function normalizeSyntaxLanguage(value: unknown): string {
  if (typeof value !== 'string') return '';
  const normalized = value.trim().toLowerCase();
  if (!normalized) return '';
  const canonical = Object.entries(aliases).find(([, names]) => names.includes(normalized))?.[0] ?? normalized;
  return canonical === 'plaintext' ? '' : canonical;
}
export function syntaxLanguageLabel(value: unknown): string {
  const normalized = normalizeSyntaxLanguage(value);
  return (
    syntaxLanguages.find(language => language.value === normalized)?.label ??
    (codeLowlight.registered(normalized) ? String(value) : `${String(value)}（未启用高亮）`)
  );
}

export function syntaxLanguageForFile(fileName: string, languageHint?: string): string {
  if (languageHint) return normalizeSyntaxLanguage(languageHint);
  const baseName = (fileName.split('/').pop() ?? fileName).toLowerCase();
  if (baseName === 'dockerfile' || baseName === 'makefile') return baseName;
  const dot = baseName.lastIndexOf('.');
  return dot > 0 ? normalizeSyntaxLanguage(baseName.slice(dot + 1)) : '';
}

// Never run auto-detection across all grammars while typing plain/unknown code.
export const editorCodeHighlighter = {
  ...codeLowlight,
  registered: (language: string) => codeLowlight.registered(normalizeSyntaxLanguage(language) || 'plaintext'),
  highlightAuto: (source: string) => codeLowlight.highlight('plaintext', source),
  highlight: (language: string, source: string) =>
    codeLowlight.highlight(normalizeSyntaxLanguage(language) || 'plaintext', source),
};
