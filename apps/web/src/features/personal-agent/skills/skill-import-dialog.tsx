import { BackendApiError } from '@dontskb/api-client';
import { Badge } from '@dontskb/ui/kit/badge';
import { Button } from '@dontskb/ui/kit/button';
import { Checkbox } from '@dontskb/ui/kit/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@dontskb/ui/kit/dialog';
import { Input } from '@dontskb/ui/kit/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@dontskb/ui/kit/tabs';
import { CheckCircle2, FileUp, FolderGit2, LoaderCircle, Package, Search, Upload } from 'lucide-react';
import { type DragEvent, useEffect, useId, useMemo, useRef, useState } from 'react';
import { isImeComposing } from '@dontskb/editor/browser/ime';
import type {
  AgentSkillDetail,
  AgentSkillsApi,
  AgentSkillUrlCandidate,
  AgentSkillUrlInspection,
} from './agent-skills-api';
import {
  formatSkillBytes,
  MAX_SKILL_MD_BYTES,
  MAX_SKILL_ZIP_BYTES,
  validateSkillImportUrlInput,
} from './skill-frontmatter';

type ImportTab = 'url' | 'file';

function mapImportError(failure: unknown): string {
  if (failure instanceof BackendApiError) {
    if (failure.code === 'operation_conflict') {
      return '已存在同名技能（或与内置技能重名），请先处理重名技能后再导入。';
    }
    if (failure.status === 413 || failure.code === 'payload_too_large') {
      return '仓库、文件或解压内容超过体积上限，请精简后再试。';
    }
    if (failure.code === 'dependency_unavailable') {
      return '暂时无法连接远程仓库，请检查网络或仓库是否公开后重试。';
    }
    if (failure.code === 'invalid_input') {
      return '未能解析到有效的标准 SKILL.md 技能，请确认仓库公开且包含带 name/description 的 SKILL.md。';
    }
    if (failure.desc) return failure.desc;
  }
  return '操作失败，请检查文件格式或链接后重试。';
}

function validateSelectedFile(file: File): string | null {
  const lower = file.name.toLowerCase();
  const isZip = lower.endsWith('.zip');
  const isMd = lower.endsWith('.md') || lower.endsWith('.markdown');
  if (!isZip && !isMd) {
    return '仅支持导入 .md（SKILL.md）或 .zip 压缩包。';
  }
  if (file.size <= 0) {
    return '所选文件为空，无法导入。';
  }
  const maxBytes = isZip ? MAX_SKILL_ZIP_BYTES : MAX_SKILL_MD_BYTES;
  if (file.size > maxBytes) {
    return `文件大小超过上限（${formatSkillBytes(maxBytes)}）。`;
  }
  return null;
}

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

function isCandidateInstallable(candidate: AgentSkillUrlCandidate, installedPaths: ReadonlySet<string>): boolean {
  return !candidate.alreadyInstalled && !candidate.conflictWithBuiltIn && !installedPaths.has(candidate.skillPath);
}

