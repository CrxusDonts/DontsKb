import { cn } from '@dontskb/ui/kit/cn';
import { Check, Copy, WrapText } from 'lucide-react';
import { type ComponentProps, type ReactNode, isValidElement, useEffect, useRef, useState } from 'react';

const DEFAULT_WRAP_LANGUAGES = new Set(['', 'markdown', 'md', 'text', 'txt', 'plaintext', 'plain', 'prompt']);

function extractCodeText(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractCodeText).join('');
  if (isValidElement<{ children?: ReactNode }>(node)) return extractCodeText(node.props.children);
  return '';
}

/** Shared fenced-code renderer for Agent Markdown replies, with soft-wrap toggle for long prose blocks. */
export function MarkdownCodeBlock({ children }: ComponentProps<'pre'>) {
  const codeElement = isValidElement<{ className?: string; children?: ReactNode }>(children) ? children : null;
  const className = codeElement?.props.className ?? '';
  const language = /language-([\w+-]+)/i.exec(className)?.[1] ?? '';
  const defaultWrapped = DEFAULT_WRAP_LANGUAGES.has(language.toLowerCase());
  const rawCode = extractCodeText(codeElement ? codeElement.props.children : children).replace(/\n$/, '');

  const [copied, setCopied] = useState(false);
  const [wrapped, setWrapped] = useState(defaultWrapped);
  const userToggled = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!userToggled.current) setWrapped(defaultWrapped);
  }, [defaultWrapped]);

  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
    },
    [],
  );

  return (
    <div className="my-3 max-w-full overflow-hidden rounded-[14px] bg-kb-code-bg text-kb-code-fg shadow-kb-card">
      <div className="flex h-8 items-center justify-between gap-2 border-b border-white/10 bg-kb-code-head px-3 text-[11px] text-kb-code-muted">
        <span className="truncate font-mono">{language || '代码'}</span>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            aria-label="自动换行"
            aria-pressed={wrapped}
            title="超长行按代码块宽度折行，不改变代码内容"
            onClick={() => {
              userToggled.current = true;
              setWrapped(value => !value);
            }}
            className="inline-flex cursor-pointer items-center gap-1 rounded-kb-menu-item border-0 bg-transparent px-1.5 py-0.5 text-[11px] text-kb-code-muted transition-colors hover:bg-white/10 hover:text-kb-code-fg focus-visible:outline-2 focus-visible:outline-kb-primary aria-pressed:bg-white/15 aria-pressed:text-kb-code-fg [&_svg]:size-3"
          >
            <WrapText aria-hidden />
            <span>自动换行</span>
          </button>
          <button
            type="button"
            aria-label="复制代码"
            onClick={() => {
              if (timer.current !== null) {
                clearTimeout(timer.current);
                timer.current = null;
              }
              void navigator.clipboard
                ?.writeText(rawCode)
                .then(() => {
                  setCopied(true);
                  timer.current = setTimeout(() => {
                    setCopied(false);
                    timer.current = null;
                  }, 2000);
                })
                .catch(() => {
                  setCopied(false);
                });
            }}
            className="inline-flex cursor-pointer items-center gap-1 rounded-kb-menu-item border-0 bg-transparent px-1.5 py-0.5 text-[11px] text-kb-code-muted transition-colors hover:bg-white/10 hover:text-kb-code-fg focus-visible:outline-2 focus-visible:outline-kb-primary [&_svg]:size-3"
          >
            {copied ? <Check aria-hidden className="text-kb-accent" /> : <Copy aria-hidden />}
            <span>{copied ? '已复制' : '复制代码'}</span>
          </button>
        </div>
      </div>
      <pre
        data-wrapped={wrapped ? 'true' : 'false'}
        className={cn(
          'm-0 p-3.5 font-mono text-[13px] leading-6 text-kb-code-fg',
          wrapped
            ? 'overflow-x-hidden whitespace-pre-wrap break-words [overflow-wrap:anywhere] [&_code]:whitespace-pre-wrap [&_code]:break-words [&_code]:[overflow-wrap:anywhere]'
            : 'overflow-x-auto whitespace-pre [&_code]:whitespace-pre',
        )}
      >
        {children}
      </pre>
    </div>
  );
}
