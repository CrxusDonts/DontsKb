import { BackendApiError } from '@dontskb/api-client';
import { isImeComposing } from '@dontskb/editor/browser/ime';
import { Badge } from '@dontskb/ui/kit/badge';
import { Button, IconButton } from '@dontskb/ui/kit/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@dontskb/ui/kit/dialog';
import { Input } from '@dontskb/ui/kit/input';
import { Segmented } from '@dontskb/ui/kit/segmented';
import { Spinner } from '@dontskb/ui/kit/spinner';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@dontskb/ui/kit/tabs';
import { Textarea } from '@dontskb/ui/kit/textarea';
import { Tooltip, TooltipProvider } from '@dontskb/ui/kit/tooltip';
import { Check, Copy, ExternalLink, FileCode2, Plus, Trash2 } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { AgentSkillDetail, AgentSkillFileInput, AgentSkillsApi } from './agent-skills-api';
import {
  composeSkillMd,
  DEFAULT_NEW_SKILL_MD,
  formatSkillBytes,
  formatSkillSourceLabel,
  MAX_SKILL_DESCRIPTION_LENGTH,
  MAX_SKILL_FILE_BYTES,
  MAX_SKILL_FILES,
  MAX_SKILL_MD_BYTES,
  MAX_SKILL_NAME_LENGTH,
  MAX_SKILL_TOTAL_BYTES,
  parseSkillMd,
  utf8ByteLength,
  validateSkillDescription,
  validateSkillFilePath,
  validateSkillName,
} from './skill-frontmatter';

type EditorMode = 'form' | 'raw';
type EditorTab = 'content' | 'files';