export function SkillImportDialog({
  api,
  onImported,
  onClose,
}: {
  api: AgentSkillsApi;
  onImported: (detail: AgentSkillDetail) => void;
  onClose: () => void;
}) {
  const composing = useRef(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const urlInputId = useId();

  const [tab, setTab] = useState<ImportTab>('url');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);

  const [url, setUrl] = useState('');
  const [inspecting, setInspecting] = useState(false);
  const [inspection, setInspection] = useState<AgentSkillUrlInspection | null>(null);
  const [selectedPaths, setSelectedPaths] = useState<string[]>([]);
  const [justInstalledPaths, setJustInstalledPaths] = useState<string[]>([]);
  const [installProgress, setInstallProgress] = useState<{ current: number; total: number } | null>(null);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);

  useEffect(
    () => () => {
      mountedRef.current = false;
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
    },
    [],
  );

  function beginRequest(): AbortController {
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;
    return controller;
  }

  const installedSet = useMemo(() => new Set(justInstalledPaths), [justInstalledPaths]);
  const selectedSet = useMemo(() => new Set(selectedPaths), [selectedPaths]);
  const installableCandidates = useMemo(
    () => (inspection?.skills ?? []).filter(item => isCandidateInstallable(item, installedSet)),
    [inspection, installedSet],
  );
  const isWorking = busy || inspecting;

  function pickFile(file: File | undefined) {
    if (!file) return;
    const validation = validateSelectedFile(file);
    if (validation) {
      setSelectedFile(null);
      setError(validation);
      return;
    }
    setSelectedFile(file);
    setError(null);
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    if (isWorking) return;
    pickFile(event.dataTransfer?.files?.[0]);
  }

  async function handleInspectUrl() {
    if (isWorking) return;
    const urlErr = validateSkillImportUrlInput(url);
    if (urlErr) {
      setError(urlErr);
      return;
    }
    setInspecting(true);
    setError(null);
    setInspection(null);
    setSelectedPaths([]);
    setJustInstalledPaths([]);
    const controller = beginRequest();
    try {
      const result = await api.inspectUrl(url.trim(), controller.signal);
      if (controller.signal.aborted || !mountedRef.current) return;
      setInspection(result);
      const installable = result.skills.filter(item => !item.alreadyInstalled && !item.conflictWithBuiltIn);
      if (installable.length === 1) {
        setSelectedPaths([installable[0]!.skillPath]);
      }
    } catch (failure) {
      if (controller.signal.aborted || !mountedRef.current) return;
      setError(mapImportError(failure));
    } finally {
      if (abortControllerRef.current === controller) abortControllerRef.current = null;
      if (mountedRef.current && !controller.signal.aborted) setInspecting(false);
    }
  }

  function togglePath(skillPath: string) {
    setSelectedPaths(prev => (prev.includes(skillPath) ? prev.filter(p => p !== skillPath) : [...prev, skillPath]));
    setError(null);
  }

  function toggleAllInstallable() {
    if (selectedPaths.length === installableCandidates.length) {
      setSelectedPaths([]);
    } else {
      setSelectedPaths(installableCandidates.map(item => item.skillPath));
    }
    setError(null);
  }

  async function handleInstallSelectedFromUrl() {
    if (!inspection || isWorking) return;
    const targets = inspection.skills.filter(
      item => selectedSet.has(item.skillPath) && isCandidateInstallable(item, installedSet),
    );
    if (targets.length === 0) {
      setError('请先勾选至少一个可安装的技能。');
      return;
    }

    const controller = beginRequest();
    setBusy(true);
    setError(null);
    setInstallProgress({ current: 0, total: targets.length });
    let lastImported: AgentSkillDetail | null = null;
    const newlyInstalled: string[] = [];
    try {
      for (let i = 0; i < targets.length; i++) {
        if (controller.signal.aborted || !mountedRef.current) return;
        const candidate = targets[i]!;
        setInstallProgress({ current: i + 1, total: targets.length });
        const detail = await api.importUrl(inspection.canonicalUrl, candidate.skillPath, controller.signal);
        if (controller.signal.aborted || !mountedRef.current) return;
        lastImported = detail;
        newlyInstalled.push(candidate.skillPath);
        setJustInstalledPaths(prev => [...prev, candidate.skillPath]);
      }
      if (lastImported) {
        onImported(lastImported);
      }
      onClose();
    } catch (failure) {
      if (controller.signal.aborted || !mountedRef.current) return;
      if (lastImported) {
        onImported(lastImported);
      }
      if (newlyInstalled.length > 0) {
        const installedNow = new Set(newlyInstalled);
        setSelectedPaths(prev => prev.filter(path => !installedNow.has(path)));
      }
      setError(
        newlyInstalled.length > 0
          ? `已安装 ${newlyInstalled.length} 个技能，其余安装失败：${mapImportError(failure)}`
          : mapImportError(failure),
      );
    } finally {
      if (abortControllerRef.current === controller) abortControllerRef.current = null;
      if (mountedRef.current) {
        setBusy(false);
        setInstallProgress(null);
      }
    }
  }

  async function handleSubmitFile() {
    if (isWorking) return;
    if (!selectedFile) {
      setError('请先选择一个 .md 或 .zip 文件。');
      return;
    }
    const validation = validateSelectedFile(selectedFile);
    if (validation) {
      setError(validation);
      return;
    }
    const controller = beginRequest();
    setBusy(true);
    setError(null);
    try {
      const imported = await api.importFile(selectedFile, controller.signal);
      if (controller.signal.aborted || !mountedRef.current) return;
      onImported(imported);
      onClose();
    } catch (failure) {
      if (controller.signal.aborted || !mountedRef.current) return;
      setError(mapImportError(failure));
    } finally {
      if (abortControllerRef.current === controller) abortControllerRef.current = null;
      if (mountedRef.current && !controller.signal.aborted) setBusy(false);
    }
  }

  function handlePrimaryAction() {
    if (tab === 'file') {
      void handleSubmitFile();
      return;
    }
    if (!inspection) {
      void handleInspectUrl();
      return;
    }
    void handleInstallSelectedFromUrl();
  }

  const primaryLabel =
    tab === 'file'
      ? busy
        ? '正在导入…'
        : '导入技能'
      : inspecting
        ? '正在解析仓库…'
        : !inspection
          ? '解析技能'
          : busy
            ? installProgress && installProgress.total > 1
              ? `正在安装 (${installProgress.current}/${installProgress.total})…`
              : '正在安装…'
            : selectedPaths.length > 1
              ? `安装已选 (${selectedPaths.length})`
              : '安装技能';

  const primaryDisabled =
    isWorking ||
    (tab === 'file'
      ? !selectedFile
      : !inspection
        ? !url.trim()
        : selectedPaths.length === 0 || installableCandidates.length === 0);

  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open && !isWorking) onClose();
      }}
    >
      <DialogContent
        size="md"
        aria-describedby={undefined}
        onEscapeKeyDown={event => {
          if (composing.current || isImeComposing(event) || isWorking) event.preventDefault();
        }}
        onCompositionStartCapture={() => {
          composing.current = true;
        }}
        onCompositionEndCapture={() => {
          composing.current = false;
        }}
      >
        <DialogHeader>
          <DialogTitle>导入技能</DialogTitle>
          <DialogDescription>
            支持直接粘贴 GitHub 仓库链接一键安装完整技能包（含附带参考文件与脚本），也可上传本地文件。
          </DialogDescription>
        </DialogHeader>

        <Tabs
          value={tab}
          onValueChange={next => {
            setTab(next as ImportTab);
            setError(null);
          }}
        >
          <TabsList variant="underline">
            <TabsTrigger value="url">
              <FolderGit2 aria-hidden className="size-3.5" />
              GitHub / 链接导入
            </TabsTrigger>
            <TabsTrigger value="file">
              <FileUp aria-hidden className="size-3.5" />
              上传文件
            </TabsTrigger>
          </TabsList>

          <TabsContent value="url" className="mt-3 space-y-3">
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
                  onChange={event => {
                    setUrl(event.target.value);
                    setError(null);
                    if (inspection) {
                      setInspection(null);
                      setSelectedPaths([]);
                      setJustInstalledPaths([]);
                    }
                  }}
                  onKeyDown={event => {
                    if (event.key === 'Enter' && !composing.current && !isImeComposing(event)) {
                      event.preventDefault();
                      void handleInspectUrl();
                    }
                  }}
                />
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  busy={inspecting}
                  disabled={isWorking || !url.trim()}
                  onClick={() => void handleInspectUrl()}
                >
                  {!inspecting && <Search aria-hidden className="size-3.5" />}
                  {inspecting ? '解析中…' : '解析'}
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
                className="flex items-center justify-center gap-2 rounded-kb-card border border-kb-line bg-kb-subtle px-4 py-6 text-xs text-kb-fg-muted"
              >
                <LoaderCircle aria-hidden className="size-4 animate-spin motion-reduce:animate-none text-kb-primary" />
                正在抓取并扫描仓库中的 SKILL.md 与附带文件…
              </div>
            )}

            {inspection && !inspecting && (
              <div className="space-y-2 rounded-kb-card border border-kb-line bg-kb-subtle/50 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <Badge tone="neutral">{formatSourceTypeBadge(inspection.sourceType)}</Badge>
                    <span className="font-medium text-kb-fg">发现 {inspection.skills.length} 个技能</span>
                  </div>
                  {installableCandidates.length > 1 && (
                    <Button type="button" size="sm" variant="ghost" disabled={isWorking} onClick={toggleAllInstallable}>
                      {selectedPaths.length === installableCandidates.length ? '取消全选' : '全选可安装'}
                    </Button>
                  )}
                </div>

                <ul aria-label="发现的技能列表" className="m-0 max-h-[260px] list-none space-y-1.5 overflow-y-auto p-0">
                  {inspection.skills.map(candidate => {
                    const justInstalled = installedSet.has(candidate.skillPath);
                    const installable = isCandidateInstallable(candidate, installedSet);
                    const checked = selectedSet.has(candidate.skillPath) && installable;
                    return (
                      <li key={candidate.skillPath || candidate.name}>
                        <label
                          className={`flex items-start gap-2.5 rounded-kb-control border px-3 py-2.5 transition-colors ${
                            installable
                              ? checked
                                ? 'cursor-pointer border-kb-primary/45 bg-kb-tint/55'
                                : 'cursor-pointer border-kb-line bg-kb-surface hover:border-kb-control'
                              : 'cursor-default border-kb-line/70 bg-kb-subtle/70 opacity-75'
                          }`}
                        >
                          <Checkbox
                            className="mt-0.5"
                            checked={checked}
                            disabled={!installable || isWorking}
                            aria-label={`选择技能 ${candidate.name}`}
                            onCheckedChange={() => {
                              if (installable) togglePath(candidate.skillPath);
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
                              {!justInstalled && candidate.conflictWithBuiltIn && (
                                <Badge tone="danger">与内置重名</Badge>
                              )}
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
          </TabsContent>

          <TabsContent value="file" className="mt-3 space-y-3">
            <input
              ref={fileInputRef}
              type="file"
              accept=".md,.markdown,.zip,text/markdown,application/zip"
              aria-label="选择技能文件"
              className="hidden"
              onChange={event => {
                pickFile(event.target.files?.[0]);
                event.target.value = '';
              }}
            />
            <div
              onDragOver={event => {
                event.preventDefault();
                if (!isWorking) setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={handleDrop}
              className={`flex flex-col items-center justify-center gap-2 rounded-kb-card border border-dashed px-4 py-7 text-center transition-colors ${
                dragging ? 'border-kb-primary bg-kb-tint' : 'border-kb-control bg-kb-subtle'
              }`}
            >
              <Upload aria-hidden className="size-5 text-kb-primary" />
              {selectedFile ? (
                <div className="space-y-1">
                  <p className="m-0 text-xs font-medium text-kb-fg">{selectedFile.name}</p>
                  <p className="m-0 text-[11.5px] tabular-nums text-kb-fg-muted">
                    {formatSkillBytes(selectedFile.size)}
                  </p>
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
          </TabsContent>
        </Tabs>

        {error && (
          <p role="alert" className="m-0 rounded-kb-control bg-kb-danger-tint px-3 py-2 text-xs text-kb-danger">
            {error}
          </p>
        )}

        <DialogFooter>
          <Button variant="ghost" disabled={isWorking} onClick={onClose}>
            取消
          </Button>
          <Button variant="primary" busy={isWorking} disabled={primaryDisabled} onClick={handlePrimaryAction}>
            {primaryLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
