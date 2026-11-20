import { Badge } from '@dontskb/ui/kit/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dontskb/ui/kit/select';
import { ChevronRight, File, FileCode2, FolderOpen, Terminal } from 'lucide-react';
import { useMemo, useState } from 'react';
import { formatAssetSize } from '../../assets/asset-node-view';
import { PreviewRouter } from './previewers/preview-router';
import type { WorkspaceCommandEntry, WorkspaceFileEntry } from './workspace-types';

const areaLabels: Record<WorkspaceFileEntry['area'], string> = {
  outputs: '/outputs（产出）',
  inputs: '/inputs（输入）',
  workspace: '/workspace（脚本与文件）',
};

function commandTone(command: WorkspaceCommandEntry): 'success' | 'danger' | 'warning' | 'neutral' {
  if (command.state === 'succeeded' && (command.exitCode ?? 0) === 0) return 'success';
  if (command.state === 'failed' || (command.exitCode !== null && command.exitCode !== undefined && command.exitCode !== 0))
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

export function FilesTerminalTab({
  files,
  commands,
  loading,
}: {
  files: WorkspaceFileEntry[];
  commands: WorkspaceCommandEntry[];
  loading?: boolean | undefined;
}) {
  const [selectedPath, setSelectedPath] = useState<string | null>(() => files[0]?.path ?? null);
  const [terminalOpen, setTerminalOpen] = useState(true);

  const selectedFile = useMemo(() => {
    if (!files.length) return null;
    return files.find(file => file.path === selectedPath) ?? files[0] ?? null;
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

  if (!loading && files.length === 0 && commands.length === 0) {
    return (
      <div className="flex flex-1 items-center justify-center p-6">
        <div className="max-w-72 rounded-kb-card border border-kb-line bg-kb-subtle p-5 text-center">
          <FolderOpen aria-hidden className="mx-auto mb-2 size-6 text-kb-fg-faint" />
          <h3 className="m-0 text-[13px] font-medium text-kb-fg">尚无工作区文件与终端记录</h3>
          <p className="m-0 mt-1.5 text-xs leading-5 text-kb-fg-muted">
            当任务使用沙箱读写文件或运行命令时，工作区文件树与命令日志会汇总于此。
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* Upper area: file tree + read-only preview */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden sm:flex-row">
        {files.length > 0 && (
          <>
            {/* Narrow file picker */}
            <div className="shrink-0 border-b border-kb-line bg-kb-surface p-2 sm:hidden">
              <Select value={selectedFile?.path ?? ''} onValueChange={setSelectedPath}>
                <SelectTrigger aria-label="选择工作区文件" size="sm" className="w-full">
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
              className="hidden w-[200px] shrink-0 overflow-y-auto border-r border-kb-line bg-kb-subtle/50 p-2 sm:block"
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
                              onClick={() => setSelectedPath(file.path)}
                              className={`flex w-full cursor-pointer items-center gap-1.5 rounded-kb-control border-0 px-2 py-1.5 text-left text-xs transition-colors ${
                                active
                                  ? 'bg-kb-tint font-medium text-kb-tint-fg'
                                  : 'bg-transparent text-kb-fg-muted hover:bg-kb-subtle hover:text-kb-fg'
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
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-auto bg-kb-subtle/30 p-3">
          {selectedFile ? (
            selectedFile.assetId ? (
              <>
                <div className="mb-2 flex items-center justify-between gap-2 text-xs text-kb-fg-muted">
                  <span className="min-w-0 truncate font-mono text-[11.5px] text-kb-fg">{selectedFile.path}</span>
                  <span className="shrink-0 tabular-nums text-kb-fg-faint">
                    {formatAssetSize(selectedFile.size)}
                  </span>
                </div>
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
                />
              </>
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

      {/* Lower area: collapsible terminal logs */}
      <section
        aria-label="命令与运行日志"
        className="shrink-0 border-t border-kb-line bg-kb-surface"
      >
        <button
          type="button"
          aria-expanded={terminalOpen}
          onClick={() => setTerminalOpen(open => !open)}
          className="flex min-h-10 w-full cursor-pointer items-center gap-2 border-0 bg-transparent px-3 py-2 text-left text-xs font-medium text-kb-fg hover:bg-kb-subtle/70 pointer-coarse:min-h-11"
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
          <div className="max-h-56 space-y-2 overflow-y-auto border-t border-kb-line bg-[#1c2221] p-3 font-mono text-xs text-[#e4ebe6] dark:bg-[#171c1b]">
            {commands.length === 0 ? (
              <p className="m-0 text-[#9aa8a0]">本次任务尚未运行终端命令。</p>
            ) : (
              commands.map(cmd => (
                <div
                  key={cmd.callId}
                  className="rounded-kb-control border border-white/10 bg-black/20 p-2.5"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="min-w-0 flex-1 break-all font-medium text-[#e4ebe6]">
                      $ {cmd.command || '(命令摘要未记录)'}
                    </span>
                    {cmd.durationMs != null && (
                      <span className="shrink-0 text-[11px] tabular-nums text-[#9aa8a0]">
                        {(cmd.durationMs / 1000).toFixed(2)}s
                      </span>
                    )}
                    <Badge tone={commandTone(cmd)}>{commandBadgeLabel(cmd)}</Badge>
                  </div>
                  {cmd.stdout && (
                    <pre className="m-0 mt-2 max-h-36 overflow-auto whitespace-pre-wrap break-words text-[11.5px] leading-5 text-[#d7e2db]">
                      {cmd.stdout}
                    </pre>
                  )}
                  {cmd.stderr && (
                    <pre className="m-0 mt-1.5 max-h-36 overflow-auto whitespace-pre-wrap break-words text-[11.5px] leading-5 text-[#f28b82]">
                      {cmd.stderr}
                    </pre>
                  )}
                  {cmd.truncated && (
                    <p className="m-0 mt-1 text-[11px] text-[#9aa8a0]">输出较长，仅保留截断日志。</p>
                  )}
                </div>
              ))
            )}
          </div>
        )}
      </section>
    </div>
  );
}
