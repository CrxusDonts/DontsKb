import { AgentCodeBlock } from '@dontskb/ui/agent-code-block';
import { Link } from '@tanstack/react-router';
import { lazy, Suspense } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { getPlatform } from '../../platform/runtime';
import { agentDocumentTarget, safeAgentUrl } from './agent-stream';

const HighlightedCode = lazy(() =>
  import('./agent-highlighted-code').catch(() => ({ default: ({ code }: { code: string }) => code })),
);
export function AgentMarkdown({ text }: { text: string }) {
  return (
    <div className="agent-markdown">
      <ReactMarkdown
        skipHtml
        remarkPlugins={[remarkGfm]}
        urlTransform={safeAgentUrl}
        components={{
          img: ({ alt }) => <span>[图片：{alt || '未加载外部图片'}]</span>,
          a: ({ href, children }) => {
            const target = href ? agentDocumentTarget(href, getPlatform().apiOrigin) : null;
            return target ? (
              <Link
                to="/documents/$documentId"
                params={{ documentId: target.documentId }}
                search={target.block ? { block: target.block } : {}}
              >
                {children}
              </Link>
            ) : href ? (
              <a href={href} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">
                {children}
              </a>
            ) : (
              <span>{children}</span>
            );
          },
          pre: ({ children }) => <div className="min-w-0">{children}</div>,
          table: ({ children }) => (
            <div className="min-w-0 overflow-x-auto">
              <table>{children}</table>
            </div>
          ),
          code: ({ children, className }) =>
            className?.startsWith('language-') || String(children).includes('\n') ? (
              <AgentCodeBlock
                code={String(children).replace(/\n$/, '')}
                language={className?.replace('language-', '') ?? 'text'}
                showLineNumbers={false}
                renderCode={(code, language) => (
                  <Suspense fallback={code}>
                    <HighlightedCode code={code} language={language} />
                  </Suspense>
                )}
              />
            ) : (
              <code className={className}>{children}</code>
            ),
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}
