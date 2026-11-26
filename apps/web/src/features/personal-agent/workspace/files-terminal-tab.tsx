import { Badge } from '@dontskb/ui/kit/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dontskb/ui/kit/select';
import { Tooltip, TooltipProvider } from '@dontskb/ui/kit/tooltip';
import { File, FileCode2, FolderOpen, Globe, Terminal, WifiOff } from 'lucide-react';
import { useMemo } from 'react';
import { formatAssetSize } from '../../../ui/format-bytes';
import { materialCardIcon } from '../messages/material-viewer';
import type { PersonalAgentApi } from '../personal-agent-api';
import { InlineMaterialPreview } from './inputs-tab';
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

function commandTone(command: WorkspaceCommandEntry): 'success' | 'danger' | 'warning' | 'neutral' {
  if (command.state === 'succeeded' && (command.exitCode ?? 0) === 0) return 'success';
  if (
    command.state === 'failed' ||
    (command.exitCode !== null && command.exitCode !== undefined && command.exitCode !== 0)
  )
    return 'danger';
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

export function matchWorkspaceFile(files: WorkspaceFileEntry[], target?: string | null): WorkspaceFileEntry | undefined {
  if (!target) return undefined;
  const normalized = target
    .replace(/^\/home\/user\/workspace\/+/i, '')
    .replace(/^\.\//, '')
    .replace(/^\/+/, '');
  return (
    files.find(file => file.path === target || file.path === normalized) ??
    files.find(file => file.path.endsWith(`/${normalized}`) || file.fileName === normalized)
  );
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
      className="flex shrink-0 flex-wrap items-center gap-2 border-b border-kb-line bg-kb-sidebar px-3 py-1.5 text-xs text-kb-fg-muted"
    >
      <span className="text-[11px] font-medium text-kb-fg-faint">运行环境</span>
      {sandboxLabel && (
        <Badge
          className="shrink-0"
          tone={sandboxStatus === 'idle' ? 'primary' : sandboxStatus === 'failed' ? 'danger' : 'neutral'}
        >
          {sandboxLabel}
        </Badge>
      )}
      {showNetworkBadge && (
        <Tooltip content={networkAllowed ? '沙箱允许访问公网（仍禁止公网入站）' : '沙箱离线隔离，禁止外部联网'}>
          <Badge className="shrink-0" tone={networkAllowed ? 'warning' : 'neutral'}>
            {networkAllowed ? <Globe aria-hidden /> : <WifiOff aria-hidden />}
            {networkAllowed ? '可联网' : '离线'}
          </Badge>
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
  selectedFilePath,
  selectedMaterialId,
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
  selectedFilePath?: string | null | undefined;
  selectedMaterialId?: string | null | undefined;
  onSelectFile?: ((path: string) => void) | undefined;
  onSelectMaterial?: ((materialId: string) => void) | undefined;
  readMaterial?: PersonalAgentApi['material'] | undefined;
  viewMode?: ArtifactViewMode | undefined;
  onViewModeChange?: ((mode: ArtifactViewMode) => void) | undefined;
  onLoaded?: ((fileKey: string, payload: PreviewLoadedPayload | null) => void) | undefined;
}) {
  const selectedMaterial = useMemo(() => {
    if (!materials.length) return null;
    if (selectedMaterialId) {
      return materials.find(item => item.id === selectedMaterialId) ?? null;
    }
    return files.length === 0 ? (materials[0] ?? null) : null;
  }, [materials, selectedMaterialId, files.length]);

  const selectedFile = useMemo(() => {
    if (selectedMaterial || !files.length) return null;
    return matchWorkspaceFile(files, selectedFilePath) ?? files[0] ?? null;
  }, [files, selectedFilePath, selectedMaterial]);

  const grouped = useMemo(() => {
    const groups: Record<WorkspaceFileEntry['area'], WorkspaceFileEntry[]> = {
      outputs: [],
      inputs: [],
      workspace: [],
    };
    for (const file of files) groups[file.area].push(file);
    return groups;
  }, [files]);

  const totalItems = files.length + materials.length;

  if (!loading && totalItems === 0) {
    return (
      <div className="flex flex-1 items-center justify-center bg-kb-panel p-6">
        <div className="max-w-72 rounded-kb-surface border border-kb-line bg-kb-surface p-5 text-center shadow-kb-surface">
          <FolderOpen aria-hidden className="mx-auto mb-2 size-6 text-kb-fg-faint" />
          <h3 className="m-0 text-[13px] font-medium text-kb-fg">尚无文件记录</h3>
          <p className="m-0 mt-1.5 text-xs leading-5 text-kb-fg-muted">
            上传的输入文件、沙箱读写的文件与参考材料会统一汇总于此。
          </p>
        </div>
      </div>
    );
  }

  const pickerValue = selectedMaterial
    ? `material:${selectedMaterial.id}`
    : selectedFile
      ? `file:${selectedFile.path}`
      : '';

  return (
    <div className="@container flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden @[540px]:flex-row">
        {totalItems > 0 && (
          <>
            {/* Narrow file picker */}
            <div className="shrink-0 border-b border-kb-line bg-kb-panel p-2 @[540px]:hidden">
              <Select
                value={pickerValue}
                onValueChange={val => {
                  if (val.startsWith('material:')) onSelectMaterial?.(val.slice('material:'.length));
                  else if (val.startsWith('file:')) onSelectFile?.(val.slice('file:'.length));
                }}
              >
                <SelectTrigger aria-label="选择文件" size="sm" className="w-full rounded-kb-menu-item bg-kb-surface">
                  <SelectValue placeholder="选择文件" />
                </SelectTrigger>
                <SelectContent>
                  {files.map(file => (
                    <SelectItem key={`file:${file.path}`} value={`file:${file.path}`}>
                      {file.path}
                    </SelectItem>
                  ))}
                  {materials.map(material => (
                    <SelectItem key={`material:${material.id}`} value={`material:${material.id}`}>
                      {material.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Wide file tree */}
            <nav
              aria-label="文件列表"
              className="hidden w-[204px] shrink-0 overflow-y-auto border-r border-kb-line bg-kb-sidebar p-2 @[540px]:block"
            >
              {(['outputs', 'inputs', 'workspace'] as const).map(area => {
                const entries = grouped[area];
                if (!entries.length) return null;
                return (
                  <div key={area} className="mb-3 last:mb-0">
                    <p className="m-0 mb-1 px-2 text-[11px] font-medium text-kb-fg-faint">{areaLabels[area]}</p>
                    <ul className="m-0 list-none space-y-0.5 p-0">
                      {entries.map(file => {
                        const active = !selectedMaterial && selectedFile?.path === file.path;
                        const Icon = file.role === 'source' ? FileCode2 : File;
                        return (
                          <li key={file.path}>
                            <button
                              type="button"
                              aria-current={active ? 'true' : undefined}
                              title={file.path}
                              onClick={() => onSelectFile?.(file.path)}
                              className={`flex w-full cursor-pointer items-center gap-1.5 rounded-kb-menu-item border-0 px-2 py-1.5 text-left text-xs transition-colors ${
                                active
                                  ? 'bg-kb-tint font-medium text-kb-tint-fg'
                                  : 'bg-transparent text-kb-fg-muted hover:bg-kb-hover hover:text-kb-fg'
                              }`}
                            >
                              <Icon aria-hidden className="size-3.5 shrink-0" />
                              <span className="min-w-0 flex-1 truncate">{file.fileName}</span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                );
              })}

              {materials.length > 0 && (
                <div className="mb-3 last:mb-0">
                  <p className="m-0 mb-1 px-2 text-[11px] font-medium text-kb-fg-faint">参考材料</p>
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
                            onClick={() => onSelectMaterial?.(material.id)}
                            className={`flex w-full cursor-pointer items-center gap-1.5 rounded-kb-menu-item border-0 px-2 py-1.5 text-left text-xs transition-colors ${
                              active
                                ? 'bg-kb-tint font-medium text-kb-tint-fg'
                                : 'bg-transparent text-kb-fg-muted hover:bg-kb-hover hover:text-kb-fg'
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
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-x-hidden overflow-y-auto bg-kb-panel p-3.5 @[520px]:p-4">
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
              <div className="flex flex-1 flex-col items-center justify-center gap-1 rounded-kb-surface border border-kb-line bg-kb-surface p-5 text-center text-xs text-kb-fg-muted shadow-kb-surface">
                <p className="m-0 font-mono text-kb-fg">{selectedFile.path}</p>
                <p className="m-0">
                  {formatAssetSize(selectedFile.size)} · 仅在沙箱临时目录中，尚未持久化为可下载文件。
                </p>
              </div>
            )
          ) : (
            <div className="flex flex-1 items-center justify-center text-xs text-kb-fg-muted">
              {loading ? '正在同步文件列表…' : '暂无可浏览的文件。'}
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
    <TooltipProvider>
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <SandboxStatusStrip
          sandboxStatus={sandboxStatus}
          sandboxLabel={sandboxLabel}
          networkAllowed={networkAllowed}
        />
        {commands.length === 0 ? (
          <div className="flex flex-1 items-center justify-center bg-kb-panel p-6">
            <div className="max-w-72 rounded-kb-surface border border-kb-line bg-kb-surface p-5 text-center shadow-kb-surface">
              <Terminal aria-hidden className="mx-auto mb-2 size-6 text-kb-fg-faint" />
              <h3 className="m-0 text-[13px] font-medium text-kb-fg">
                {loading ? '正在同步终端记录…' : '本次任务尚未运行终端命令'}
              </h3>
              <p className="m-0 mt-1.5 text-xs leading-5 text-kb-fg-muted">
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
              <div
                key={cmd.callId}
                className="rounded-kb-card border border-white/10 bg-kb-code-head p-3"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="min-w-0 flex-1 break-all font-medium text-kb-code-fg">
                    $ {cmd.command || '(命令摘要未记录)'}
                  </span>
                  {cmd.durationMs != null && (
                    <span className="shrink-0 text-[11px] tabular-nums text-kb-code-muted">
                      {(cmd.durationMs / 1000).toFixed(2)}s
                    </span>
                  )}
                  <Badge tone={commandTone(cmd)}>{commandBadgeLabel(cmd)}</Badge>
                </div>
                {cmd.stdout && (
                  <pre className="m-0 mt-2 max-h-60 overflow-auto whitespace-pre-wrap break-words text-[11.5px] leading-5 text-kb-code-fg">
                    {cmd.stdout}
                  </pre>
                )}
                {cmd.stderr && (
                  <pre className="m-0 mt-1.5 max-h-60 overflow-auto whitespace-pre-wrap break-words text-[11.5px] leading-5 text-kb-danger">
                    {cmd.stderr}
                  </pre>
                )}
                {cmd.truncated && (
                  <p className="m-0 mt-1.5 text-[11px] text-kb-code-muted">输出较长，仅保留截断日志。</p>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </TooltipProvider>
  );
}
