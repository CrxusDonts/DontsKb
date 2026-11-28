import { cn } from '@dontskb/ui/kit/cn';
import { Segmented } from '@dontskb/ui/kit/segmented';
import { Skeleton } from '@dontskb/ui/kit/skeleton';
import {
  BarChart3,
  Check,
  Code2,
  Copy,
  FileText,
  Gauge,
  GitCommitHorizontal,
  LayoutGrid,
  Workflow,
  WrapText,
} from 'lucide-react';
import {
  type ComponentProps,
  createContext,
  isValidElement,
  type ReactNode,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { MermaidPreview } from '../../editor/node-views/mermaid-preview';
import { isDontskbRichBlockLanguage, RichBlockView, richBlockKindLabel } from '../../rich-blocks';

const DEFAULT_WRAP_LANGUAGES = new Set(['', 'markdown', 'md', 'text', 'txt', 'plaintext', 'plain', 'prompt']);

export const MarkdownStreamingContext = createContext(false);

function extractCodeText(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractCodeText).join('');
  if (isValidElement<{ children?: ReactNode }>(node)) return extractCodeText(node.props.children);
  return '';
}

function richBlockIcon(language: string) {
  switch (language) {
    case 'dontskb-chart':
      return BarChart3;
    case 'dontskb-metrics':
      return Gauge;
    case 'dontskb-timeline':
      return GitCommitHorizontal;
    case 'dontskb-tabs':
      return LayoutGrid;
    default:
      return LayoutGrid;
  }
}

function CopyCodeButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
    },
    [],
  );

  return (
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
          ?.writeText(text)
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
  );
}

function InteractiveVisualCodeCard({
  variant,
  title,
  badge,
  icon: Icon,
  previewLabel,
  toggleAriaLabel,
  rawCode,
  children,
  renderPreview,
}: {
  variant: string;
  title: string;
  badge?: string | undefined;
  icon: typeof Workflow;
  previewLabel: string;
  toggleAriaLabel: string;
  rawCode: string;
  children: ReactNode;
  renderPreview: () => ReactNode;
}) {
  const hasContent = rawCode.trim().length > 0;
  const [view, setView] = useState<'preview' | 'source'>(() => (hasContent ? 'preview' : 'source'));
  const userToggledView = useRef(false);
  const [wrapped, setWrapped] = useState(false);

  useEffect(() => {
    if (!userToggledView.current) {
      setView(hasContent ? 'preview' : 'source');
    }
  }, [hasContent]);

  return (
    <div
      data-block-variant={variant}
      className="my-3.5 max-w-full overflow-hidden rounded-[12px] border border-kb-line-strong/75 bg-kb-surface text-kb-fg"
    >
      <div className="flex min-h-9 flex-wrap items-center justify-between gap-2 border-b border-kb-line/80 bg-kb-sidebar/70 px-3.5 py-1 text-[11.5px] text-kb-fg-muted">
        <span className="inline-flex min-w-0 items-center gap-1.5">
          <Icon aria-hidden className="size-3.5 shrink-0 text-kb-fg-faint" />
          <span className="truncate font-medium text-kb-fg">{title}</span>
          {badge && (
            <span className="hidden rounded bg-kb-subtle px-1.5 py-0.5 font-kb-mono text-[10.5px] text-kb-fg-muted sm:inline-block">
              {badge}
            </span>
          )}
        </span>
        <div className="flex shrink-0 items-center gap-1.5">
          <Segmented
            size="sm"
            aria-label={toggleAriaLabel}
            value={view}
            options={[
              { value: 'preview', label: previewLabel },
              { value: 'source', label: '源码' },
            ]}
            onValueChange={next => {
              userToggledView.current = true;
              setView(next);
            }}
          />
          {view === 'source' && (
            <button
              type="button"
              aria-label="自动换行"
              aria-pressed={wrapped}
              title="超长行按代码块宽度折行，不改变内容"
              onClick={() => setWrapped(value => !value)}
              className="inline-flex cursor-pointer items-center gap-1 rounded-[7px] border-0 bg-transparent px-2 py-1 text-[11.5px] text-kb-fg-muted transition-colors hover:bg-kb-hover hover:text-kb-fg focus-visible:outline-2 focus-visible:outline-kb-primary aria-pressed:bg-kb-subtle aria-pressed:text-kb-fg [&_svg]:size-3"
            >
              <WrapText aria-hidden />
              <span>自动换行</span>
            </button>
          )}
          <CopyCodeButton text={rawCode} />
        </div>
      </div>

      {view === 'preview' ? (
        <div className="p-2.5">{renderPreview()}</div>
      ) : (
        <pre
          data-wrapped={wrapped ? 'true' : 'false'}
          className={cn(
            'm-0 px-4 py-3.5 font-kb-mono text-[13px] leading-[1.68] text-kb-fg [&_code]:font-kb-mono',
            wrapped
              ? 'overflow-x-hidden whitespace-pre-wrap break-words [overflow-wrap:anywhere] [&_code]:whitespace-pre-wrap [&_code]:break-words [&_code]:[overflow-wrap:anywhere]'
              : 'overflow-x-auto whitespace-pre [&_code]:whitespace-pre',
          )}
        >
          {children}
        </pre>
      )}
    </div>
  );
}

