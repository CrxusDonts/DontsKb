import { cn } from '@dontskb/ui/kit/cn';
import { Check, Code2, Copy, FileText, WrapText } from 'lucide-react';
import { type ComponentProps, type ReactNode, isValidElement, useEffect, useRef, useState } from 'react';

const DEFAULT_WRAP_LANGUAGES = new Set(['', 'markdown', 'md', 'text', 'txt', 'plaintext', 'plain', 'prompt']);

function extractCodeText(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractCodeText).join('');
  if (isValidElement<{ children?: ReactNode }>(node)) return extractCodeText(node.props.children);
  return '';
}

/** Shared fenced-code renderer harmonized with the Warm Editorial Paper surface system. */
export function MarkdownCodeBlock({ children }: ComponentProps<'pre'>) {
  const codeElement = isValidElement<{ className?: string; children?: ReactNode }>(children) ? children : null;
  const className = codeElement?.props.className ?? '';
  const language = /language-([\w+-]+)/i.exec(className)?.[1] ?? '';
  const isProse = DEFAULT_WRAP_LANGUAGES.has(language.toLowerCase());
  const rawCode = extractCodeText(codeElement ? codeElement.props.children : children).replace(/\n$/, '');

  const [copied, setCopied] = useState(false);
  const [wrapped, setWrapped] = useState(isProse);
  const userToggled = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!userToggled.current) setWrapped(isProse);
  }, [isProse]);

  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
    },
    [],
  );

  const VariantIcon = isProse ? FileText : Code2;

  return (
    <div
      data-block-variant={isProse ? 'prose' : 'code'}
      className={cn(
        'my-3.5 max-w-full overflow-hidden rounded-[12px] border border-kb-line-strong/75 text-kb-fg',
        isProse ? 'bg-kb-surface' : 'bg-kb-sidebar/85',
      )}
    >
      <div
        className={cn(
          'flex h-9 items-center justify-between gap-2 border-b border-kb-line/80 px-3.5 text-[11.5px] text-kb-fg-muted',
          isProse ? 'bg-kb-sidebar/70' : 'bg-kb-subtle/55',
        )}
      >
        <span className="inline-flex min-w-0 items-center gap-1.5">
          <VariantIcon aria-hidden className="size-3.5 shrink-0 text-kb-fg-faint" />
          <span className="truncate font-kb-mono text-[11.5px] font-medium text-kb-fg-muted">
            {language || '纯文本'}
          </span>
        </span>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            aria-label="自动换行"
            aria-pressed={wrapped}
            title="超长行按代码块宽度折行，不改变内容"
            onClick={() => {
              userToggled.current = true;
              setWrapped(value => !value);
            }}
            className="inline-flex cursor-pointer items-center gap-1 rounded-[7px] border-0 bg-transparent px-2 py-1 text-[11.5px] text-kb-fg-muted transition-colors hover:bg-kb-hover hover:text-kb-fg focus-visible:outline-2 focus-visible:outline-kb-primary aria-pressed:bg-kb-subtle aria-pressed:text-kb-fg [&_svg]:size-3"
          >
            <WrapText aria-hidden />
            <span>自动换行</span>
          </button>
          <button
            type="button"
            aria-label="复制代码"
            data-copied={copied ? 'true' : undefined}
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
            className="inline-flex cursor-pointer items-center gap-1 rounded-[7px] border-0 bg-transparent px-2 py-1 text-[11.5px] text-kb-fg-muted transition-colors hover:bg-kb-hover hover:text-kb-fg focus-visible:outline-2 focus-visible:outline-kb-primary data-[copied=true]:bg-kb-success-tint data-[copied=true]:text-kb-success [&_svg]:size-3"
          >
            {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
            <span>{copied ? '已复制' : '复制'}</span>
          </button>
        </div>
      </div>
      <pre
        data-wrapped={wrapped ? 'true' : 'false'}
        className={cn(
          'm-0 px-4 py-3.5 text-kb-fg',
          isProse ? 'font-kb-ui text-[13.5px] leading-[1.75] [&_code]:font-kb-ui' : 'font-kb-mono text-[13px] leading-[1.68] [&_code]:font-kb-mono',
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
