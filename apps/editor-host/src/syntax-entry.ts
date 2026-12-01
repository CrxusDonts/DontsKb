import {
  codeLowlight,
  normalizeSyntaxLanguage,
  syntaxLanguageForFile,
  syntaxLanguageLabel,
  syntaxLanguages,
} from '@dontskb/editor/browser/syntax-languages';

type SyntaxNode = ReturnType<typeof codeLowlight.highlight>['children'][number];
type SourceSpan = [end: number, scopes: string];

function highlightPreview(source: string | null, fileName: string, languageHint?: string) {
  const language = syntaxLanguageForFile(fileName, languageHint);
  const label = syntaxLanguageLabel(language);
  const fallback = { label, spans: [] };
  if (!source || source.length > 120_000 || !language || !codeLowlight.registered(language)) return fallback;

  const spans: SourceSpan[] = [];
  let offset = 0;
  function collect(nodes: readonly SyntaxNode[], scopes: string): boolean {
    for (const node of nodes) {
      if (node.type === 'text' && node.value.length) {
        offset += node.value.length;
        const previous = spans.at(-1);
        if (previous?.[1] === scopes) previous[0] = offset;
        else spans.push([offset, scopes]);
        if (spans.length > 20_000) return false;
      } else if (node.type === 'element') {
        const classes = node.properties.className;
        const local = Array.isArray(classes) ? classes.join(' ') : typeof classes === 'string' ? classes : '';
        if (!collect(node.children, local ? `${scopes} ${local}`.trim() : scopes)) return false;
      }
    }
    return true;
  }

  try {
    const tree = codeLowlight.highlight(language, source);
    return collect(tree.children, '') && offset === source.length ? { label, spans } : fallback;
  } catch {
    return fallback;
  }
}

Object.assign(globalThis, {
  dontskbCodeSyntax: {
    highlighter: codeLowlight,
    normalize: normalizeSyntaxLanguage,
    languages: syntaxLanguages,
    highlightPreview,
  },
});
