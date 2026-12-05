import { isImeComposing } from '@dontskb/editor/browser/ime';
import { Badge } from '@dontskb/ui/kit/badge';
import { Button } from '@dontskb/ui/kit/button';
import { Checkbox } from '@dontskb/ui/kit/checkbox';
import { Input } from '@dontskb/ui/kit/input';
import { Spinner } from '@dontskb/ui/kit/spinner';
import { CheckCircle2, Package, Search, Upload } from 'lucide-react';
import type { DragEvent, MutableRefObject, RefObject } from 'react';
import type { AgentSkillUrlCandidate, AgentSkillUrlInspection } from './agent-skills-api';
import { formatSkillBytes, MAX_SKILL_MD_BYTES, MAX_SKILL_ZIP_BYTES } from './skill-frontmatter';

function formatSourceTypeBadge(sourceType: AgentSkillUrlInspection['sourceType']): string {
  switch (sourceType) {
    case 'github_repo':
      return 'GitHub 仓库';
    case 'zip_url':
      return 'ZIP 技能包';
    case 'direct_url':
      return 'SKILL.md 直链';
  }
}

export function isCandidateInstallable(
  candidate: AgentSkillUrlCandidate,
  installedPaths: ReadonlySet<string>,
): boolean {
  return !candidate.alreadyInstalled && !candidate.conflictWithBuiltIn && !installedPaths.has(candidate.skillPath);
}

