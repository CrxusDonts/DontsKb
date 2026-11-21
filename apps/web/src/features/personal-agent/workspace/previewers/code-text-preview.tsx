import { type ReactNode, useMemo } from 'react';
import { codeLowlight, normalizeSyntaxLanguage, syntaxLanguageLabel } from '../../../../ui/syntax-languages';
import '../../../editor/editor-content.css';
import { truncatePreviewText } from './file-loader';

type HastNode = {
  type: string;
  value?: string;
  tagName?: string;
  properties?: { className?: string[] | string };
  children?: HastNode[];
};

function renderHast(nodes: HastNode[], keyPrefix = ''): ReactNode[] {
  return nodes.map((node, index) => {
    const key = `${keyPrefix}${index}`;
    if (node.type === 'text') return node.value ?? '';
    if (node.type === 'element' && node.tagName === 'span') {
      const cls = Array.isArray(node.properties?.className)
        ? node.properties.className.join(' ')
        : node.properties?.className;
      return (
        <span key={key} className={cls}>
          {node.children ? renderHast(node.children, `${key}-`) : null}
        </span>
      );
    }
    if (node.children) return <span key={key}>{renderHast(node.children, `${key}-`)}</span>;
    return null;
  });
}

function guessLanguage(fileName: string, languageHint?: string): string {
  if (languageHint) return normalizeSyntaxLanguage(languageHint);
  const clean = fileName.split('/').pop() ?? fileName;
  const lower = clean.toLowerCase();
  if (lower === 'dockerfile') return 'dockerfile';
  if (lower === 'makefile') return 'makefile';
  const dot = lower.lastIndexOf('.');
  if (dot <= 0) return '';
  return normalizeSyntaxLanguage(lower.slice(dot + 1));
}

export function CodeTextPreview({
  text,
  fileName,
  languageHint,
  headerMeta,
}: {
  text: string;
  fileName: string;
  languageHint?: string;
  headerMeta?: ReactNode;
}) {
  const { slice, truncated } = useMemo(() => truncatePreviewText(text), [text]);
  const language = useMemo(() => guessLanguage(fileName, languageHint), [fileName, languageHint]);
  const highlighted = useMemo(() => {
    if (!language || !codeLowlight.registered(language) || slice.length > 120_000) return null;
    try {
      const root = codeLowlight.highlight(language, slice) as unknown as { children?: HastNode[] };
      return root.children ? renderHast(root.children) : null;
    } catch {
      return null;
    }
  }, [language, slice]);

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-kb-fg-muted">
        {headerMeta ? (
          <div className="flex min-w-0 flex-1 items-center gap-2">{headerMeta}</div>
        ) : (
          <span>{language ? syntaxLanguageLabel(language) : '纯文本'}</span>
        )}
        <div className="flex shrink-0 items-center gap-2">
          {headerMeta && (
            <span className="text-kb-fg-faint">{language ? syntaxLanguageLabel(language) : '纯文本'}</span>
          )}
          {truncated && <span>预览显示前 {slice.length.toLocaleString('zh-CN')} 个字符，下载可获得完整文件</span>}
        </div>
      </div>
      <div className="code-block min-h-0 min-w-0 flex-1 overflow-auto rounded-kb-control border border-kb-line bg-kb-surface">
        <pre
          aria-label={`代码预览 ${fileName}`}
          tabIndex={0}
          className="m-0 min-h-40 p-3.5 font-mono text-xs leading-6 text-kb-fg"
        >
          <code>{highlighted ?? slice}</code>
        </pre>
      </div>
    </div>
  );
}
