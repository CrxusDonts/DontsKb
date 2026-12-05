import { cn } from '@dontskb/ui/kit/cn';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@dontskb/ui/kit/dialog';
import { Check, Copy, Info, Lightbulb, Maximize2, Table2, TriangleAlert } from 'lucide-react';
import {
  Children,
  type ComponentProps,
  isValidElement,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

type CalloutKind = 'note' | 'tip' | 'warning';

const CALLOUT_META: Record<
  CalloutKind,
  {
    label: string;
    Icon: typeof Info;
    toneClass: string;
    badgeClass: string;
  }
> = {
  note: {
    label: '备注',
    Icon: Info,
    toneClass: 'border-kb-hairline border-l-kb-ink-2 bg-kb-well/55 text-kb-ink',
    badgeClass: 'text-kb-ink-2',
  },
  tip: {
    label: '提示',
    Icon: Lightbulb,
    toneClass: 'border-kb-amber/30 border-l-kb-amber bg-kb-accent-soft/65 text-kb-ink',
    badgeClass: 'text-kb-accent-fg',
  },
  warning: {
    label: '警告',
    Icon: TriangleAlert,
    toneClass: 'border-kb-warning/30 border-l-kb-warning bg-kb-warning-tint text-kb-ink',
    badgeClass: 'text-kb-warning',
  },
};

const ALERT_MARKER_RE = /^\s*\[!(NOTE|TIP|WARNING|IMPORTANT|CAUTION)\](?:[ \t\r\n]+|$)/i;

function mapAlertKind(token: string): CalloutKind {
  switch (token.toUpperCase()) {
    case 'TIP':
    case 'IMPORTANT':
      return 'tip';
    case 'WARNING':
    case 'CAUTION':
      return 'warning';
    default:
      return 'note';
  }
}

function isWhitespaceNode(node: ReactNode): boolean {
  return typeof node === 'string' && node.trim() === '';
}

function parseCalloutChildren(children: ReactNode): { kind: CalloutKind; content: ReactNode[] } | null {
  const nodes = Children.toArray(children);
  const firstMeaningfulIndex = nodes.findIndex(node => !isWhitespaceNode(node));
  if (firstMeaningfulIndex === -1) return null;

  const firstNode = nodes[firstMeaningfulIndex];
  if (!isValidElement<{ children?: ReactNode }>(firstNode) || firstNode.type !== 'p') {
    return null;
  }

  const pChildren = Children.toArray(firstNode.props.children);
  const firstTextIndex = pChildren.findIndex(child => !isWhitespaceNode(child));
  if (firstTextIndex === -1) return null;

  const firstChild = pChildren[firstTextIndex];
  if (typeof firstChild !== 'string') return null;

  const match = ALERT_MARKER_RE.exec(firstChild);
  if (!match) return null;

  const kind = mapAlertKind(match[1]!);
  const remainder = firstChild.slice(match[0].length);
  const nextPChildren = [...pChildren];
  if (remainder.length > 0) {
    nextPChildren[firstTextIndex] = remainder;
  } else {
    nextPChildren.splice(firstTextIndex, 1);
    // If marker was followed by a <br/> on its own line, drop the leading <br/> too.
    while (
      firstTextIndex < nextPChildren.length &&
      (isWhitespaceNode(nextPChildren[firstTextIndex]) ||
        (isValidElement(nextPChildren[firstTextIndex]) && nextPChildren[firstTextIndex].type === 'br'))
    ) {
      nextPChildren.splice(firstTextIndex, 1);
    }
  }

  const hasRemainingPContent = nextPChildren.some(child => !isWhitespaceNode(child));
  const nextNodes = [...nodes];
  if (hasRemainingPContent) {
    nextNodes[firstMeaningfulIndex] = <p key={firstNode.key ?? 'callout-first-p'}>{nextPChildren}</p>;
  } else {
    nextNodes.splice(firstMeaningfulIndex, 1);
  }

  return { kind, content: nextNodes };
}

/** Native blockquote renderer supporting GitHub Alert callouts ([!NOTE|TIP|WARNING|IMPORTANT|CAUTION]). */
export function MarkdownBlockquote({ children }: ComponentProps<'blockquote'>) {
  const parsed = useMemo(() => parseCalloutChildren(children), [children]);

  if (!parsed) {
    return (
      <blockquote className="my-3.5 min-w-0 break-words [overflow-wrap:anywhere] border-l-2 border-kb-line-strong pl-4 text-kb-fg-muted [&>*:first-child]:mt-0 [&>*:last-child]:mb-0 [&_p]:my-2">
        {children}
      </blockquote>
    );
  }

  const { kind, content } = parsed;
  const { label, Icon, toneClass, badgeClass } = CALLOUT_META[kind];

  return (
    <aside
      data-callout-kind={kind}
      aria-label={label}
      className={cn(
        'my-3.5 min-w-0 rounded-kb-tile border-[0.5px] border-solid border-l-[3px] px-4 py-3 text-[14.5px] leading-[1.68]',
        toneClass,
      )}
    >
      <div className={cn('mb-1.5 flex items-center gap-1.5 text-[12px] font-semibold', badgeClass)}>
        <Icon aria-hidden className="size-3.5 shrink-0" />
        <span>{label}</span>
      </div>
      <div className="min-w-0 break-words [overflow-wrap:anywhere] text-kb-fg [&>*:first-child]:mt-0 [&>*:last-child]:mb-0 [&_p]:my-2">
        {content}
      </div>
    </aside>
  );
}

type TableAlignment = 'left' | 'center' | 'right' | undefined;

type ExtractedTable = {
  headers: Array<{ text: string; align: TableAlignment }>;
  rows: string[][];
};

function extractPlainText(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (typeof node === 'boolean' || node == null) return '';
  if (Array.isArray(node)) return node.map(extractPlainText).join('');
  if (isValidElement<{ children?: ReactNode }>(node)) {
    if (node.type === 'br') return ' ';
    return extractPlainText(node.props.children);
  }
  return '';
}

function normalizeCellText(node: ReactNode): string {
  return extractPlainText(node).replace(/\s+/g, ' ').trim();
}

function readCellAlignment(props: { style?: { textAlign?: unknown } | undefined; align?: unknown }): TableAlignment {
  const align = props.style?.textAlign ?? props.align;
  if (align === 'left' || align === 'center' || align === 'right') return align;
  return undefined;
}

function collectRowsFromSection(
  node: ReactNode,
): Array<{ cells: Array<{ text: string; align: TableAlignment; isHeader: boolean }> }> {
  const collected: Array<{ cells: Array<{ text: string; align: TableAlignment; isHeader: boolean }> }> = [];
  for (const child of Children.toArray(node)) {
    if (!isValidElement<{ children?: ReactNode }>(child)) continue;
    if (child.type === 'tr') {
      const cells: Array<{ text: string; align: TableAlignment; isHeader: boolean }> = [];
      for (const cell of Children.toArray(child.props.children)) {
        if (!isValidElement<{ children?: ReactNode; style?: { textAlign?: unknown }; align?: unknown }>(cell)) continue;
        if (cell.type === 'th' || cell.type === 'td') {
          cells.push({
            text: normalizeCellText(cell.props.children),
            align: readCellAlignment(cell.props),
            isHeader: cell.type === 'th',
          });
        }
      }
      if (cells.length > 0) collected.push({ cells });
    }
  }
  return collected;
}

function extractTableData(children: ReactNode): ExtractedTable {
  const headers: Array<{ text: string; align: TableAlignment }> = [];
  const rows: string[][] = [];

  for (const child of Children.toArray(children)) {
    if (!isValidElement<{ children?: ReactNode }>(child)) continue;
    if (child.type === 'thead') {
      const sectionRows = collectRowsFromSection(child.props.children);
      const firstRow = sectionRows[0];
      if (firstRow) {
        headers.push(...firstRow.cells.map(cell => ({ text: cell.text, align: cell.align })));
      }
      for (const extraRow of sectionRows.slice(1)) {
        rows.push(extraRow.cells.map(cell => cell.text));
      }
    } else if (child.type === 'tbody') {
      for (const row of collectRowsFromSection(child.props.children)) {
        rows.push(row.cells.map(cell => cell.text));
      }
    } else if (child.type === 'tr') {
      for (const row of collectRowsFromSection(child)) {
        if (headers.length === 0 && row.cells.every(cell => cell.isHeader)) {
          headers.push(...row.cells.map(cell => ({ text: cell.text, align: cell.align })));
        } else {
          rows.push(row.cells.map(cell => cell.text));
        }
      }
    }
  }

  return { headers, rows };
}

function escapeMarkdownCell(value: string): string {
  return value.replace(/\|/g, '\\|');
}

function alignmentRule(align: TableAlignment): string {
  switch (align) {
    case 'center':
      return ':---:';
    case 'right':
      return '---:';
    case 'left':
      return ':---';
    default:
      return '---';
  }
}

function formatTableAsMarkdown({ headers, rows }: ExtractedTable): string {
  const colCount = Math.max(headers.length, ...rows.map(row => row.length), 0);
  if (colCount === 0) return '';

  const effectiveHeaders =
    headers.length > 0
      ? Array.from({ length: colCount }, (_, index) => headers[index] ?? { text: '', align: undefined })
      : Array.from({ length: colCount }, () => ({ text: '', align: undefined as TableAlignment }));

  const lines: string[] = [
    `| ${effectiveHeaders.map(cell => escapeMarkdownCell(cell.text)).join(' | ')} |`,
    `| ${effectiveHeaders.map(cell => alignmentRule(cell.align)).join(' | ')} |`,
  ];
  for (const row of rows) {
    const padded = Array.from({ length: colCount }, (_, index) => escapeMarkdownCell(row[index] ?? ''));
    lines.push(`| ${padded.join(' | ')} |`);
  }
  return lines.join('\n');
}

function formatTableAsTsv({ headers, rows }: ExtractedTable): string {
  const lines: string[] = [];
  if (headers.length > 0) {
    lines.push(headers.map(cell => cell.text).join('\t'));
  }
  for (const row of rows) {
    lines.push(row.join('\t'));
  }
  return lines.join('\n');
}

function TableActionCopyButton({ text, label, ariaLabel }: { text: string; label: string; ariaLabel: string }) {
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
      aria-label={ariaLabel}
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
      <span>{copied ? '已复制' : label}</span>
    </button>
  );
}

