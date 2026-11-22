import { Badge } from '@dontskb/ui/kit/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dontskb/ui/kit/select';
import { Tooltip, TooltipProvider } from '@dontskb/ui/kit/tooltip';
import { ChevronRight, File, FileCode2, FolderOpen, Globe, Terminal, WifiOff } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { formatAssetSize } from '../../../ui/format-bytes';
import { PreviewRouter } from './previewers/preview-router';
import type { WorkspaceCommandEntry, WorkspaceFileEntry } from './workspace-types';

const areaLabels: Record<WorkspaceFileEntry['area'], string> = {
  outputs: '/outputs（产出）',
  inputs: '/inputs（输入）',
  workspace: '/workspace（脚本与文件）',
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

function matchWorkspaceFile(files: WorkspaceFileEntry[], target?: string | null): WorkspaceFileEntry | undefined {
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

export function FilesTerminalTab({
  files,
  commands,
  loading,
  sandboxStatus,
  sandboxLabel,
  networkAllowed,
  selectedFilePath,
  onSelectFile,
}: {
  files: WorkspaceFileEntry[];
  commands: WorkspaceCommandEntry[];
  loading?: boolean | undefined;
  sandboxStatus?: string | undefined;
  sandboxLabel?: string | undefined;
  networkAllowed?: boolean | undefined;
  selectedFilePath?: string | null | undefined;
  onSelectFile?: ((path: string) => void) | undefined;
}) {
  const [selectedPath, setSelectedPath] = useState<string | null>(() => selectedFilePath ?? files[0]?.path ?? null);
  const [terminalOpen, setTerminalOpen] = useState(true);

  useEffect(() => {
    if (selectedFilePath) setSelectedPath(selectedFilePath);
  }, [selectedFilePath]);

  const handleSelectPath = (path: string) => {
    setSelectedPath(path);
    onSelectFile?.(path);
  };

  const selectedFile = useMemo(() => {
    if (!files.length) return null;
    return matchWorkspaceFile(files, selectedPath) ?? files[0] ?? null;
  }, [files, selectedPath]);

  const grouped = useMemo(() => {
    const groups: Record<WorkspaceFileEntry['area'], WorkspaceFileEntry[]> = {
      outputs: [],
      inputs: [],
      workspace: [],
    };
    for (const file of files) groups[file.area].push(file);
    return groups;
  }, [files]);

  const showNetworkBadge = Boolean(sandboxStatus && sandboxStatus !== 'not_started' && networkAllowed !== undefined);
  const showStatusBar = Boolean(sandboxLabel || showNetworkBadge);

  const statusBar = showStatusBar ? (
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
  ) : null;

  if (!loading && files.length === 0 && commands.length === 0) {
    return (
      <TooltipProvider>
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {statusBar}
          <div className="flex flex-1 items-center justify-center p-6">
            <div className="max-w-72 rounded-kb-card border border-kb-line bg-kb-surface p-5 text-center">
              <FolderOpen aria-hidden className="mx-auto mb-2 size-6 text-kb-fg-faint" />
              <h3 className="m-0 text-[13px] font-medium text-kb-fg">尚无工作区文件与终端记录</h3>
              <p className="m-0 mt-1.5 text-xs leading-5 text-kb-fg-muted">
                当任务使用沙箱读写文件或运行命令时，工作区文件树与命令日志会汇总于此。
              </p>
            </div>
          </div>
        </div>
      </TooltipProvider>
    );
  }

  return (
    <TooltipProvider>
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {statusBar}
        {/* Upper area: container-responsive file tree + read-only preview */}
        <div className="@container flex min-h-0 flex-1 flex-col overflow-hidden">
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden @[560px]:flex-row">
            {files.length > 0 && (
              <>
                {/* Narrow file picker */}
                <div className="shrink-0 border-b border-kb-line bg-kb-panel p-2 @[560px]:hidden">
                  <Select value={selectedFile?.path ?? ''} onValueChange={handleSelectPath}>
                    <SelectTrigger
                      aria-label="选择工作区文件"
                      size="sm"
                      className="w-full rounded-kb-menu-item bg-kb-surface"
                    >
                      <SelectValue placeholder="选择文件" />
                    </SelectTrigger>
                    <SelectContent>
                      {files.map(file => (
                        <SelectItem key={file.path} value={file.path}>
                          {file.path}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {/* Wide file tree */}
                <nav
                  aria-label="沙箱工作区文件树"
                  className="hidden w-[200px] shrink-0 overflow-y-auto border-r border-kb-line bg-kb-sidebar p-2 @[560px]:block"
                >
                  {(['outputs', 'inputs', 'workspace'] as const).map(area => {
                    const entries = grouped[area];
                    if (!entries.length) return null;
                    return (
                      <div key={area} className="mb-3 last:mb-0">
                        <p className="m-0 mb-1 px-2 text-[11px] font-medium text-kb-fg-faint">{areaLabels[area]}</p>
                        <ul className="m-0 list-none space-y-0.5 p-0">
                          {entries.map(file => {
                            const active = selectedFile?.path === file.path;
                            const Icon = file.role === 'source' ? FileCode2 : File;
                            return (
                              <li key={file.path}>
                                <button
                                  type="button"
                                  aria-current={active ? 'true' : undefined}
                                  title={file.path}
                                  onClick={() => handleSelectPath(file.path)}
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
                </nav>
              </>
            )}

            {/* File preview pane */}
            <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-x-hidden overflow-y-auto bg-kb-panel px-4 py-3">
              {selectedFile ? (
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
                    headerMeta={
                      <>
                        <span className="min-w-0 truncate font-mono text-[11.5px] text-kb-fg" title={selectedFile.path}>
                          {selectedFile.path}
                        </span>
                        <span className="shrink-0 tabular-nums text-kb-fg-faint">
                          {formatAssetSize(selectedFile.size)}
                        </span>
                      </>
                    }
                  />
                ) : (
                  <div className="flex flex-1 flex-col items-center justify-center gap-1 rounded-kb-control border border-kb-line bg-kb-surface p-4 text-center text-xs text-kb-fg-muted">
                    <p className="m-0 font-mono text-kb-fg">{selectedFile.path}</p>
                    <p className="m-0">
                      {formatAssetSize(selectedFile.size)} · 仅在沙箱临时目录中，尚未持久化为可下载文件。
                    </p>
                  </div>
                )
              ) : (
                <div className="flex flex-1 items-center justify-center text-xs text-kb-fg-muted">
                  {loading ? '正在同步工作区文件…' : '暂无可浏览的工作区文件。'}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Lower area: collapsible terminal logs */}
        <section aria-label="命令与运行日志" className="shrink-0 border-t border-kb-line bg-kb-sidebar">
          <button
            type="button"
            aria-expanded={terminalOpen}
            onClick={() => setTerminalOpen(open => !open)}
            className="flex min-h-10 w-full cursor-pointer items-center gap-2 border-0 bg-transparent px-3 py-2 text-left text-xs font-medium text-kb-fg hover:bg-kb-hover pointer-coarse:min-h-11"
          >
            <ChevronRight
              aria-hidden
              className={`size-3.5 shrink-0 text-kb-fg-muted transition-transform motion-reduce:transition-none ${
                terminalOpen ? 'rotate-90' : ''
              }`}
            />
            <Terminal aria-hidden className="size-3.5 shrink-0 text-kb-fg-muted" />
            <span>命令与运行日志</span>
            <span className="ml-auto tabular-nums text-kb-fg-faint">{commands.length} 条记录</span>
          </button>

          {terminalOpen && (
            <div className="max-h-56 space-y-2 overflow-y-auto border-t border-kb-line bg-kb-code-bg p-3 font-mono text-xs text-kb-code-fg">
              {commands.length === 0 ? (
                <p className="m-0 text-kb-code-muted">本次任务尚未运行终端命令。</p>
              ) : (
                commands.map(cmd => (
                  <div key={cmd.callId} className="rounded-kb-control border border-white/10 bg-kb-code-head p-2.5">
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
                      <pre className="m-0 mt-2 max-h-36 overflow-auto whitespace-pre-wrap break-words text-[11.5px] leading-5 text-kb-code-fg">
                        {cmd.stdout}
                      </pre>
                    )}
                    {cmd.stderr && (
                      <pre className="m-0 mt-1.5 max-h-36 overflow-auto whitespace-pre-wrap break-words text-[11.5px] leading-5 text-kb-danger">
                        {cmd.stderr}
                      </pre>
                    )}
                    {cmd.truncated && (
                      <p className="m-0 mt-1 text-[11px] text-kb-code-muted">输出较长，仅保留截断日志。</p>
                    )}
                  </div>
                ))
              )}
            </div>
          )}
        </section>
      </div>
    </TooltipProvider>
  );
}
