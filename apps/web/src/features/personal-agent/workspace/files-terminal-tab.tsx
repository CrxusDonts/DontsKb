import { Spinner } from '@dontskb/ui/kit/spinner';
import { ChevronDown, FolderOpen, Globe, Terminal as TerminalIcon, WifiOff } from 'lucide-react';
import { useId, useMemo, useRef, useState } from 'react';
import { formatAssetSize } from '../../../ui/format-bytes';
import { Badge } from '../cuelark/badge';
import { FileTree, type TreeNode } from '../cuelark/file-tree';
import { Terminal as TerminalOutput } from '../cuelark/terminal';
import { Tooltip, TooltipContent, TooltipTrigger } from '../cuelark/tooltip';
import { materialCardIcon } from '../messages/material-viewer';
import type { PersonalAgentApi } from '../personal-agent-api';
import { InlineMaterialPreview } from './inline-material-preview';
import { supportsPreviewSourceToggle } from './previewers/file-loader';
import { type PreviewLoadedPayload, PreviewRouter } from './previewers/preview-router';
import type {
  ArtifactViewMode,
  WorkspaceCommandEntry,
  WorkspaceFileEntry,
  WorkspaceMaterialItem,
} from './workspace-types';

const areaLabels: Record<WorkspaceFileEntry['area'], string> = {
  outputs: '产出文件',
  inputs: '输入文件',
  workspace: '脚本与过程文件',
};

function commandTone(command: WorkspaceCommandEntry): 'success' | 'destructive' | 'warning' | 'neutral' {
  if (command.state === 'succeeded' && (command.exitCode ?? 0) === 0) return 'success';
  if (
    command.state === 'failed' ||
    (command.exitCode !== null && command.exitCode !== undefined && command.exitCode !== 0)
  )
    return 'destructive';
  if (command.state === 'unknown') return 'warning';
  return 'neutral';
}

function commandBadgeLabel(command: WorkspaceCommandEntry): string {
  if (command.exitCode !== null && command.exitCode !== undefined) return `exit ${command.exitCode}`;
  if (command.state === 'dispatched') return '运行中';
  if (command.state === 'succeeded') return '成功';
  if (command.state === 'failed') return '失败';
  return '待核实';
}

