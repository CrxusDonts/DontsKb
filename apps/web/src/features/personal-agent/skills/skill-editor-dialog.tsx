import { isImeComposing } from '@dontskb/editor/browser/ime';
import { Badge } from '@dontskb/ui/kit/badge';
import { Button } from '@dontskb/ui/kit/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@dontskb/ui/kit/dialog';
import { Segmented } from '@dontskb/ui/kit/segmented';
import { Spinner } from '@dontskb/ui/kit/spinner';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@dontskb/ui/kit/tabs';
import { Tooltip, TooltipProvider } from '@dontskb/ui/kit/tooltip';
import { Check, Copy, ExternalLink } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { AgentSkillDetail, AgentSkillsApi } from './agent-skills-api';
import {
  addSkillDraftFile,
  buildCreateSkillFiles,
  buildSkillFilePatch,
  cacheLoadedSkillFile,
  computeSkillFilesBytes,
  createInitialFilesDraft,
  getSkillFileDraftContent,
  getVisibleSkillFiles,
  mapSkillDetailLoadError,
  mapSkillFileLoadError,
  mapSkillSaveError,
  needsLazySkillFileFetch,
  removeSkillDraftFile,
  type SkillFilesDraftState,
  updateSkillDraftFileContent,
} from './skill-editor-files-state';
import { type EditorMode, SkillContentTab, SkillFilesTab } from './skill-editor-tabs';
import {
  composeSkillMd,
  DEFAULT_NEW_SKILL_MD,
  formatSkillBytes,
  formatSkillSourceLabel,
  MAX_SKILL_FILE_BYTES,
  MAX_SKILL_FILES,
  MAX_SKILL_MD_BYTES,
  MAX_SKILL_TOTAL_BYTES,
  parseSkillMd,
  utf8ByteLength,
  validateSkillDescription,
  validateSkillFilePath,
  validateSkillName,
} from './skill-frontmatter';

type EditorTab = 'content' | 'files';

type FileFetchState =
  | { status: 'idle'; path: null }
  | { status: 'loading'; path: string }
  | { status: 'error'; path: string; message: string };

