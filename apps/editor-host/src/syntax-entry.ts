import { codeLowlight, normalizeSyntaxLanguage, syntaxLanguages } from '@dontskb/editor/browser/syntax-languages';

Object.assign(globalThis, {
  dontskbCodeSyntax: {
    highlighter: codeLowlight,
    normalize: normalizeSyntaxLanguage,
    languages: syntaxLanguages,
  },
});