const TABLE_ELEMENT_CLASS =
  'w-full border-collapse text-left text-[13px] leading-[1.55] text-kb-ink [&_thead_th]:sticky [&_thead_th]:top-0 [&_thead_th]:z-10 [&_thead_th]:bg-kb-well/80 [&_thead_th]:font-semibold [&_thead_th]:text-kb-ink [&_thead_th]:shadow-[inset_0_-0.5px_0_var(--kb-hairline)] [&_th]:whitespace-nowrap [&_th]:px-3.5 [&_th]:py-2 [&_td]:border-t-[0.5px] [&_td]:border-kb-hairline [&_td]:px-3.5 [&_td]:py-2 [&_td]:align-top [&_td]:tabular-nums [&_tbody_tr:hover]:bg-kb-well/45';

/** Native reading-sheet GFM table card with Markdown/TSV copy, sticky header, smooth scroll, and wide dialog view. */
export function MarkdownTable({ children }: ComponentProps<'table'>) {
  const [expandedOpen, setExpandedOpen] = useState(false);

  const tableData = useMemo(() => extractTableData(children), [children]);
  const markdownText = useMemo(() => formatTableAsMarkdown(tableData), [tableData]);
  const tsvText = useMemo(() => formatTableAsTsv(tableData), [tableData]);
  const colCount = Math.max(tableData.headers.length, ...tableData.rows.map(row => row.length), 0);
  const rowCount = tableData.rows.length;

  return (
    <>
      <div
        data-slot="markdown-table-card"
        className="kb-reading-sheet my-3.5 min-w-0 max-w-full overflow-hidden rounded-kb-tile text-kb-ink"
      >
        <div className="flex min-h-10 flex-wrap items-center justify-between gap-2 border-b-[0.5px] border-kb-hairline bg-kb-well/50 px-4 py-1.5 text-[11.5px] text-kb-ink-2">
          <span className="inline-flex min-w-0 items-center gap-1.5">
            <Table2 aria-hidden className="size-3.5 shrink-0 text-kb-ink-2" />
            <span className="font-semibold text-kb-ink-2">表格</span>
            {colCount > 0 && (
              <span className="kb-tabular text-kb-ink-3">
                {rowCount} 行 × {colCount} 列
              </span>
            )}
          </span>
          <div className="flex shrink-0 flex-wrap items-center gap-1">
            <TableActionCopyButton text={markdownText} label="复制 Markdown" ariaLabel="复制 Markdown" />
            <TableActionCopyButton text={tsvText} label="复制表格" ariaLabel="复制表格" />
            <button
              type="button"
              aria-label="宽屏展开"
              onClick={() => setExpandedOpen(true)}
              className="inline-flex cursor-pointer items-center gap-1 rounded-full border-0 bg-transparent px-2.5 py-1 text-[11.5px] text-kb-ink-2 transition-colors hover:bg-kb-well hover:text-kb-ink focus-visible:outline-2 focus-visible:outline-kb-amber [&_svg]:size-3"
            >
              <Maximize2 aria-hidden />
              <span>宽屏展开</span>
            </button>
          </div>
        </div>
        <div className="max-h-[420px] overflow-auto overscroll-x-contain">
          <table className={TABLE_ELEMENT_CLASS}>{children}</table>
        </div>
      </div>

      {expandedOpen && (
        <Dialog open onOpenChange={setExpandedOpen}>
          <DialogContent size="xl" className="gap-3 p-5">
            <DialogHeader className="flex-row items-center justify-between gap-3 space-y-0 pr-10">
              <DialogTitle className="flex items-center gap-2 text-[15px]">
                <Table2 aria-hidden className="size-4 text-kb-ink-2" />
                <span>表格详情</span>
                {colCount > 0 && (
                  <span className="kb-tabular text-xs font-normal text-kb-ink-2">
                    {rowCount} 行 × {colCount} 列
                  </span>
                )}
              </DialogTitle>
              <div className="flex shrink-0 items-center gap-1">
                <TableActionCopyButton text={markdownText} label="复制 Markdown" ariaLabel="宽屏视图复制 Markdown" />
                <TableActionCopyButton text={tsvText} label="复制表格" ariaLabel="宽屏视图复制表格" />
              </div>
            </DialogHeader>
            <div className="kb-reading-sheet max-h-[70dvh] overflow-auto rounded-kb-tile">
              <table className={TABLE_ELEMENT_CLASS}>{children}</table>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