export function SkillEditorDialog({
  api,
  skillId,
  initialName,
  readOnly = false,
  onSaved,
  onClose,
}: {
  api: AgentSkillsApi;
  skillId?: string | null | undefined;
  initialName?: string | undefined;
  readOnly?: boolean | undefined;
  onSaved?: ((detail: AgentSkillDetail) => void) | undefined;
  onClose: () => void;
}) {
  const isCreate = !skillId;
  const composing = useRef(false);
  const nameId = useId();
  const descId = useId();
  const bodyId = useId();
  const rawId = useId();
  const newPathId = useId();

  const [detail, setDetail] = useState<AgentSkillDetail | null>(null);
  const [detailVersion, setDetailVersion] = useState(0);
  const [loading, setLoading] = useState(!isCreate);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadSeq, setReloadSeq] = useState(0);

  const [activeTab, setActiveTab] = useState<EditorTab>('content');
  const [mode, setMode] = useState<EditorMode>('form');

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [body, setBody] = useState('# 使用说明\n\n描述执行步骤、注意事项与期望输出格式。\n');
  const [extraFrontmatter, setExtraFrontmatter] = useState('');
  const [rawMd, setRawMd] = useState(DEFAULT_NEW_SKILL_MD);

  const [filesDraft, setFilesDraft] = useState<SkillFilesDraftState>(() => createInitialFilesDraft());
  const [selectedFilePath, setSelectedFilePath] = useState<string | null>(null);
  const [fileFilter, setFileFilter] = useState('');
  const [newFilePath, setNewFilePath] = useState('');
  const [filePathError, setFilePathError] = useState<string | null>(null);
  const [fileFetchState, setFileFetchState] = useState<FileFetchState>({ status: 'idle', path: null });
  const [fileRetrySeq, setFileRetrySeq] = useState(0);
  const fileFetchTokenRef = useRef(0);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [revisionConflict, setRevisionConflict] = useState(false);
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);

  useEffect(
    () => () => {
      mountedRef.current = false;
      if (copyTimerRef.current !== null) {
        clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
    },
    [],
  );

  const effectiveReadOnly = readOnly || Boolean(detail?.builtin);

  useEffect(() => {
    if (!skillId) {
      setDetail(null);
      setFilesDraft(createInitialFilesDraft());
      setSelectedFilePath(null);
      setFileFetchState({ status: 'idle', path: null });
      setLoading(false);
      setLoadError(null);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setLoadError(null);
    setError(null);
    setRevisionConflict(false);
    void api
      .get(skillId, controller.signal)
      .then(loaded => {
        if (controller.signal.aborted) return;
        fileFetchTokenRef.current += 1;
        setDetail(loaded);
        const parsed = parseSkillMd(loaded.skillMd);
        setName(parsed.name || loaded.name);
        setDescription(parsed.description || loaded.description);
        setBody(parsed.body);
        setExtraFrontmatter(parsed.extraFrontmatter);
        setRawMd(loaded.skillMd);
        setFilesDraft(createInitialFilesDraft(loaded.files));
        setSelectedFilePath(loaded.files[0]?.path ?? null);
        setFileFetchState({ status: 'idle', path: null });
        setDetailVersion(v => v + 1);
      })
      .catch(failure => {
        if (!controller.signal.aborted) setLoadError(mapSkillDetailLoadError(failure));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [api, skillId, reloadSeq]);

  const visibleFiles = useMemo(() => getVisibleSkillFiles(filesDraft), [filesDraft]);
  const filteredFiles = useMemo(() => {
    const keyword = fileFilter.trim().toLowerCase();
    if (!keyword) return visibleFiles;
    return visibleFiles.filter(item => item.path.toLowerCase().includes(keyword));
  }, [visibleFiles, fileFilter]);

  const selectedFile =
    filteredFiles.find(item => item.path === selectedFilePath) ??
    visibleFiles.find(item => item.path === selectedFilePath) ??
    filteredFiles[0] ??
    visibleFiles[0] ??
    null;
  const activeFilePath = selectedFile?.path ?? null;
  const selectedFileContent = getSkillFileDraftContent(filesDraft, activeFilePath);
  const selectedFileError =
    activeFilePath !== null && fileFetchState.status === 'error' && fileFetchState.path === activeFilePath
      ? fileFetchState.message
      : null;
  const selectedFileLoading =
    activeTab === 'files' && activeFilePath !== null && selectedFileContent === null && selectedFileError === null;
  const shouldFetchSelectedFile =
    activeTab === 'files' &&
    Boolean(skillId) &&
    detail !== null &&
    needsLazySkillFileFetch(filesDraft, activeFilePath);

  useEffect(() => {
    if (!shouldFetchSelectedFile || !skillId || !activeFilePath) {
      setFileFetchState(prev => (prev.status === 'idle' ? prev : { status: 'idle', path: null }));
      return;
    }
    const controller = new AbortController();
    const requestToken = ++fileFetchTokenRef.current;
    const targetPath = activeFilePath;
    setFileFetchState({ status: 'loading', path: targetPath });

    void api
      .getFile(skillId, targetPath, controller.signal)
      .then(file => {
        if (controller.signal.aborted || fileFetchTokenRef.current !== requestToken) return;
        setFilesDraft(prev => cacheLoadedSkillFile(prev, targetPath, file.content));
        setFileFetchState({ status: 'idle', path: null });
      })
      .catch(failure => {
        if (controller.signal.aborted || fileFetchTokenRef.current !== requestToken) return;
        setFileFetchState({ status: 'error', path: targetPath, message: mapSkillFileLoadError(failure) });
      });

    return () => {
      fileFetchTokenRef.current += 1;
      controller.abort();
    };
  }, [api, skillId, detailVersion, activeFilePath, shouldFetchSelectedFile, fileRetrySeq]);

  function switchMode(next: EditorMode) {
    if (next === mode) return;
    if (next === 'raw') {
      setRawMd(composeSkillMd({ name, description, body, extraFrontmatter }));
    } else {
      const parsed = parseSkillMd(rawMd);
      setName(parsed.name);
      setDescription(parsed.description);
      setBody(parsed.body);
      setExtraFrontmatter(parsed.extraFrontmatter);
    }
    setError(null);
    setMode(next);
  }

  const currentSkillMd = mode === 'raw' ? rawMd : composeSkillMd({ name, description, body, extraFrontmatter });
  const skillMdBytes = utf8ByteLength(currentSkillMd);
  const filesBytes = useMemo(() => computeSkillFilesBytes(filesDraft), [filesDraft]);
  const totalBytes = skillMdBytes + filesBytes;

  function validateBeforeSave(): string | null {
    const parsed = mode === 'raw' ? parseSkillMd(rawMd) : { name, description, hasFrontmatter: true };
    if (mode === 'raw' && !parsed.hasFrontmatter) {
      return 'SKILL.md 缺少有效的 YAML frontmatter（需包含 --- 包裹的 name 与 description）。';
    }
    const nameErr = validateSkillName(parsed.name);
    if (nameErr) return nameErr;
    const descErr = validateSkillDescription(parsed.description);
    if (descErr) return descErr;
    if (skillMdBytes > MAX_SKILL_MD_BYTES) {
      return `SKILL.md 体积超过 ${formatSkillBytes(MAX_SKILL_MD_BYTES)} 上限。`;
    }
    if (visibleFiles.length > MAX_SKILL_FILES) {
      return `附带文件数量不能超过 ${MAX_SKILL_FILES} 个。`;
    }
    for (const file of visibleFiles) {
      if (file.size > MAX_SKILL_FILE_BYTES) {
        return `附带文件「${file.path}」超过 ${formatSkillBytes(MAX_SKILL_FILE_BYTES)} 上限。`;
      }
    }
    if (totalBytes > MAX_SKILL_TOTAL_BYTES) {
      return `技能总大小超过 ${formatSkillBytes(MAX_SKILL_TOTAL_BYTES)} 上限。`;
    }
    return null;
  }

  function handleAddFile() {
    if (effectiveReadOnly || busy) return;
    if (visibleFiles.length >= MAX_SKILL_FILES) {
      setFilePathError(`最多附带 ${MAX_SKILL_FILES} 个文件。`);
      return;
    }
    const trimmed = newFilePath.trim();
    const pathErr = validateSkillFilePath(
      trimmed,
      visibleFiles.map(item => item.path),
    );
    if (pathErr) {
      setFilePathError(pathErr);
      return;
    }
    setFilesDraft(prev => addSkillDraftFile(prev, trimmed));
    setSelectedFilePath(trimmed);
    setNewFilePath('');
    setFilePathError(null);
    setError(null);
  }

  function handleRemoveFile(path: string) {
    if (effectiveReadOnly || busy) return;
    const nextDraft = removeSkillDraftFile(filesDraft, path);
    setFilesDraft(nextDraft);
    if (selectedFilePath === path) {
      setSelectedFilePath(getVisibleSkillFiles(nextDraft)[0]?.path ?? null);
    }
    setError(null);
  }

  function handleUpdateFileContent(path: string, content: string) {
    setFilesDraft(prev => updateSkillDraftFileContent(prev, path, content));
    setError(null);
  }

  async function handleSave() {
    if (effectiveReadOnly || busy) return;
    const validationError = validateBeforeSave();
    if (validationError) {
      setError(validationError);
      return;
    }
    setBusy(true);
    setError(null);
    setRevisionConflict(false);
    try {
      const saved = isCreate
        ? await api.create({
            skillMd: currentSkillMd,
            files: buildCreateSkillFiles(filesDraft),
            enabled: true,
          })
        : await api.update(skillId, {
            baseRevision: detail!.revision,
            skillMd: currentSkillMd,
            enabled: detail!.enabled,
            ...buildSkillFilePatch(filesDraft),
          });
      onSaved?.(saved);
      onClose();
    } catch (failure) {
      const mapped = mapSkillSaveError(failure);
      setError(mapped.message);
      setRevisionConflict(mapped.conflict);
    } finally {
      setBusy(false);
    }
  }

  async function handleCopySkillMd() {
    try {
      await navigator.clipboard?.writeText(detail?.skillMd ?? currentSkillMd);
      if (!mountedRef.current) return;
      if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
      setCopied(true);
      copyTimerRef.current = setTimeout(() => {
        copyTimerRef.current = null;
        if (mountedRef.current) setCopied(false);
      }, 1800);
    } catch {
      /* Clipboard unavailable */
    }
  }

  const dialogTitle = isCreate
    ? '新建技能'
    : effectiveReadOnly
      ? detail?.name || initialName || '查看技能'
      : `编辑技能 · ${detail?.name || initialName || ''}`;

  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent
        size="lg"
        aria-describedby={undefined}
        onEscapeKeyDown={event => {
          if (composing.current || isImeComposing(event) || busy) event.preventDefault();
        }}
        onCompositionStartCapture={() => {
          composing.current = true;
        }}
        onCompositionEndCapture={() => {
          composing.current = false;
        }}
      >
        <DialogHeader>
          <div className="flex flex-wrap items-center gap-2">
            <DialogTitle>{dialogTitle}</DialogTitle>
            {detail && (
              <Badge tone={detail.builtin ? 'primary' : 'neutral'}>{formatSkillSourceLabel(detail.sourceKind)}</Badge>
            )}
            {detail?.sourceRef && /^https:\/\//i.test(detail.sourceRef) && (
              <a
                href={detail.sourceRef}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex max-w-[260px] items-center gap-1 truncate text-[11.5px] text-kb-fg-muted no-underline hover:text-kb-primary"
                title={detail.sourceRef}
              >
                <span className="truncate font-mono">{detail.sourceRef.replace(/^https:\/\//i, '')}</span>
                <ExternalLink aria-hidden className="size-3 shrink-0" />
              </a>
            )}
          </div>
          {effectiveReadOnly && detail?.description && <DialogDescription>{detail.description}</DialogDescription>}
          {!effectiveReadOnly && (
            <DialogDescription>
              使用标准 SKILL.md 格式编写技能，启用后将在普通对话与沙箱任务中自动可用。
            </DialogDescription>
          )}
        </DialogHeader>

        {loading ? (
          <div role="status" className="flex min-h-48 items-center justify-center gap-2 text-xs text-kb-fg-muted">
            <Spinner />
            正在读取技能内容…
          </div>
        ) : loadError ? (
          <div role="alert" className="flex flex-col items-center justify-center gap-3 py-10 text-center">
            <p className="m-0 text-sm text-kb-danger">{loadError}</p>
            <Button size="sm" variant="secondary" onClick={() => setReloadSeq(v => v + 1)}>
              重新读取
            </Button>
          </div>
        ) : (
          <TooltipProvider>
            <Tabs value={activeTab} onValueChange={value => setActiveTab(value as EditorTab)}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <TabsList variant="underline">
                  <TabsTrigger value="content">{effectiveReadOnly ? 'SKILL.md' : '技能内容'}</TabsTrigger>
                  {(!effectiveReadOnly || visibleFiles.length > 0) && (
                    <TabsTrigger value="files">
                      附带文件{visibleFiles.length > 0 ? ` (${visibleFiles.length})` : ''}
                    </TabsTrigger>
                  )}
                </TabsList>

                {!effectiveReadOnly && activeTab === 'content' && (
                  <Segmented
                    size="sm"
                    aria-label="编辑模式"
                    value={mode}
                    onValueChange={switchMode}
                    options={[
                      { value: 'form', label: '表单模式' },
                      { value: 'raw', label: '原始 SKILL.md' },
                    ]}
                  />
                )}

                {effectiveReadOnly && activeTab === 'content' && (
                  <Tooltip content={copied ? '已复制' : '复制 SKILL.md'}>
                    <Button size="sm" variant="ghost" onClick={() => void handleCopySkillMd()}>
                      {copied ? <Check aria-hidden className="size-3.5" /> : <Copy aria-hidden className="size-3.5" />}
                      {copied ? '已复制' : '复制'}
                    </Button>
                  </Tooltip>
                )}
              </div>

              <TabsContent value="content" className="mt-3 space-y-3">
                <SkillContentTab
                  effectiveReadOnly={effectiveReadOnly}
                  mode={mode}
                  busy={busy}
                  readOnlySkillMd={detail?.skillMd ?? ''}
                  name={name}
                  description={description}
                  body={body}
                  rawMd={rawMd}
                  skillMdBytes={skillMdBytes}
                  nameId={nameId}
                  descId={descId}
                  bodyId={bodyId}
                  rawId={rawId}
                  onNameChange={value => {
                    setName(value);
                    setError(null);
                  }}
                  onDescriptionChange={value => {
                    setDescription(value);
                    setError(null);
                  }}
                  onBodyChange={value => {
                    setBody(value);
                    setError(null);
                  }}
                  onRawMdChange={value => {
                    setRawMd(value);
                    setError(null);
                  }}
                />
              </TabsContent>

              <TabsContent value="files" className="mt-3 space-y-3">
                <SkillFilesTab
                  effectiveReadOnly={effectiveReadOnly}
                  busy={busy}
                  composing={composing}
                  newPathId={newPathId}
                  newFilePath={newFilePath}
                  filePathError={filePathError}
                  files={visibleFiles}
                  filteredFiles={filteredFiles}
                  selectedFile={selectedFile}
                  selectedFileContent={selectedFileContent}
                  selectedFileLoading={selectedFileLoading}
                  selectedFileError={selectedFileError}
                  fileFilter={fileFilter}
                  totalBytes={totalBytes}
                  onNewFilePathChange={value => {
                    setNewFilePath(value);
                    setFilePathError(null);
                  }}
                  onAddFile={handleAddFile}
                  onFileFilterChange={setFileFilter}
                  onSelectFile={setSelectedFilePath}
                  onRemoveFile={handleRemoveFile}
                  onRetryLoadFile={() => setFileRetrySeq(v => v + 1)}
                  onUpdateFileContent={handleUpdateFileContent}
                />
              </TabsContent>
            </Tabs>

            {error && (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-2 rounded-kb-tile bg-kb-danger-tint px-3.5 py-2.5 text-xs text-kb-danger"
              >
                <span>{error}</span>
                {revisionConflict && (
                  <Button size="sm" variant="secondary" disabled={busy} onClick={() => setReloadSeq(v => v + 1)}>
                    载入最新
                  </Button>
                )}
              </div>
            )}

            <DialogFooter>
              {effectiveReadOnly ? (
                <Button variant="secondary" onClick={onClose}>
                  关闭
                </Button>
              ) : (
                <>
                  <Button variant="ghost" disabled={busy} onClick={onClose}>
                    取消
                  </Button>
                  <Button
                    variant="primary"
                    busy={busy}
                    aria-label={busy ? '正在保存…' : undefined}
                    onClick={() => void handleSave()}
                  >
                    {isCreate ? '创建技能' : '保存修改'}
                  </Button>
                </>
              )}
            </DialogFooter>
          </TooltipProvider>
        )}
      </DialogContent>
    </Dialog>
  );
}
