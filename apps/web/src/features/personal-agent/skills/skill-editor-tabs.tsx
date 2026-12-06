import { isImeComposing } from '@dontskb/editor/browser/ime';
import { Button, IconButton } from '@dontskb/ui/kit/button';
import { Input } from '@dontskb/ui/kit/input';
import { Spinner } from '@dontskb/ui/kit/spinner';
import { Textarea } from '@dontskb/ui/kit/textarea';
import { Tooltip } from '@dontskb/ui/kit/tooltip';
import { FileCode2, Plus, Trash2 } from 'lucide-react';
import type { MutableRefObject } from 'react';
import type { SkillVisibleFile } from './skill-editor-files-state';
import {
  formatSkillBytes,
  MAX_SKILL_DESCRIPTION_LENGTH,
  MAX_SKILL_FILES,
  MAX_SKILL_MD_BYTES,
  MAX_SKILL_NAME_LENGTH,
  MAX_SKILL_TOTAL_BYTES,
} from './skill-frontmatter';

export type EditorMode = 'form' | 'raw';

export function SkillContentTab({
  effectiveReadOnly,
  mode,
  busy,
  readOnlySkillMd,
  name,
  description,
  body,
  rawMd,
  skillMdBytes,
  nameId,
  descId,
  bodyId,
  rawId,
  onNameChange,
  onDescriptionChange,
  onBodyChange,
  onRawMdChange,
}: {
  effectiveReadOnly: boolean;
  mode: EditorMode;
  busy: boolean;
  readOnlySkillMd: string;
  name: string;
  description: string;
  body: string;
  rawMd: string;
  skillMdBytes: number;
  nameId: string;
  descId: string;
  bodyId: string;
  rawId: string;
  onNameChange: (value: string) => void;
  onDescriptionChange: (value: string) => void;
  onBodyChange: (value: string) => void;
  onRawMdChange: (value: string) => void;
}) {
  if (effectiveReadOnly) {
    return (
      <pre className="kb-reading-sheet m-0 max-h-[52dvh] overflow-auto whitespace-pre-wrap break-words rounded-kb-tile p-4 font-mono text-xs leading-6 text-kb-ink">
        {readOnlySkillMd}
      </pre>
    );
  }

  if (mode === 'form') {
    return (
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
            onChange={event => onNameChange(event.target.value)}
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
            onChange={event => onDescriptionChange(event.target.value)}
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
            onChange={event => onBodyChange(event.target.value)}
          />
        </div>
      </div>
    );
  }

  return (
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
        onChange={event => onRawMdChange(event.target.value)}
      />
    </div>
  );
}

export function SkillFilesTab({
  effectiveReadOnly,
  busy,
  composing,
  newPathId,
  newFilePath,
  filePathError,
  files,
  filteredFiles,
  selectedFile,
  selectedFileContent,
  selectedFileLoading,
  selectedFileError,
  fileFilter,
  totalBytes,
  onNewFilePathChange,
  onAddFile,
  onFileFilterChange,
  onSelectFile,
  onRemoveFile,
  onRetryLoadFile,
  onUpdateFileContent,
}: {
  effectiveReadOnly: boolean;
  busy: boolean;
  composing: MutableRefObject<boolean>;
  newPathId: string;
  newFilePath: string;
  filePathError: string | null;
  files: SkillVisibleFile[];
  filteredFiles: SkillVisibleFile[];
  selectedFile: SkillVisibleFile | null;
  selectedFileContent: string | null;
  selectedFileLoading: boolean;
  selectedFileError: string | null;
  fileFilter: string;
  totalBytes: number;
  onNewFilePathChange: (value: string) => void;
  onAddFile: () => void;
  onFileFilterChange: (value: string) => void;
  onSelectFile: (path: string) => void;
  onRemoveFile: (path: string) => void;
  onRetryLoadFile: () => void;
  onUpdateFileContent: (path: string, content: string) => void;
}) {
  return (
    <>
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
              onChange={event => onNewFilePathChange(event.target.value)}
              onKeyDown={event => {
                if (event.key === 'Enter' && !composing.current && !isImeComposing(event)) {
                  event.preventDefault();
                  onAddFile();
                }
              }}
            />
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={busy || files.length >= MAX_SKILL_FILES}
              onClick={onAddFile}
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
                onChange={event => onFileFilterChange(event.target.value)}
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
                        onClick={() => onSelectFile(file.path)}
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
                            onClick={() => onRemoveFile(file.path)}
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
                  {formatSkillBytes(selectedFile.size)}
                </span>
              </div>
              {selectedFileLoading ? (
                <div
                  role="status"
                  className="flex min-h-[240px] items-center justify-center gap-2 rounded-kb-tile border-[0.5px] border-kb-hairline bg-kb-well/35 text-xs text-kb-fg-muted"
                >
                  <Spinner />
                  正在读取文件内容…
                </div>
              ) : selectedFileError ? (
                <div
                  role="alert"
                  className="flex min-h-[240px] flex-col items-center justify-center gap-3 rounded-kb-tile border-[0.5px] border-kb-hairline bg-kb-well/35 px-4 py-8 text-center"
                >
                  <p className="m-0 text-xs text-kb-danger">{selectedFileError}</p>
                  <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={onRetryLoadFile}>
                    重试读取
                  </Button>
                </div>
              ) : effectiveReadOnly ? (
                <pre className="kb-reading-sheet m-0 max-h-[300px] overflow-auto whitespace-pre-wrap break-words rounded-kb-tile p-3.5 font-mono text-xs leading-6 text-kb-ink">
                  {selectedFileContent ?? ''}
                </pre>
              ) : (
                <Textarea
                  aria-label={`编辑附带文件 ${selectedFile.path}`}
                  rows={12}
                  disabled={busy}
                  value={selectedFileContent ?? ''}
                  className="min-h-[240px] max-h-[360px] font-mono text-xs leading-6"
                  onChange={event => onUpdateFileContent(selectedFile.path, event.target.value)}
                />
              )}
            </div>
          )}
        </div>
      )}
    </>
  );
}
