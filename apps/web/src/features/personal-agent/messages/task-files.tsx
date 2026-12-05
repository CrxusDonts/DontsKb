import type { BackendComponents } from '@dontskb/api-client';
import { IconButton } from '@dontskb/ui/kit/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@dontskb/ui/kit/dropdown-menu';
import { ChevronDown, ChevronRight, Ellipsis, File, Files } from 'lucide-react';
import { useId, useState } from 'react';
import { formatAssetSize } from '../../../ui/format-bytes';
import { outputDelivery } from '../runtime/workspace-outputs';
import { detectPreviewKind, type PreviewKind } from '../workspace/previewers/file-loader';
import {
  matchesWorkspaceOutput,
  selectWorkspaceOutput,
  type WorkspaceOutputSelection,
} from '../workspace/workspace-types';

type Output = BackendComponents['schemas']['AgentWorkspaceOutput'];
type Delivery = BackendComponents['schemas']['AgentDeliveryItem'];
type FileEntry = {
  selection: WorkspaceOutputSelection;
  fileName: string;
  path: string;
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

export function TaskFiles({
  taskId,
  outputs,
  deliveries,
  hasPrimaryObject,
  openOutput,
  modifyOutput,
  activeOutput,
}: {
  taskId: string;
  outputs: Output[];
  deliveries: Delivery[];
  hasPrimaryObject: boolean;
  openOutput?: ((selection: WorkspaceOutputSelection) => void) | undefined;
  modifyOutput?: ((output: Output, rework?: boolean) => void) | undefined;
  activeOutput?: WorkspaceOutputSelection | null | undefined;
}) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  const files: FileEntry[] = outputs.map(output => ({
    output,
    selection: selectWorkspaceOutput(taskId, output),
    fileName: output.fileName,
    path: output.relativePath,
    type: describeArtifactType(output.fileName, detectPreviewKind(output.fileName, output.contentType)),
    delivery: outputDelivery(taskId, output, deliveries),
  }));
  for (const delivery of deliveries) {
    const ref = delivery.ref;
    if (delivery.kind !== 'output' || ref?.refType !== 'output' || !['delivered', 'draft'].includes(delivery.status))
      continue;
    const selection = {
      kind: 'output' as const,
      taskId: ref.sourceTaskId,
      id: ref.outputId,
      version: ref.version,
      sha256: ref.sha256,
    };
    const present = files.find(file =>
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
    files.push({
      selection,
      fileName,
      path,
      type: describeArtifactType(fileName, detectPreviewKind(fileName)),
      delivery,
    });
  }
  const required = files.filter(({ delivery }) => delivery?.required && delivery.status === 'delivered');
  const primary = hasPrimaryObject
    ? undefined
    : files.length === 1
      ? files[0]
      : required.length === 1
        ? required[0]
        : undefined;
  const rest = files.filter(entry => entry !== primary);
  const formats = new Map<string, number>();
  for (const { fileName, type } of rest) {
    const extension = /\.([a-z0-9]{1,12})$/i.exec(fileName)?.[1]?.toUpperCase();
    const format = extension ?? type;
    formats.set(format, (formats.get(format) ?? 0) + 1);
  }
  const kinds =
    formats.size > 2 ? `${formats.size} 种格式` : [...formats].map(([format, n]) => `${n} ${format}`).join(' · ');
  if (!files.length) return null;

  function fileRow({ output, fileName, path, type, selection, delivery }: FileEntry, grouped: boolean) {
    const selected = !!activeOutput && !!output && matchesWorkspaceOutput(activeOutput, taskId, output);
    const metaText = [
      type,
      output && formatAssetSize(output.size),
      (selection.version > 1 || !output) && `v${selection.version}`,
      delivery?.status === 'draft' && '草稿',
      !grouped && delivery?.status === 'delivered' && '已交付',
      selected && '预览中',
    ]
      .filter(Boolean)
      .join(' · ');
    const content = (
      <>
        <File aria-hidden className="size-4 shrink-0 text-kb-ink-2" />
        <span className="grid min-w-0 grid-cols-1 flex-1 gap-0.5 text-left">
          <span className="min-w-0 truncate text-sm font-medium text-kb-ink">{fileName}</span>
          <span className="kb-tabular min-w-0 truncate text-xs text-kb-ink-2">{metaText}</span>
        </span>
        {openOutput && (
          <ChevronRight
            aria-hidden
            className="size-4 shrink-0 text-kb-ink-3 transition-transform group-hover/artifact:translate-x-0.5"
          />
        )}
      </>
    );
    const style = 'flex min-w-0 flex-1 items-center gap-2.5 px-3.5 py-2.5 text-kb-ink';
    return (
      <div
        key={JSON.stringify([selection.taskId, selection.id, selection.version, selection.sha256])}
        className="flex min-w-0 items-center pr-1"
      >
        {openOutput ? (
          <button
            type="button"
            title={path}
            aria-label={`打开产物 ${fileName}${metaText ? ` · ${metaText}` : ''}`}
            data-slot="artifact-entry-card"
            aria-pressed={selected}
            className={
              style +
              ` group/artifact cursor-pointer transition-colors hover:bg-kb-well/60 active:bg-kb-well/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring${selected ? ' bg-kb-well/70' : ''}`
            }
            onClick={() => openOutput(selection)}
          >
            {content}
          </button>
        ) : (
          <div className={style} data-slot="artifact-entry-card">
            {content}
          </div>
        )}
        {modifyOutput && output && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <IconButton size="sm" label={`文件操作 ${fileName}`} icon={<Ellipsis aria-hidden />} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => modifyOutput(output, false)}>修改这版</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
    );
  }
  return (
    <section aria-label="任务产物" className="my-2.5 grid min-w-0 max-w-[580px] grid-cols-1 gap-2">
      {primary && (
        <div className="kb-glass-panel min-w-0 overflow-hidden rounded-kb-tile">{fileRow(primary, false)}</div>
      )}
      {rest.length > 0 && (
        <div className="kb-glass-panel min-w-0 overflow-hidden rounded-kb-tile">
          <button
            type="button"
            aria-label={`任务文件（${rest.length}）`}
            aria-expanded={open}
            aria-controls={listId}
            onClick={() => setOpen(!open)}
            className="flex w-full min-w-0 cursor-pointer items-center gap-2.5 px-3.5 py-2.5 text-left transition-colors hover:bg-kb-well/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            <Files aria-hidden className="size-4 shrink-0 text-kb-ink-2" />
            <span className="shrink-0 text-sm font-medium text-kb-ink">任务文件（{rest.length}）</span>
            <span className="min-w-0 truncate text-xs text-kb-ink-2">{kinds}</span>
            <ChevronDown
              aria-hidden
              className={'ms-auto size-4 shrink-0 text-kb-ink-3 transition-transform ' + (open ? 'rotate-180' : '')}
            />
          </button>
          <div
            hidden={!open}
            id={listId}
            className="divide-y-[0.5px] divide-kb-hairline border-t-[0.5px] border-kb-hairline"
          >
            {open && rest.map(entry => fileRow(entry, true))}
          </div>
        </div>
      )}
    </section>
  );
}