export function matchWorkspaceFile(
  files: WorkspaceFileEntry[],
  target?: string | null,
): WorkspaceFileEntry | undefined {
  if (!target) return files[0];
  const normalized = target
    .replace(/^\/home\/user\/workspace\/+/i, '')
    .replace(/^\.\//, '')
    .replace(/^\/+/, '');
  const exact = files.find(file => file.path === target || file.path === normalized);
  if (exact) return exact;
  const matches = files.filter(file => file.path.endsWith(`/${normalized}`) || file.fileName === normalized);
  return matches.length === 1 ? matches[0] : undefined;
}

function SandboxStatusStrip({
  sandboxStatus,
  sandboxLabel,
  networkAllowed,
}: {
  sandboxStatus?: string | undefined;
  sandboxLabel?: string | undefined;
  networkAllowed?: boolean | undefined;
}) {
  const showNetworkBadge = Boolean(sandboxStatus && sandboxStatus !== 'not_started' && networkAllowed !== undefined);
  if (!sandboxLabel && !showNetworkBadge) return null;
  return (
    <div
      role="group"
      aria-label="沙箱环境状态"
      className="flex shrink-0 flex-wrap items-center gap-2 border-b-[0.5px] border-kb-hairline bg-transparent px-3.5 py-2 text-xs text-kb-ink-2"
    >
      <span className="text-[11px] font-medium text-kb-fg-faint">运行环境</span>
      {sandboxLabel && (
        <Badge
          className="shrink-0"
          variant={sandboxStatus === 'idle' ? 'primary' : sandboxStatus === 'failed' ? 'destructive' : 'neutral'}
        >
          {sandboxLabel}
        </Badge>
      )}
      {showNetworkBadge && (
        <Tooltip>
          <TooltipTrigger asChild>
            <Badge className="shrink-0" variant={networkAllowed ? 'warning' : 'neutral'}>
              {networkAllowed ? <Globe aria-hidden /> : <WifiOff aria-hidden />}
              {networkAllowed ? '可联网' : '离线'}
            </Badge>
          </TooltipTrigger>
          <TooltipContent>
            {networkAllowed ? '沙箱允许访问公网（仍禁止公网入站）' : '沙箱离线隔离，禁止外部联网'}
          </TooltipContent>
        </Tooltip>
      )}
    </div>
  );
}

export function FilesTab({
  taskId,
  files,
  materials = [],
  loading,
  selectedFile,
  selectedMaterial,
  onSelectFile,
  onSelectMaterial,
  readMaterial,
  viewMode,
  onViewModeChange,
  onLoaded,
}: {
  taskId: string;
  files: WorkspaceFileEntry[];
  materials?: WorkspaceMaterialItem[] | undefined;
  loading?: boolean | undefined;
  selectedFile: WorkspaceFileEntry | null;
  selectedMaterial: WorkspaceMaterialItem | null;
  onSelectFile?: ((path: string) => void) | undefined;
  onSelectMaterial?: ((materialId: string) => void) | undefined;
  readMaterial?: PersonalAgentApi['material'] | undefined;
  viewMode?: ArtifactViewMode | undefined;
  onViewModeChange?: ((mode: ArtifactViewMode) => void) | undefined;
  onLoaded?: ((fileKey: string, payload: PreviewLoadedPayload | null) => void) | undefined;
}) {
  const [browsing, setBrowsing] = useState(false);
  const fileListId = useId();
  const filePicker = useRef<HTMLButtonElement>(null);
  const closePicker = () => {
    setBrowsing(false);
    if (filePicker.current?.getClientRects().length) filePicker.current.focus();
  };
  const fileTree = useMemo(() => {
    const roots: TreeNode[] = [];
    const branches = new Map<string, TreeNode[]>();
    const expanded: string[] = [];
    for (const file of files) {
      const components = file.path.split('/').filter(Boolean);
      if (components[0] === file.area) components.shift();
      const name = components.pop() ?? file.fileName;
      const folders = [areaLabels[file.area], ...components];
      let nodes = roots;
      let path = '';
      for (const folder of folders) {
        path = path ? path + '/' + folder : folder;
        let children = branches.get(path);
        if (!children) {
          children = [];
          branches.set(path, children);
          nodes.push({ name: folder, children });
          expanded.push(path);
        }
        nodes = children;
      }
      nodes.push({ name, value: file.path });
    }
    return { roots, expanded };
  }, [files]);

  const totalItems = files.length + materials.length;

  if (!loading && totalItems === 0) {
    return (
      <div className="flex flex-1 items-center justify-center bg-transparent p-6">
        <div className="kb-reading-sheet max-w-72 rounded-kb-panel p-6 text-center">
          <FolderOpen aria-hidden className="mx-auto mb-2.5 size-6 text-kb-ink-3" />
          <h3 className="m-0 text-[13.5px] font-semibold text-kb-ink">尚无文件记录</h3>
          <p className="m-0 mt-1.5 text-xs leading-5 text-kb-ink-2">
            上传的输入文件、沙箱读写的文件与参考材料会统一汇总于此。
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="@container flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden @[540px]:flex-row">
        {totalItems > 0 && (
          <>
            <div className="shrink-0 border-b-[0.5px] border-kb-hairline bg-transparent p-2 @[540px]:hidden">
              <button
                type="button"
                ref={filePicker}
                aria-label="选择文件"
                aria-expanded={browsing}
                aria-controls={fileListId}
                onClick={() => setBrowsing(open => !open)}
                className="flex min-h-9 pointer-coarse:min-h-11 w-full items-center gap-2 rounded-full bg-kb-well px-3.5 text-left text-sm text-kb-ink"
              >
                <FolderOpen aria-hidden className="size-4 shrink-0 text-kb-ink-2" />
                <span className="min-w-0 flex-1 truncate">
                  {selectedMaterial?.title ?? selectedFile?.path ?? '选择文件'}
                </span>
                <ChevronDown aria-hidden className={browsing ? 'size-4 rotate-180' : 'size-4'} />
              </button>
            </div>
            <nav
              id={fileListId}
              aria-label="文件列表"
              onKeyDown={event => {
                if (event.key === 'Escape' && browsing && filePicker.current?.getClientRects().length) {
                  event.stopPropagation();
                  closePicker();
                }
              }}
              className={`${browsing ? 'block' : 'hidden'} min-h-0 max-h-[50%] shrink-0 overflow-y-auto overscroll-contain border-b-[0.5px] border-kb-hairline bg-kb-well/35 p-2 @[540px]:block @[540px]:max-h-none @[540px]:w-[clamp(204px,30cqw,260px)] @[540px]:border-r-[0.5px] @[540px]:border-b-0`}
            >
              {files.length > 0 && (
                <FileTree
                  key={taskId}
                  className="border-0 bg-transparent p-0 shadow-none"
                  tree={fileTree.roots}
                  defaultExpanded={fileTree.expanded}
                  {...(selectedFile ? { selected: selectedFile.path } : {})}
                  onSelect={path => {
                    onSelectFile?.(path);
                    closePicker();
                  }}
                />
              )}
              {materials.length > 0 && (
                <div className="mb-3 last:mb-0">
                  <p className="m-0 mb-1 px-2.5 text-[11px] font-semibold text-kb-ink-2">参考材料</p>
                  <ul className="m-0 list-none space-y-0.5 p-0">
                    {materials.map(material => {
                      const active = selectedMaterial?.id === material.id;
                      const Icon = materialCardIcon(material);
                      return (
                        <li key={material.id}>
                          <button
                            type="button"
                            aria-current={active ? 'true' : undefined}
                            title={material.title}
                            onClick={() => {
                              onSelectMaterial?.(material.id);
                              closePicker();
                            }}
                            className={`flex w-full cursor-pointer items-center gap-1.5 rounded-full border-0 px-2.5 py-1.5 text-left text-xs transition-colors ${
                              active
                                ? 'bg-kb-well font-semibold text-kb-ink'
                                : 'bg-transparent text-kb-ink-2 hover:bg-kb-well/60 hover:text-kb-ink'
                            }`}
                          >
                            <Icon aria-hidden className="size-3.5 shrink-0" />
                            <span className="min-w-0 flex-1 truncate">{material.title}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </nav>
          </>
        )}

        {/* File / material preview canvas */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-x-hidden overflow-y-auto bg-transparent p-3.5 @[520px]:p-4">
          {selectedMaterial ? (
            <InlineMaterialPreview taskId={taskId} material={selectedMaterial} readMaterial={readMaterial} />
          ) : selectedFile ? (
            selectedFile.assetId ? (
              <PreviewRouter
                key={selectedFile.assetId}
                asset={{
                  assetId: selectedFile.assetId,
                  fileName: selectedFile.fileName,
                  contentType: selectedFile.contentType || 'application/octet-stream',
                  size: selectedFile.size,
                  sha256: selectedFile.sha256,
                }}
                title={selectedFile.path}
                viewMode={
                  supportsPreviewSourceToggle(selectedFile.fileName, selectedFile.contentType) ? viewMode : undefined
                }
                onViewModeChange={onViewModeChange}
                onLoaded={payload => onLoaded?.(selectedFile.path, payload)}
              />
            ) : (
              <div className="kb-reading-sheet flex flex-1 flex-col items-center justify-center gap-1 rounded-kb-panel p-6 text-center text-xs text-kb-ink-2">
                <p className="m-0 font-mono text-kb-fg">{selectedFile.path}</p>
                <p className="m-0">
                  {formatAssetSize(selectedFile.size)} · 仅在沙箱临时目录中，尚未持久化为可下载文件。
                </p>
              </div>
            )
          ) : (
            <div className="flex flex-1 items-center justify-center text-xs text-kb-fg-muted">
              {loading && <Spinner className="me-1.5" />}
              {loading ? '正在同步文件列表…' : '请选择要预览的文件。'}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function TerminalTab({
  commands,
  loading,
  sandboxStatus,
  sandboxLabel,
  networkAllowed,
}: {
  commands: WorkspaceCommandEntry[];
  loading?: boolean | undefined;
  sandboxStatus?: string | undefined;
  sandboxLabel?: string | undefined;
  networkAllowed?: boolean | undefined;
}) {
  return (
    <>
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <SandboxStatusStrip sandboxStatus={sandboxStatus} sandboxLabel={sandboxLabel} networkAllowed={networkAllowed} />
        {commands.length === 0 ? (
          <div className="flex flex-1 items-center justify-center bg-transparent p-6">
            <div className="kb-reading-sheet max-w-72 rounded-kb-panel p-6 text-center">
              <TerminalIcon aria-hidden className="mx-auto mb-2.5 size-6 text-kb-ink-3" />
              <h3 className="m-0 text-[13.5px] font-semibold text-kb-ink">
                {loading && <Spinner className="me-1.5 align-middle" />}
                {loading ? '正在同步终端记录…' : '本次任务尚未运行终端命令'}
              </h3>
              <p className="m-0 mt-1.5 text-xs leading-5 text-kb-ink-2">
                沙箱执行的命令摘要、退出码与输出日志会实时记录在这里。
              </p>
            </div>
          </div>
        ) : (
          <div
            aria-label="命令与运行日志"
            className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto bg-kb-code-bg p-4 font-mono text-xs text-kb-code-fg"
          >
            {commands.map(cmd => (
              <div key={cmd.callId} className="rounded-kb-tile border-[0.5px] border-kb-hairline bg-kb-code-head p-3.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="min-w-0 flex-1 break-all font-medium text-kb-code-fg">
                    $ {cmd.command || '(命令摘要未记录)'}
                  </span>
                  {cmd.durationMs != null && (
                    <span className="shrink-0 text-[11px] tabular-nums text-kb-code-muted">
                      {(cmd.durationMs / 1000).toFixed(2)}s
                    </span>
                  )}
                  <Badge variant={commandTone(cmd)}>{commandBadgeLabel(cmd)}</Badge>
                </div>
                {cmd.stdout && <TerminalOutput title="stdout" lines={cmd.stdout.split('\n')} />}
                {cmd.stderr && <TerminalOutput title="stderr" lines={cmd.stderr.split('\n')} />}
                {cmd.truncated && (
                  <p className="m-0 mt-1.5 text-[11px] text-kb-code-muted">输出较长，仅保留截断日志。</p>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
