import type { BackendComponents } from '@dontskb/api-client';
import { cn } from '@dontskb/ui/kit/cn';
import { ChevronRight, FolderOpen } from 'lucide-react';
import { useId, useState } from 'react';
import { outputDelivery } from '../runtime/workspace-outputs';
import { detectPreviewKind, type PreviewKind } from '../workspace/previewers/file-loader';
import {
  matchesWorkspaceOutput,
  selectWorkspaceOutput,
  type WorkspaceOutputSelection,
} from '../workspace/workspace-types';
import { artifactIconForKind } from './inline-work-ref-chip';

type Output = BackendComponents['schemas']['AgentWorkspaceOutput'];
type Delivery = BackendComponents['schemas']['AgentDeliveryItem'];
type FileEntry = {
  selection: WorkspaceOutputSelection;
  fileName: string;
  path: string;
  previewKind: PreviewKind;
  type: string;
  output?: Output;
  delivery: Delivery | undefined;
};

function describeArtifactType(fileName: string, kind: PreviewKind): string {
  const clean = fileName.split('/').pop() ?? fileName;
  const dot = clean.lastIndexOf('.');
  const ext = dot > 0 ? clean.slice(dot + 1).toLowerCase() : '';
  if (kind === 'svg') return 'SVG 矢量图';
  if (kind === 'html') return 'HTML 交互页';
  if (kind === 'markdown') return 'Markdown 文档';
  if (kind === 'csv') return ext === 'tsv' ? 'TSV 表格' : 'CSV 表格';
  if (kind === 'image') {
    if (ext === 'png') return 'PNG 图片';
    if (ext === 'jpg' || ext === 'jpeg') return 'JPG 图片';
    if (ext === 'webp') return 'WebP 图片';
    if (ext === 'gif') return 'GIF 动图';
    return '图片产物';
  }
  if (kind === 'code') {
    if (ext === 'py') return 'Python 脚本';
    if (ext === 'ts' || ext === 'tsx') return 'TypeScript 代码';
    if (ext === 'js' || ext === 'jsx') return 'JavaScript 代码';
    if (ext === 'json') return 'JSON 数据';
    if (ext === 'yaml' || ext === 'yml') return 'YAML 配置';
    if (ext === 'sql') return 'SQL 脚本';
    if (ext === 'mmd' || ext === 'mermaid') return 'Mermaid 图表';
    if (ext === 'txt' || ext === 'log') return '文本文件';
    return '代码文件';
  }
  return ext ? `${ext.toUpperCase()} 文件` : '文件';
}

function entryKey(entry: FileEntry): string {
  return JSON.stringify([entry.selection.taskId, entry.selection.id, entry.selection.version, entry.selection.sha256]);
}

function isSelectedEntry(
  activeOutput: WorkspaceOutputSelection | null | undefined,
  taskId: string,
  entry: FileEntry,
): boolean {
  if (!activeOutput) return false;
  if (entry.output) return matchesWorkspaceOutput(activeOutput, taskId, entry.output);
  return (
    activeOutput.taskId === entry.selection.taskId &&
    activeOutput.id === entry.selection.id &&
    (activeOutput.version === 0 || entry.selection.version === 0 || activeOutput.version === entry.selection.version) &&
    (!activeOutput.sha256 || !entry.selection.sha256 || activeOutput.sha256 === entry.selection.sha256)
  );
}

function entrySortRank(entry: FileEntry): number {
  if (entry.delivery?.required && entry.delivery.status === 'delivered') return 0;
  if (entry.delivery?.status === 'delivered') return 1;
  if (entry.delivery?.status === 'draft') return 3;
  return 2;
}