export function SkillImportUrlTab({
  urlInputId,
  url,
  isWorking,
  inspecting,
  inspection,
  installableCandidates,
  selectedPaths,
  selectedSet,
  installedSet,
  composing,
  onUrlChange,
  onInspectUrl,
  onTogglePath,
  onToggleAllInstallable,
}: {
  urlInputId: string;
  url: string;
  isWorking: boolean;
  inspecting: boolean;
  inspection: AgentSkillUrlInspection | null;
  installableCandidates: AgentSkillUrlCandidate[];
  selectedPaths: string[];
  selectedSet: ReadonlySet<string>;
  installedSet: ReadonlySet<string>;
  composing: MutableRefObject<boolean>;
  onUrlChange: (value: string) => void;
  onInspectUrl: () => void;
  onTogglePath: (skillPath: string) => void;
  onToggleAllInstallable: () => void;
}) {
  return (
    <>
      <div className="space-y-1.5">
        <label htmlFor={urlInputId} className="block text-xs font-medium text-kb-fg">
          GitHub 仓库或公开链接
        </label>
        <div className="flex items-center gap-2">
          <Input
            id={urlInputId}
            type="text"
            value={url}
            disabled={isWorking}
            placeholder="cathrynlavery/diagram-design 或 https://github.com/owner/repo"
            className="min-w-0 flex-1"
            onChange={event => onUrlChange(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Enter' && !composing.current && !isImeComposing(event)) {
                event.preventDefault();
                onInspectUrl();
              }
            }}
          />
          <Button
            aria-label={inspecting ? '解析中…' : undefined}
            type="button"
            size="sm"
            variant="secondary"
            busy={inspecting}
            disabled={isWorking || !url.trim()}
            onClick={onInspectUrl}
          >
            <Search aria-hidden className="size-3.5" />
            解析
          </Button>
        </div>
        <p className="m-0 text-[11.5px] leading-relaxed text-kb-fg-faint">
          支持 GitHub 仓库根地址、<code className="font-mono">owner/repo</code> 简写、
          <code className="font-mono">/tree/</code> 或 <code className="font-mono">/blob/</code> 路径、公开{' '}
          <code className="font-mono">.zip</code> 与 <code className="font-mono">SKILL.md</code> 直链，自动扫描{' '}
          <code className="font-mono">skills/*</code> 等目录并保留全部附带文件。
        </p>
      </div>

      {inspecting && (
        <div
          role="status"
          className="flex items-center justify-center gap-2 rounded-kb-tile border-[0.5px] border-kb-hairline bg-kb-well/60 px-4 py-6 text-xs text-kb-ink-2"
        >
          <Spinner />
          正在抓取并扫描仓库中的 SKILL.md 与附带文件…
        </div>
      )}

      {inspection && !inspecting && (
        <div className="space-y-2 rounded-kb-tile border-[0.5px] border-kb-hairline bg-kb-well/45 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <Badge tone="neutral">{formatSourceTypeBadge(inspection.sourceType)}</Badge>
              <span className="font-semibold text-kb-ink">发现 {inspection.skills.length} 个技能</span>
            </div>
            {installableCandidates.length > 1 && (
              <Button type="button" size="sm" variant="ghost" disabled={isWorking} onClick={onToggleAllInstallable}>
                {selectedPaths.length === installableCandidates.length ? '取消全选' : '全选可安装'}
              </Button>
            )}
          </div>

          <ul aria-label="发现的技能列表" className="m-0 max-h-[260px] list-none space-y-2 overflow-y-auto p-0">
            {inspection.skills.map(candidate => {
              const justInstalled = installedSet.has(candidate.skillPath);
              const installable = isCandidateInstallable(candidate, installedSet);
              const checked = selectedSet.has(candidate.skillPath) && installable;
              return (
                <li key={candidate.skillPath || candidate.name}>
                  <label
                    className={`flex items-start gap-2.5 rounded-kb-tile border-[0.5px] px-3.5 py-2.5 transition-colors ${
                      installable
                        ? checked
                          ? 'cursor-pointer border-kb-amber/45 bg-kb-accent-soft/65'
                          : 'cursor-pointer border-kb-hairline bg-kb-reading-surface hover:border-kb-amber/35'
                        : 'cursor-default border-kb-hairline bg-kb-well/70 opacity-75'
                    }`}
                  >
                    <Checkbox
                      className="mt-0.5"
                      checked={checked}
                      disabled={!installable || isWorking}
                      aria-label={`选择技能 ${candidate.name}`}
                      onCheckedChange={() => {
                        if (installable) onTogglePath(candidate.skillPath);
                      }}
                    />
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-xs font-medium text-kb-fg">{candidate.name}</span>
                        {candidate.skillPath && (
                          <span className="truncate rounded bg-kb-subtle px-1.5 py-0.5 font-mono text-[10.5px] text-kb-fg-muted">
                            {candidate.skillPath}
                          </span>
                        )}
                        {justInstalled && (
                          <Badge tone="primary">
                            <CheckCircle2 aria-hidden className="mr-0.5 size-3" />
                            刚安装
                          </Badge>
                        )}
                        {!justInstalled && candidate.alreadyInstalled && <Badge tone="neutral">已安装</Badge>}
                        {!justInstalled && candidate.conflictWithBuiltIn && <Badge tone="danger">与内置重名</Badge>}
                      </div>
                      <p
                        title={candidate.description}
                        className="m-0 line-clamp-2 text-[11.5px] leading-relaxed text-kb-fg-muted"
                      >
                        {candidate.description}
                      </p>
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] tabular-nums text-kb-fg-faint">
                        <span className="inline-flex items-center gap-1">
                          <Package aria-hidden className="size-3" />
                          {candidate.fileCount > 0 ? `${candidate.fileCount} 个附带文件` : '仅 SKILL.md'}
                        </span>
                        <span>{formatSkillBytes(candidate.totalBytes)}</span>
                        {candidate.skippedFileCount > 0 && (
                          <span>已忽略 {candidate.skippedFileCount} 个非文本文件</span>
                        )}
                      </div>
                    </div>
                  </label>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </>
  );
}

export function SkillImportFileTab({
  fileInputRef,
  selectedFile,
  dragging,
  isWorking,
  onPickFile,
  onDragChange,
  onDrop,
}: {
  fileInputRef: RefObject<HTMLInputElement | null>;
  selectedFile: File | null;
  dragging: boolean;
  isWorking: boolean;
  onPickFile: (file: File | undefined) => void;
  onDragChange: (dragging: boolean) => void;
  onDrop: (event: DragEvent<HTMLDivElement>) => void;
}) {
  return (
    <>
      <input
        ref={fileInputRef}
        type="file"
        accept=".md,.markdown,.zip,text/markdown,application/zip"
        aria-label="选择技能文件"
        className="hidden"
        onChange={event => {
          onPickFile(event.target.files?.[0]);
          event.target.value = '';
        }}
      />
      <div
        onDragOver={event => {
          event.preventDefault();
          if (!isWorking) onDragChange(true);
        }}
        onDragLeave={() => onDragChange(false)}
        onDrop={onDrop}
        className={`flex flex-col items-center justify-center gap-2 rounded-kb-tile border border-dashed px-4 py-7 text-center transition-colors ${
          dragging ? 'border-kb-amber bg-kb-accent-soft/60' : 'border-kb-hairline bg-kb-well/55'
        }`}
      >
        <Upload aria-hidden className="size-5 text-kb-amber" />
        {selectedFile ? (
          <div className="space-y-1">
            <p className="m-0 text-xs font-medium text-kb-fg">{selectedFile.name}</p>
            <p className="m-0 text-[11.5px] tabular-nums text-kb-fg-muted">{formatSkillBytes(selectedFile.size)}</p>
          </div>
        ) : (
          <div className="space-y-1">
            <p className="m-0 text-xs font-medium text-kb-fg">拖拽 SKILL.md 或 .zip 到此处</p>
            <p className="m-0 text-[11.5px] text-kb-fg-faint">
              单个 SKILL.md（≤ {formatSkillBytes(MAX_SKILL_MD_BYTES)}），或技能 .zip 压缩包（≤{' '}
              {formatSkillBytes(MAX_SKILL_ZIP_BYTES)}，兼容 GitHub Download ZIP）
            </p>
          </div>
        )}
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={isWorking}
          onClick={() => fileInputRef.current?.click()}
        >
          {selectedFile ? '更换文件' : '选择文件'}
        </Button>
      </div>
    </>
  );
}
