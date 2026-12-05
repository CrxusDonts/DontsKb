import { BackendApiError } from '@dontskb/api-client';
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
import type { AgentSkillDetail, AgentSkillFileInput, AgentSkillsApi } from './agent-skills-api';
import { type EditableFile, type EditorMode, SkillContentTab, SkillFilesTab } from './skill-editor-tabs';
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

function mapSaveError(failure: unknown): { message: string; conflict: boolean } {
  if (failure instanceof BackendApiError) {
    if (failure.code === 'revision_conflict') {
      return { message: '技能已被其他窗口更新，请重新载入最新版本后再保存。', conflict: true };
    }
    if (failure.code === 'operation_conflict') {
      return { message: '已存在同名技能或与内置技能重名，请更换名称。', conflict: false };
    }
    if (failure.status === 413 || failure.code === 'payload_too_large') {
      return { message: '技能内容或附带文件超过体积上限，请精简后再试。', conflict: false };
    }
    if (failure.desc) return { message: failure.desc, conflict: false };
  }
  return { message: '保存失败，请检查内容后重试。', conflict: false };
}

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
  const [loading, setLoading] = useState(!isCreate);
  const [loadFailed, setLoadFailed] = useState(false);
  const [reloadSeq, setReloadSeq] = useState(0);

  const [activeTab, setActiveTab] = useState<EditorTab>('content');
  const [mode, setMode] = useState<EditorMode>('form');

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [body, setBody] = useState('# 使用说明\n\n描述执行步骤、注意事项与期望输出格式。\n');
  const [extraFrontmatter, setExtraFrontmatter] = useState('');
  const [rawMd, setRawMd] = useState(DEFAULT_NEW_SKILL_MD);

  const [files, setFiles] = useState<EditableFile[]>([]);
  const [selectedFilePath, setSelectedFilePath] = useState<string | null>(null);
  const [fileFilter, setFileFilter] = useState('');
  const [newFilePath, setNewFilePath] = useState('');
  const [filePathError, setFilePathError] = useState<string | null>(null);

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
      setLoading(false);
      setLoadFailed(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setLoadFailed(false);
    setError(null);
    setRevisionConflict(false);
    void api
      .get(skillId, controller.signal)
      .then(loaded => {
        if (controller.signal.aborted) return;
        setDetail(loaded);
        const parsed = parseSkillMd(loaded.skillMd);
        setName(parsed.name || loaded.name);
        setDescription(parsed.description || loaded.description);
        setBody(parsed.body);
        setExtraFrontmatter(parsed.extraFrontmatter);
        setRawMd(loaded.skillMd);
        const loadedFiles = loaded.files.map(file => ({ path: file.path, content: file.content }));
        setFiles(loadedFiles);
        setSelectedFilePath(loadedFiles[0]?.path ?? null);
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoadFailed(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [api, skillId, reloadSeq]);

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
  const filesBytes = files.reduce((sum, file) => sum + utf8ByteLength(file.content), 0);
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
    if (files.length > MAX_SKILL_FILES) {
      return `附带文件数量不能超过 ${MAX_SKILL_FILES} 个。`;
    }
    for (const file of files) {
      if (utf8ByteLength(file.content) > MAX_SKILL_FILE_BYTES) {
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
    if (files.length >= MAX_SKILL_FILES) {
      setFilePathError(`最多附带 ${MAX_SKILL_FILES} 个文件。`);
      return;
    }
    const trimmed = newFilePath.trim();
    const pathErr = validateSkillFilePath(
      trimmed,
      files.map(item => item.path),
    );
    if (pathErr) {
      setFilePathError(pathErr);
      return;
    }
    const nextFile: EditableFile = { path: trimmed, content: '' };
    setFiles(prev => [...prev, nextFile]);
    setSelectedFilePath(trimmed);
    setNewFilePath('');
    setFilePathError(null);
  }

  function handleRemoveFile(path: string) {
    if (effectiveReadOnly || busy) return;
    setFiles(prev => {
      const next = prev.filter(item => item.path !== path);
      if (selectedFilePath === path) {
        setSelectedFilePath(next[0]?.path ?? null);
      }
      return next;
    });
  }

  function handleUpdateFileContent(path: string, content: string) {
    setFiles(prev => prev.map(item => (item.path === path ? { ...item, content } : item)));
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
    const fileInputs: AgentSkillFileInput[] = files.map(item => ({ path: item.path, content: item.content }));
    try {
      const saved = isCreate
        ? await api.create({ skillMd: currentSkillMd, files: fileInputs, enabled: true })
        : await api.update(skillId, {
            baseRevision: detail!.revision,
            skillMd: currentSkillMd,
            files: fileInputs,
            enabled: detail!.enabled,
          });
      onSaved?.(saved);
      onClose();
    } catch (failure) {
      const mapped = mapSaveError(failure);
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

  const filteredFiles = useMemo(() => {
    const keyword = fileFilter.trim().toLowerCase();
    if (!keyword) return files;
    return files.filter(item => item.path.toLowerCase().includes(keyword));
  }, [files, fileFilter]);

  const selectedFile =
    filteredFiles.find(item => item.path === selectedFilePath) ??
    files.find(item => item.path === selectedFilePath) ??
    filteredFiles[0] ??
    files[0] ??
    null;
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
        ) : loadFailed ? (
          <div role="alert" className="flex flex-col items-center justify-center gap-3 py-10 text-center">
            <p className="m-0 text-sm text-kb-danger">未能读取技能详情，请重试。</p>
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
                  {(!effectiveReadOnly || files.length > 0) && (
                    <TabsTrigger value="files">附带文件{files.length > 0 ? ` (${files.length})` : ''}</TabsTrigger>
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
                  files={files}
                  filteredFiles={filteredFiles}
                  selectedFile={selectedFile}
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
