import { BackendApiError } from '@dontskb/api-client';
import { Button } from '@dontskb/ui/kit/button';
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
import { FileUp, Link2, Upload } from 'lucide-react';
import { type DragEvent, useId, useRef, useState } from 'react';
import { isImeComposing } from '../../../ui/ime';
import type { AgentSkillDetail, AgentSkillsApi } from './agent-skills-api';
import { formatSkillBytes, MAX_SKILL_MD_BYTES, MAX_SKILL_ZIP_BYTES } from './skill-frontmatter';

type ImportTab = 'file' | 'url';

function mapImportError(failure: unknown): string {
  if (failure instanceof BackendApiError) {
    if (failure.code === 'operation_conflict') {
      return '已存在同名技能（或与内置技能重名），请先修改技能名称后再导入。';
    }
    if (failure.status === 413 || failure.code === 'payload_too_large') {
      return '导入文件或解压内容超过体积上限，请精简后再试。';
    }
    if (failure.desc) return failure.desc;
  }
  return '导入失败，请检查文件格式或链接后重试。';
}

function validateSelectedFile(file: File): string | null {
  const lower = file.name.toLowerCase();
  const isZip = lower.endsWith('.zip');
  const isMd = lower.endsWith('.md');
  if (!isZip && !isMd) {
    return '仅支持导入 .md（SKILL.md）或 .zip 压缩包。';
  }
  if (file.size <= 0) {
    return '所选文件为空，无法导入。';
  }
  const maxBytes = isZip ? MAX_SKILL_ZIP_BYTES : MAX_SKILL_MD_BYTES;
  if (file.size > maxBytes) {
    return `文件大小超过上限（${isZip ? '2 MiB' : formatSkillBytes(MAX_SKILL_MD_BYTES)}）。`;
  }
  return null;
}

function validateImportUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return '请粘贴公开的 HTTPS SKILL.md 链接。';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return '仅支持公开 HTTPS 链接。';
  } catch {
    return '链接格式无效，请输入完整的 HTTPS 地址。';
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

  const [tab, setTab] = useState<ImportTab>('file');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
    if (busy) return;
    pickFile(event.dataTransfer?.files?.[0]);
  }

  async function handleSubmit() {
    if (busy) return;
    if (tab === 'file') {
      if (!selectedFile) {
        setError('请先选择一个 .md 或 .zip 文件。');
        return;
      }
      const validation = validateSelectedFile(selectedFile);
      if (validation) {
        setError(validation);
        return;
      }
      setBusy(true);
      setError(null);
      try {
        const imported = await api.importFile(selectedFile);
        onImported(imported);
        onClose();
      } catch (failure) {
        setError(mapImportError(failure));
      } finally {
        setBusy(false);
      }
      return;
    }

    const urlErr = validateImportUrl(url);
    if (urlErr) {
      setError(urlErr);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const imported = await api.importUrl(url.trim());
      onImported(imported);
      onClose();
    } catch (failure) {
      setError(mapImportError(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent
        size="md"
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
          <DialogTitle>导入技能</DialogTitle>
          <DialogDescription>支持标准 Agent Skills 规范，可上传本地文件或从公开链接导入。</DialogDescription>
        </DialogHeader>

        <Tabs
          value={tab}
          onValueChange={next => {
            setTab(next as ImportTab);
            setError(null);
          }}
        >
          <TabsList variant="underline">
            <TabsTrigger value="file">
              <FileUp aria-hidden className="size-3.5" />
              上传文件
            </TabsTrigger>
            <TabsTrigger value="url">
              <Link2 aria-hidden className="size-3.5" />
              从链接导入
            </TabsTrigger>
          </TabsList>

          <TabsContent value="file" className="mt-3 space-y-3">
            <input
              ref={fileInputRef}
              type="file"
              accept=".md,.zip,text/markdown,application/zip"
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
                if (!busy) setDragging(true);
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
                    单个 SKILL.md（≤ 128 KiB），或含 SKILL.md 与附带文件的 .zip（≤ 2 MiB）
                  </p>
                </div>
              )}
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={busy}
                onClick={() => fileInputRef.current?.click()}
              >
                {selectedFile ? '更换文件' : '选择文件'}
              </Button>
            </div>
          </TabsContent>

          <TabsContent value="url" className="mt-3 space-y-2">
            <label htmlFor={urlInputId} className="block text-xs font-medium text-kb-fg">
              公开 HTTPS SKILL.md 链接
            </label>
            <Input
              id={urlInputId}
              type="url"
              value={url}
              disabled={busy}
              placeholder="https://github.com/owner/repo/blob/main/skills/my-skill/SKILL.md"
              onChange={event => {
                setUrl(event.target.value);
                setError(null);
              }}
              onKeyDown={event => {
                if (event.key === 'Enter' && !composing.current && !isImeComposing(event)) {
                  event.preventDefault();
                  void handleSubmit();
                }
              }}
            />
            <p className="m-0 text-[11.5px] leading-relaxed text-kb-fg-faint">
              支持公开直链与 GitHub 文件链接（自动转换为原始内容）。包含多个附带文件的技能请打包为 .zip 后上传。
            </p>
          </TabsContent>
        </Tabs>

        {error && (
          <p role="alert" className="m-0 rounded-kb-control bg-kb-danger-tint px-3 py-2 text-xs text-kb-danger">
            {error}
          </p>
        )}

        <DialogFooter>
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            取消
          </Button>
          <Button
            variant="primary"
            busy={busy}
            disabled={busy || (tab === 'file' ? !selectedFile : !url.trim())}
            onClick={() => void handleSubmit()}
          >
            {busy ? '正在导入…' : '导入技能'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