interface EditableFile {
  path: string;
  content: string;
}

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
                {effectiveReadOnly ? (
                  <pre className="kb-reading-sheet m-0 max-h-[52dvh] overflow-auto whitespace-pre-wrap break-words rounded-kb-tile p-4 font-mono text-xs leading-6 text-kb-ink">
                    {detail?.skillMd ?? ''}
                  </pre>
                ) : mode === 'form' ? (
                  <div className="space-y-3">
                    <div className="space-y-1">
                      <label htmlFor={nameId} className="block text-xs font-medium text-kb-fg">
                        技能名称
                      </label>
                      <Input
                        id={nameId}
                        value={name}
                        maxLength={MAX_SKILL_NAME_LENGTH}
                        disabled={busy}
                        placeholder="例如 weekly-report"
                        onChange={event => {
                          setName(event.target.value);
                          setError(null);
                        }}
                      />
                      <p className="m-0 text-[11.5px] text-kb-fg-faint">
                        小写字母、数字、连字符或下划线，如 <code className="font-mono">data-chart</code>
                      </p>
                    </div>

                    <div className="space-y-1">
                      <label htmlFor={descId} className="block text-xs font-medium text-kb-fg">
                        简介
                      </label>
                      <Textarea
                        id={descId}
                        rows={2}
                        value={description}
                        maxLength={MAX_SKILL_DESCRIPTION_LENGTH}
                        disabled={busy}
                        className="min-h-[54px] max-h-[120px] text-xs leading-relaxed"
                        placeholder="简要说明适用场景，Agent 会据此决定何时加载该技能"
                        onChange={event => {
                          setDescription(event.target.value);
                          setError(null);
                        }}
                      />
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <label htmlFor={bodyId} className="block text-xs font-medium text-kb-fg">
                          技能正文（Markdown）
                        </label>
                        <span className="text-[11.5px] tabular-nums text-kb-fg-faint">
                          {formatSkillBytes(skillMdBytes)} / {formatSkillBytes(MAX_SKILL_MD_BYTES)}
                        </span>
                      </div>
                      <Textarea
                        id={bodyId}
                        rows={11}
                        disabled={busy}
                        value={body}
                        className="min-h-[220px] max-h-[42dvh] font-mono text-xs leading-6"
                        placeholder="编写详细的步骤、约束与输出示例…"
                        onChange={event => {
                          setBody(event.target.value);
                          setError(null);
                        }}
                      />
                    </div>
                  </div>
                ) : (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor={rawId} className="block text-xs font-medium text-kb-fg">
                        完整 SKILL.md（含 YAML frontmatter）
                      </label>
                      <span className="text-[11.5px] tabular-nums text-kb-fg-faint">
                        {formatSkillBytes(skillMdBytes)} / {formatSkillBytes(MAX_SKILL_MD_BYTES)}
                      </span>
                    </div>
                    <Textarea
                      id={rawId}
                      rows={15}
                      disabled={busy}
                      value={rawMd}
                      className="min-h-[300px] max-h-[48dvh] font-mono text-xs leading-6"
                      onChange={event => {
                        setRawMd(event.target.value);
                        setError(null);
                      }}
                    />
                  </div>
                )}
              </TabsContent>

              <TabsContent value="files" className="mt-3 space-y-3">
                {!effectiveReadOnly && (
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <Input
                        id={newPathId}
                        aria-label="新附带文件路径"
                        placeholder="例如 references/guide.md 或 scripts/analyze.py"
                        value={newFilePath}
                        disabled={busy || files.length >= MAX_SKILL_FILES}
                        className="min-w-[220px] flex-1 font-mono text-xs"
                        onChange={event => {
                          setNewFilePath(event.target.value);
                          setFilePathError(null);
                        }}
                        onKeyDown={event => {
                          if (event.key === 'Enter' && !composing.current && !isImeComposing(event)) {
                            event.preventDefault();
                            handleAddFile();
                          }
                        }}
                      />
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        disabled={busy || files.length >= MAX_SKILL_FILES}
                        onClick={handleAddFile}
                      >
                        <Plus aria-hidden className="size-3.5" />
                        添加文件
                      </Button>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-kb-fg-faint">
                      <span>支持 references/*、scripts/* 等文本或脚本，在沙箱中自动只读挂载。</span>
                      <span className="tabular-nums">
                        {files.length} / {MAX_SKILL_FILES} 个文件 · 总计 {formatSkillBytes(totalBytes)} /{' '}
                        {formatSkillBytes(MAX_SKILL_TOTAL_BYTES)}
                      </span>
                    </div>
                    {filePathError && (
                      <p role="alert" className="m-0 text-xs text-kb-danger">
                        {filePathError}
                      </p>
                    )}
                  </div>
                )}

                {files.length === 0 ? (
                  <div className="rounded-kb-tile border-[0.5px] border-kb-hairline bg-kb-well/60 px-4 py-8 text-center text-xs text-kb-ink-2">
                    暂无附带文件。需要参考规范或辅助脚本时，可添加 <code className="font-mono">references/*</code> 或{' '}
                    <code className="font-mono">scripts/*</code>。
                  </div>
                ) : (
                  <div className="grid gap-3 md:grid-cols-[220px_1fr]">
                    <div className="flex min-w-0 flex-col gap-1.5">
                      {files.length > 8 && (
                        <Input
                          type="search"
                          aria-label="筛选附带文件"
                          placeholder={`筛选 ${files.length} 个文件…`}
                          value={fileFilter}
                          className="h-8 text-xs"
                          onChange={event => setFileFilter(event.target.value)}
                        />
                      )}
                      <ul
                        aria-label="附带文件列表"
                        className="m-0 max-h-[300px] list-none space-y-1 overflow-y-auto rounded-kb-tile border-[0.5px] border-kb-hairline bg-kb-well/45 p-2"
                      >
                        {filteredFiles.length === 0 ? (
                          <li className="px-2 py-4 text-center text-xs text-kb-ink-3">无匹配文件</li>
                        ) : (
                          filteredFiles.map(file => {
                            const active = selectedFile?.path === file.path;
                            return (
                              <li key={file.path} className="flex items-center gap-1">
                                <button
                                  type="button"
                                  aria-current={active ? 'true' : undefined}
                                  onClick={() => setSelectedFilePath(file.path)}
                                  className={`flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded-full border-0 px-2.5 py-1.5 text-left text-xs transition-colors pointer-coarse:min-h-11 ${
                                    active
                                      ? 'bg-kb-well font-semibold text-kb-ink'
                                      : 'bg-transparent text-kb-ink-2 hover:bg-kb-well/60 hover:text-kb-ink'
                                  }`}
                                >
                                  <FileCode2
                                    aria-hidden
                                    className={`size-3.5 shrink-0 ${active ? 'text-kb-amber' : 'text-kb-ink-2'}`}
                                  />
                                  <span className="min-w-0 flex-1 truncate font-mono" title={file.path}>
                                    {file.path}
                                  </span>
                                </button>
                                {!effectiveReadOnly && (
                                  <Tooltip content={`删除 ${file.path}`}>
                                    <IconButton
                                      size="sm"
                                      label={`删除附带文件 ${file.path}`}
                                      icon={<Trash2 aria-hidden />}
                                      disabled={busy}
                                      onClick={() => handleRemoveFile(file.path)}
                                    />
                                  </Tooltip>
                                )}
                              </li>
                            );
                          })
                        )}
                      </ul>
                    </div>

                    {selectedFile && (
                      <div className="min-w-0 space-y-1.5">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <code className="truncate font-mono text-kb-fg">{selectedFile.path}</code>
                          <span className="shrink-0 tabular-nums text-[11.5px] text-kb-fg-faint">
                            {formatSkillBytes(utf8ByteLength(selectedFile.content))}
                          </span>
                        </div>
                        {effectiveReadOnly ? (
                          <pre className="kb-reading-sheet m-0 max-h-[300px] overflow-auto whitespace-pre-wrap break-words rounded-kb-tile p-3.5 font-mono text-xs leading-6 text-kb-ink">
                            {selectedFile.content}
                          </pre>
                        ) : (
                          <Textarea
                            aria-label={`编辑附带文件 ${selectedFile.path}`}
                            rows={12}
                            disabled={busy}
                            value={selectedFile.content}
                            className="min-h-[240px] max-h-[360px] font-mono text-xs leading-6"
                            onChange={event => handleUpdateFileContent(selectedFile.path, event.target.value)}
                          />
                        )}
                      </div>
                    )}
                  </div>
                )}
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
