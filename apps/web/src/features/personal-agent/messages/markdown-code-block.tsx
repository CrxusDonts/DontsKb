import { cn } from '@dontskb/ui/kit/cn';
import { Segmented } from '@dontskb/ui/kit/segmented';
import { Skeleton } from '@dontskb/ui/kit/skeleton';
import {
  BarChart3,
  Check,
  Copy,
  Gauge,
  GitCommitHorizontal,
  LayoutGrid,
  Network,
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
import { downloadFile } from '../../../ui/download-file';
import { MermaidPreview } from '../../editor/node-views/mermaid-preview';
import { isDontskbRichBlockLanguage, RichBlockView, richBlockKindLabel } from '../../rich-blocks';
import { CodeBlock } from '../cuelark/code-block';
import { InlineWidgetBlock } from './inline-widget-block';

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
    case 'dontskb-mindmap':
      return Network;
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
      className="inline-flex cursor-pointer items-center gap-1 rounded-full border-0 bg-transparent px-2.5 py-1 text-[11.5px] text-kb-ink-2 transition-colors hover:bg-kb-well hover:text-kb-ink focus-visible:outline-2 focus-visible:outline-kb-amber data-[copied=true]:bg-kb-success-tint data-[copied=true]:text-kb-success [&_svg]:size-3"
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
  renderPreview: (active: boolean) => ReactNode;
}) {
  const hasContent = rawCode.trim().length > 0;
  const [view, setView] = useState<'preview' | 'source'>(() => (hasContent ? 'preview' : 'source'));
  const [previewVisited, setPreviewVisited] = useState(() => view === 'preview');
  const userToggledView = useRef(false);
  const [wrapped, setWrapped] = useState(false);

  useEffect(() => {
    if (!userToggledView.current) {
      setView(hasContent ? 'preview' : 'source');
    }
  }, [hasContent]);

  useEffect(() => {
    if (view === 'preview') setPreviewVisited(true);
  }, [view]);

  const previewMounted = view === 'preview' || previewVisited;

  return (
    <div
      data-block-variant={variant}
      className="kb-reading-sheet my-3.5 min-w-0 max-w-full overflow-hidden rounded-kb-tile text-kb-ink"
    >
      <div className="flex min-h-10 flex-wrap items-center justify-between gap-2 border-b-[0.5px] border-kb-hairline bg-kb-well/50 px-4 py-1.5 text-[11.5px] text-kb-ink-2">
        <span className="inline-flex min-w-0 items-center gap-1.5">
          <Icon aria-hidden className="size-3.5 shrink-0 text-kb-ink-2" />
          <span className="truncate font-semibold text-kb-ink">{title}</span>
          {badge && (
            <span className="hidden rounded-full bg-kb-well px-2 py-0.5 font-kb-mono text-[10.5px] text-kb-ink-2 sm:inline-block">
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
              className="inline-flex cursor-pointer items-center gap-1 rounded-full border-0 bg-transparent px-2.5 py-1 text-[11.5px] text-kb-ink-2 transition-colors hover:bg-kb-well hover:text-kb-ink focus-visible:outline-2 focus-visible:outline-kb-amber aria-pressed:bg-kb-well aria-pressed:text-kb-ink [&_svg]:size-3"
            >
              <WrapText aria-hidden />
              <span>自动换行</span>
            </button>
          )}
          <CopyCodeButton text={rawCode} />
        </div>
      </div>

      {previewMounted && (
        <div hidden={view !== 'preview'} aria-hidden={view !== 'preview' || undefined} className="p-2.5">
          {renderPreview(view === 'preview')}
        </div>
      )}
      <pre
        hidden={view !== 'source'}
        aria-hidden={view !== 'source' || undefined}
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
    </div>
  );
}

export function MarkdownCodeBlock({ children }: ComponentProps<'pre'>) {
  const streaming = useContext(MarkdownStreamingContext);
  const codeElement = isValidElement<{ className?: string; children?: ReactNode }>(children) ? children : null;
  const className = codeElement?.props.className ?? '';
  const language = /language-([\w+-]+)/i.exec(className)?.[1] ?? '';
  const normalizedLanguage = language.toLowerCase();
  const isProse = DEFAULT_WRAP_LANGUAGES.has(normalizedLanguage);
  const rawCode = extractCodeText(codeElement ? codeElement.props.children : children).replace(/\n$/, '');

  if (normalizedLanguage === 'mermaid') {
    return (
      <InteractiveVisualCodeCard
        variant="mermaid"
        title="mermaid"
        icon={Workflow}
        previewLabel="图表"
        toggleAriaLabel="Mermaid 显示方式"
        rawCode={rawCode}
        renderPreview={active =>
          streaming ? (
            <div
              role="status"
              aria-busy="true"
              className="flex min-h-32 flex-col items-center justify-center gap-3 rounded-kb-tile bg-kb-well/55 p-5 text-[13px] text-kb-ink-2"
            >
              <div className="flex items-center gap-3" aria-hidden="true">
                <Skeleton className="h-8 w-20 rounded-kb-ribbon bg-kb-well" />
                <Skeleton className="h-0.5 w-6 rounded-full bg-kb-hairline" />
                <Skeleton className="h-8 w-24 rounded-kb-ribbon bg-kb-well" />
              </div>
              <span className="text-xs text-kb-ink-3">正在生成 Mermaid 图表…</span>
            </div>
          ) : (
            <MermaidPreview source={rawCode} active={active} />
          )
        }
      >
        {children}
      </InteractiveVisualCodeCard>
    );
  }

  if (normalizedLanguage === 'dontskb-widget') {
    return (
      <InlineWidgetBlock code={rawCode} isStreaming={streaming}>
        {children}
      </InlineWidgetBlock>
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
        renderPreview={() => (
          <RichBlockView
            language={normalizedLanguage}
            source={rawCode}
            streaming={streaming}
            compact={normalizedLanguage === 'dontskb-mindmap'}
          />
        )}
      >
        {children}
      </InteractiveVisualCodeCard>
    );
  }

  return (
    <CodeBlock
      key={normalizedLanguage}
      className="my-3 max-w-full"
      data-block-variant={isProse ? 'prose' : 'code'}
      defaultWrap={isProse}
      code={rawCode}
      onDownloadText={
        !streaming && rawCode.trim()
          ? () => downloadFile(rawCode, ['markdown', 'md'].includes(normalizedLanguage) ? '回答.md' : '代码.txt')
          : undefined
      }
      language={language || '纯文本'}
      showLineNumbers={!isProse}
    />
  );
}
