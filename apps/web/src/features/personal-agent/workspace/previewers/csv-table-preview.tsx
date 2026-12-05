import { type ReactNode, useMemo, useState } from 'react';
import { ToggleGroup, ToggleGroupItem } from '../../cuelark/toggle-group';
import type { ArtifactViewMode } from '../workspace-types';
import { truncatePreviewText } from './file-loader';

const MAX_PARSE_CHARS = 512 * 1024;
const MAX_ROWS = 200;
const MAX_COLS = 50;

export interface ParsedTable {
  delimiter: ',' | '\t';
  headers: string[];
  rows: string[][];
  truncatedRows: boolean;
  truncatedCols: boolean;
  truncatedBytes: boolean;
}

export function parseDelimitedTable(rawText: string, fileName: string): ParsedTable {
  const isTsv = /\.tsv$/i.test(fileName);
  const text = rawText.charCodeAt(0) === 0xfeff ? rawText.slice(1) : rawText;
  const { slice: source, truncated: truncatedBytes } = truncatePreviewText(text, MAX_PARSE_CHARS);

  const firstLine = source.split(/\r?\n/, 1)[0] ?? '';
  const delimiter: ',' | '\t' = isTsv || (firstLine.includes('\t') && !firstLine.includes(',')) ? '\t' : ',';

  const records: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let truncatedRows = false;
  let truncatedCols = false;

  const pushField = () => {
    if (row.length < MAX_COLS) row.push(field);
    else truncatedCols = true;
    field = '';
  };

  const pushRow = () => {
    pushField();
    // Skip trailing empty line at EOF
    if (row.length === 1 && row[0] === '' && records.length > 0) {
      row = [];
      return;
    }
    if (records.length <= MAX_ROWS) {
      records.push(row);
    } else {
      truncatedRows = true;
    }
    row = [];
  };

  for (let i = 0; i < source.length; i++) {
    const ch = source[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (source[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"' && field.length === 0) {
      inQuotes = true;
    } else if (ch === delimiter) {
      pushField();
    } else if (ch === '\r') {
      if (source[i + 1] === '\n') i++;
      pushRow();
      if (truncatedRows) break;
    } else if (ch === '\n') {
      pushRow();
      if (truncatedRows) break;
    } else {
      field += ch;
    }
  }

  if (!truncatedRows && (field.length > 0 || row.length > 0)) {
    pushRow();
  }

  const headers = records[0] ?? [];
  const dataRows = records.slice(1);
  const colCount = Math.max(headers.length, ...dataRows.map(current => current.length), 0);
  const normalizedHeaders = Array.from({ length: colCount }, (_, idx) => headers[idx] || `列 ${idx + 1}`);
  const normalizedRows = dataRows.map(current => Array.from({ length: colCount }, (_, idx) => current[idx] ?? ''));

  return {
    delimiter,
    headers: normalizedHeaders,
    rows: normalizedRows,
    truncatedRows,
    truncatedCols,
    truncatedBytes,
  };
}

export function CsvTablePreview({
  text,
  fileName,
  headerMeta,
  viewMode,
  onViewModeChange,
}: {
  text: string;
  fileName: string;
  headerMeta?: ReactNode;
  viewMode?: ArtifactViewMode | undefined;
  onViewModeChange?: ((mode: ArtifactViewMode) => void) | undefined;
}) {
  const [internalMode, setInternalMode] = useState<'table' | 'source'>('table');
  const isControlled = viewMode !== undefined;
  const mode: 'table' | 'source' = isControlled ? (viewMode === 'source' ? 'source' : 'table') : internalMode;
  const setMode = (next: 'table' | 'source') => {
    if (!isControlled) setInternalMode(next);
    onViewModeChange?.(next === 'source' ? 'source' : 'preview');
  };
  const parsed = useMemo(() => parseDelimitedTable(text, fileName), [text, fileName]);
  const sourceView = useMemo(() => truncatePreviewText(text), [text]);
  const truncated = parsed.truncatedRows || parsed.truncatedCols || parsed.truncatedBytes;

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2.5">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-xs text-kb-fg-muted">
          {headerMeta}
          <span className="shrink-0 tabular-nums text-kb-fg-faint">
            {parsed.rows.length} 行 · {parsed.headers.length} 列{parsed.delimiter === '\t' ? ' · TSV' : ' · CSV'}
            {truncated ? '（已截断预览）' : ''}
          </span>
        </div>
        {!isControlled && (
          <div className="shrink-0">
            <ToggleGroup
              type="single"
              aria-label="表格显示方式"
              size="sm"
              value={mode}
              onValueChange={value => {
                if (value === 'table' || value === 'source') setMode(value);
              }}
            >
              <ToggleGroupItem value="table">表格</ToggleGroupItem>
              <ToggleGroupItem value="source">源码</ToggleGroupItem>
            </ToggleGroup>
          </div>
        )}
      </div>

      {mode === 'table' ? (
        parsed.headers.length === 0 ? (
          <p className="kb-reading-sheet rounded-kb-hero-panel p-5 text-xs text-kb-ink-2">表格内容为空。</p>
        ) : (
          <div className="kb-reading-sheet min-h-0 min-w-0 flex-1 overflow-auto rounded-kb-hero-panel">
            <table
              aria-label={`表格预览 ${fileName}`}
              className="w-full border-collapse text-left text-xs tabular-nums"
            >
              <thead className="sticky top-0 z-1 bg-kb-well/80 text-kb-ink-2">
                <tr>
                  <th
                    scope="col"
                    className="w-10 border-b-[0.5px] border-r-[0.5px] border-kb-hairline px-2.5 py-2 text-right font-medium text-kb-ink-3"
                  >
                    #
                  </th>
                  {parsed.headers.map((header, idx) => (
                    <th
                      key={`${idx}:${header}`}
                      scope="col"
                      className="max-w-[260px] truncate border-b-[0.5px] border-r-[0.5px] border-kb-hairline px-3 py-2 font-semibold text-kb-ink last:border-r-0"
                      title={header}
                    >
                      {header}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y-[0.5px] divide-kb-hairline">
                {parsed.rows.map((cells, rowIdx) => (
                  <tr key={rowIdx} className="hover:bg-kb-well/45">
                    <th
                      scope="row"
                      className="border-r-[0.5px] border-kb-hairline bg-kb-well/45 px-2.5 py-1.5 text-right font-normal text-kb-ink-3"
                    >
                      {rowIdx + 1}
                    </th>
                    {cells.map((cell, colIdx) => (
                      <td
                        key={colIdx}
                        className="max-w-[280px] truncate border-r-[0.5px] border-kb-hairline px-3 py-1.5 text-kb-ink last:border-r-0"
                        title={cell}
                      >
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : (
        <pre
          aria-label="表格源码"
          tabIndex={0}
          className="kb-reading-sheet m-0 min-h-40 flex-1 overflow-auto rounded-kb-hero-panel p-5 font-mono text-xs leading-relaxed text-kb-ink"
        >
          <code>{sourceView.slice}</code>
        </pre>
      )}

      {truncated && mode === 'table' && (
        <p role="status" className="m-0 text-xs text-kb-fg-muted">
          表格预览最多展示前 {MAX_ROWS} 行、{MAX_COLS} 列（512 KB 内），请点击「下载」查看完整数据。
        </p>
      )}
    </div>
  );
}