/** Shared fenced-code renderer harmonized with the Warm Editorial Paper surface system. */
export function MarkdownCodeBlock({ children }: ComponentProps<'pre'>) {
  const streaming = useContext(MarkdownStreamingContext);
  const codeElement = isValidElement<{ className?: string; children?: ReactNode }>(children) ? children : null;
  const className = codeElement?.props.className ?? '';
  const language = /language-([\w+-]+)/i.exec(className)?.[1] ?? '';
  const normalizedLanguage = language.toLowerCase();
  const isProse = DEFAULT_WRAP_LANGUAGES.has(normalizedLanguage);
  const rawCode = extractCodeText(codeElement ? codeElement.props.children : children).replace(/\n$/, '');

  const [wrapped, setWrapped] = useState(isProse);
  const userToggled = useRef(false);

  useEffect(() => {
    if (!userToggled.current) setWrapped(isProse);
  }, [isProse]);

  if (normalizedLanguage === 'mermaid') {
    return (
      <InteractiveVisualCodeCard
        variant="mermaid"
        title="mermaid"
        icon={Workflow}
        previewLabel="图表"
        toggleAriaLabel="Mermaid 显示方式"
        rawCode={rawCode}
        renderPreview={() =>
          streaming ? (
            <div
              role="status"
              aria-busy="true"
              className="flex min-h-32 flex-col items-center justify-center gap-3 rounded-kb-card bg-kb-panel/60 p-5 text-[13px] text-kb-fg-muted"
            >
              <div className="flex items-center gap-3" aria-hidden="true">
                <Skeleton className="h-8 w-20 rounded-lg" />
                <Skeleton className="h-0.5 w-6 rounded-full bg-kb-control" />
                <Skeleton className="h-8 w-24 rounded-lg bg-kb-subtle" />
              </div>
              <span className="text-xs text-kb-fg-faint">正在生成 Mermaid 图表…</span>
            </div>
          ) : (
            <MermaidPreview source={rawCode} active />
          )
        }
      >
        {children}
      </InteractiveVisualCodeCard>
    );
  }

  if (isDontskbRichBlockLanguage(normalizedLanguage)) {
    const kindLabel = richBlockKindLabel(normalizedLanguage);
    return (
      <InteractiveVisualCodeCard
        variant={normalizedLanguage}
        title={kindLabel}
        badge={normalizedLanguage}
        icon={richBlockIcon(normalizedLanguage)}
        previewLabel="视图"
        toggleAriaLabel={`${kindLabel}显示方式`}
        rawCode={rawCode}
        renderPreview={() => <RichBlockView language={normalizedLanguage} source={rawCode} streaming={streaming} />}
      >
        {children}
      </InteractiveVisualCodeCard>
    );
  }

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
          <CopyCodeButton text={rawCode} />
        </div>
      </div>
      <pre
        data-wrapped={wrapped ? 'true' : 'false'}
        className={cn(
          'm-0 px-4 py-3.5 text-kb-fg',
          isProse
            ? 'font-kb-ui text-[13.5px] leading-[1.75] [&_code]:font-kb-ui'
            : 'font-kb-mono text-[13px] leading-[1.68] [&_code]:font-kb-mono',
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
