import { BackendApiError, UPSTREAM_TIMEOUT_MESSAGE } from '@dontskb/api-client';
import { isImeComposing } from '@dontskb/editor/browser/ime';
import { Button } from '@dontskb/ui/kit/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@dontskb/ui/kit/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@dontskb/ui/kit/tabs';
import { FileUp, FolderGit2 } from 'lucide-react';
import { type DragEvent, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { AgentSkillDetail, AgentSkillsApi, AgentSkillUrlInspection } from './agent-skills-api';
import {
  formatSkillBytes,
  MAX_SKILL_MD_BYTES,
  MAX_SKILL_ZIP_BYTES,
  validateSkillImportUrlInput,
} from './skill-frontmatter';
import { isCandidateInstallable, SkillImportFileTab, SkillImportUrlTab } from './skill-import-tabs';

type ImportTab = 'url' | 'file';

function mapImportError(failure: unknown): string {
  if (failure instanceof BackendApiError) {
    if (failure.code === 'upstream_timeout' || failure.status === 504 || failure.status === 524) {
      return UPSTREAM_TIMEOUT_MESSAGE;
    }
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
      ? '导入技能'
      : !inspection
        ? '解析技能'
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
            <SkillImportUrlTab
              urlInputId={urlInputId}
              url={url}
              isWorking={isWorking}
              inspecting={inspecting}
              inspection={inspection}
              installableCandidates={installableCandidates}
              selectedPaths={selectedPaths}
              selectedSet={selectedSet}
              installedSet={installedSet}
              composing={composing}
              onUrlChange={nextValue => {
                setUrl(nextValue);
                setError(null);
                if (inspection) {
                  setInspection(null);
                  setSelectedPaths([]);
                  setJustInstalledPaths([]);
                }
              }}
              onInspectUrl={() => void handleInspectUrl()}
              onTogglePath={togglePath}
              onToggleAllInstallable={toggleAllInstallable}
            />
          </TabsContent>

          <TabsContent value="file" className="mt-3 space-y-3">
            <SkillImportFileTab
              fileInputRef={fileInputRef}
              selectedFile={selectedFile}
              dragging={dragging}
              isWorking={isWorking}
              onPickFile={pickFile}
              onDragChange={setDragging}
              onDrop={handleDrop}
            />
          </TabsContent>
        </Tabs>

        {error && (
          <p role="alert" className="m-0 rounded-kb-tile bg-kb-danger-tint px-3.5 py-2.5 text-xs text-kb-danger">
            {error}
          </p>
        )}

        {installProgress && installProgress.total > 1 && (
          <p role="status" className="m-0 text-xs text-kb-fg-muted">
            正在安装 {installProgress.current} / {installProgress.total}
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