export function TaskFiles({
  taskId,
  outputs,
  secondaryOutputs = [],
  deliveries,
  hasPrimaryObject,
  openOutput,
  openWorkspaceFiles,
  openWorkspaceFile,
  activeOutput,
}: {
  taskId: string;
  outputs: Output[];
  secondaryOutputs?: Output[] | undefined;
  deliveries: Delivery[];
  hasPrimaryObject: boolean;
  openOutput?: ((selection: WorkspaceOutputSelection) => void) | undefined;
  openWorkspaceFiles?: (() => void) | undefined;
  openWorkspaceFile?: ((filePath: string) => void) | undefined;
  activeOutput?: WorkspaceOutputSelection | null | undefined;
}) {
  const [secondaryOpen, setSecondaryOpen] = useState(false);
  const secondaryListId = useId();

  const primaryEntries: FileEntry[] = outputs.map(output => {
    const previewKind = detectPreviewKind(output.fileName, output.contentType);
    return {
      output,
      selection: selectWorkspaceOutput(taskId, output),
      fileName: output.fileName,
      path: output.relativePath,
      previewKind,
      type: describeArtifactType(output.fileName, previewKind),
      delivery: outputDelivery(taskId, output, deliveries),
    };
  });

  for (const delivery of deliveries) {
    const ref = delivery.ref;
    if (delivery.kind !== 'output' || ref?.refType !== 'output' || !['delivered', 'draft'].includes(delivery.status))
      continue;
    const selection: WorkspaceOutputSelection = {
      kind: 'output',
      taskId: ref.sourceTaskId,
      id: ref.outputId,
      version: ref.version,
      sha256: ref.sha256,
    };
    const present = primaryEntries.find(file =>
      file.output
        ? matchesWorkspaceOutput(selection, taskId, file.output)
        : file.selection.taskId === selection.taskId &&
          file.selection.id === selection.id &&
          file.selection.version === selection.version &&
          (!selection.sha256 || file.selection.sha256 === selection.sha256),
    );
    if (present) {
      if (delivery.required && delivery.status === 'delivered') present.delivery = delivery;
      continue;
    }
    const path = ref.relativePath || delivery.label;
    const fileName = path.split('/').at(-1) || delivery.label;
    const previewKind = detectPreviewKind(fileName);
    primaryEntries.push({
      selection,
      fileName,
      path,
      previewKind,
      type: describeArtifactType(fileName, previewKind),
      delivery,
    });
  }

  primaryEntries.sort((a, b) => entrySortRank(a) - entrySortRank(b));

  const secondaryFromOutputs: FileEntry[] = secondaryOutputs.map(output => {
    const previewKind = detectPreviewKind(output.fileName, output.contentType);
    return {
      output,
      selection: selectWorkspaceOutput(taskId, output),
      fileName: output.fileName,
      path: output.relativePath,
      previewKind,
      type: describeArtifactType(output.fileName, previewKind),
      delivery: undefined,
    };
  });

  const visiblePrimary = hasPrimaryObject ? [] : primaryEntries;
  const quietSecondary = hasPrimaryObject ? [...primaryEntries, ...secondaryFromOutputs] : secondaryFromOutputs;

  if (!visiblePrimary.length && !quietSecondary.length) return null;

  function renderPrimaryCard(entry: FileEntry) {
    const selected = isSelectedEntry(activeOutput, taskId, entry);
    const isDraft = entry.delivery?.status === 'draft';
    const Icon = artifactIconForKind(entry.previewKind);
    const accessibleMeta = [entry.type, isDraft && '草稿', selected && '预览中'].filter(Boolean).join(' · ');
    const cardBody = (
      <>
        <span
          aria-hidden
          className={cn(
            'grid size-8 shrink-0 place-items-center rounded-[9px] transition-colors',
            selected
              ? 'bg-kb-accent-soft/80 text-kb-amber'
              : 'bg-kb-well/85 text-kb-ink-2 group-hover/artifact:bg-kb-well',
          )}
        >
          <Icon className="size-4" />
        </span>
        <span className="grid min-w-0 flex-1 grid-cols-1 gap-0.5 text-left">
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="min-w-0 truncate text-sm font-medium text-kb-ink">{entry.fileName}</span>
            {isDraft && (
              <span className="shrink-0 rounded-full bg-kb-warning-tint px-1.5 py-0.5 text-[10px] font-medium leading-none text-kb-warning">
                草稿
              </span>
            )}
          </span>
          <span className="min-w-0 truncate text-xs text-kb-ink-2">{entry.type}</span>
        </span>
        {selected ? (
          <span className="shrink-0 text-[11px] font-medium text-kb-amber">预览中</span>
        ) : (
          openOutput && (
            <ChevronRight
              aria-hidden
              className="size-4 shrink-0 text-kb-ink-3 opacity-55 transition-all group-hover/artifact:translate-x-0.5 group-hover/artifact:text-kb-ink-2 group-hover/artifact:opacity-100"
            />
          )
        )}
      </>
    );

    const cardClass = cn(
      'group/artifact flex w-full min-w-0 items-center gap-3 px-3.5 py-2.5 text-kb-ink transition-colors',
      selected && 'bg-kb-well/65',
    );

    return (
      <div
        key={entryKey(entry)}
        className={cn(
          'kb-glass-panel min-w-0 overflow-hidden rounded-[14px] transition-colors',
          selected && 'ring-1 ring-kb-amber/35',
        )}
      >
        {openOutput ? (
          <button
            type="button"
            title={entry.path}
            aria-label={`打开产物 ${entry.fileName}${accessibleMeta ? ` · ${accessibleMeta}` : ''}`}
            data-slot="artifact-entry-card"
            aria-pressed={selected}
            className={cn(
              cardClass,
              'cursor-pointer hover:bg-kb-well/55 active:bg-kb-well/75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
            )}
            onClick={() => openOutput(entry.selection)}
          >
            {cardBody}
          </button>
        ) : (
          <div className={cardClass} data-slot="artifact-entry-card">
            {cardBody}
          </div>
        )}
      </div>
    );
  }

  return (
    <section aria-label="任务产物" className="grid w-full min-w-0 grid-cols-1 gap-2">
      {visiblePrimary.length > 0 && (
        <div
          className={cn('grid min-w-0 gap-2', visiblePrimary.length > 1 ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1')}
        >
          {visiblePrimary.map(renderPrimaryCard)}
        </div>
      )}
      {quietSecondary.length > 0 &&
        (openWorkspaceFiles ? (
          <button
            type="button"
            data-slot="workspace-files-trigger"
            onClick={openWorkspaceFiles}
            className="inline-flex w-fit max-w-full cursor-pointer items-center gap-1.5 rounded-md px-1 py-0.5 text-xs text-kb-ink-2 transition-colors hover:text-kb-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kb-ring"
          >
            <FolderOpen aria-hidden className="size-3.5 shrink-0 text-kb-ink-3" />
            <span>工作区文件 ({quietSecondary.length})</span>
            <ChevronRight aria-hidden className="size-3 shrink-0 text-kb-ink-3" />
          </button>
        ) : (
          <div className="min-w-0">
            <button
              type="button"
              data-slot="workspace-files-trigger"
              aria-expanded={secondaryOpen}
              aria-controls={secondaryListId}
              onClick={() => setSecondaryOpen(prev => !prev)}
              className="inline-flex w-fit max-w-full cursor-pointer items-center gap-1.5 rounded-md px-1 py-0.5 text-xs text-kb-ink-2 transition-colors hover:text-kb-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kb-ring"
            >
              <FolderOpen aria-hidden className="size-3.5 shrink-0 text-kb-ink-3" />
              <span>工作区文件 ({quietSecondary.length})</span>
              <ChevronRight
                aria-hidden
                className={cn('size-3 shrink-0 text-kb-ink-3 transition-transform', secondaryOpen && 'rotate-90')}
              />
            </button>
            {secondaryOpen && (
              <ul
                id={secondaryListId}
                aria-label="工作区文件"
                className="mt-1.5 space-y-0.5 border-s border-kb-hairline ps-2.5"
              >
                {quietSecondary.map(entry => {
                  const Icon = artifactIconForKind(entry.previewKind);
                  const onSelect = openWorkspaceFile
                    ? () => openWorkspaceFile(entry.path)
                    : openOutput
                      ? () => openOutput(entry.selection)
                      : undefined;
                  return (
                    <li key={entryKey(entry)} className="min-w-0">
                      {onSelect ? (
                        <button
                          type="button"
                          title={entry.path}
                          onClick={onSelect}
                          className="inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded px-1 py-0.5 text-xs text-kb-ink-2 transition-colors hover:bg-kb-well/60 hover:text-kb-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kb-ring"
                        >
                          <Icon aria-hidden className="size-3.5 shrink-0 text-kb-ink-3" />
                          <span className="min-w-0 truncate">{entry.fileName}</span>
                        </button>
                      ) : (
                        <span
                          title={entry.path}
                          className="inline-flex max-w-full items-center gap-1.5 px-1 py-0.5 text-xs text-kb-ink-2"
                        >
                          <Icon aria-hidden className="size-3.5 shrink-0 text-kb-ink-3" />
                          <span className="min-w-0 truncate">{entry.fileName}</span>
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        ))}
    </section>
  );
}
