import { BackendApiError, UPSTREAM_TIMEOUT_MESSAGE } from '@dontskb/api-client';
import { Spinner } from '@dontskb/ui/kit/spinner';
import { QueryClientContext } from '@tanstack/react-query';
import { BookmarkPlus } from 'lucide-react';
import { type ReactNode, useContext, useEffect, useRef, useState } from 'react';
import { useBackendClient } from '../../../app/providers';
import { getPlatform } from '../../../platform/runtime';
import { assetAccess } from '../../assets/asset-access';
import { authenticatedFetch } from '../../auth/auth-client';
import { Button } from '../cuelark/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../cuelark/dialog';
import { Tooltip, TooltipContent, TooltipTrigger } from '../cuelark/tooltip';
import { agentSkillsQueryKey, createAgentSkillsApi } from '../skills/agent-skills-api';
import {
  MAX_SKILL_MD_BYTES,
  parseSkillMd,
  validateSkillDescription,
  validateSkillName,
} from '../skills/skill-frontmatter';
import { decodeUtf8Text, loadVerifiedAssetBytes } from './previewers/file-loader';
import type { WorkspaceOutputItem } from './workspace-types';

export function SaveOutputSkill({
  output,
  onSaved,
  renderTrigger,
}: {
  output: WorkspaceOutputItem;
  onSaved: () => void;
  renderTrigger?: (open: () => void) => ReactNode;
}) {
  const client = useBackendClient();
  const queryClient = useContext(QueryClientContext);
  const active = useRef<AbortController | null>(null);
  const locked = useRef(false);
  const sessionSignal = useRef<AbortSignal | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState<{ file: File; text: string; name: string; description: string } | null>(null);
  useEffect(() => () => active.current?.abort(), []);

  function close() {
    active.current?.abort();
    active.current = null;
    sessionSignal.current = null;
    setOpen(false);
    setPreview(null);
    setError('');
  }

  async function load() {
    const controller = new AbortController();
    active.current = controller;
    setOpen(true);
    setBusy(true);
    try {
      sessionSignal.current = assetAccess.scope(controller.signal);
      const bytes = await loadVerifiedAssetBytes(output, sessionSignal.current);
      const text = decodeUtf8Text(bytes);
      const fields = text && parseSkillMd(text);
      if (
        !text ||
        !fields ||
        !fields.hasFrontmatter ||
        validateSkillName(fields.name) ||
        validateSkillDescription(fields.description) ||
        !fields.body.trim()
      ) {
        throw new Error('SKILL.md 需要有效的名称、简介和流程正文。');
      }
      if (!controller.signal.aborted) {
        const file = new File([Uint8Array.from(bytes).buffer], output.fileName, { type: 'text/markdown' });
        setPreview({ file, text, name: fields.name.trim(), description: fields.description.trim() });
      }
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : '无法读取这版技能。');
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  async function save() {
    if (!preview || !sessionSignal.current || locked.current) return;
    locked.current = true;
    setBusy(true);
    setError('');
    try {
      const signal = sessionSignal.current;
      signal.throwIfAborted();
      const api = createAgentSkillsApi(client, authenticatedFetch, getPlatform().apiOrigin);
      try {
        await api.importFile(preview.file, signal);
      } catch (failure) {
        if (!(failure instanceof BackendApiError) || failure.code !== 'operation_conflict') throw failure;
        const existing = (await api.list({ q: preview.name }, signal)).find(
          skill => skill.name === preview.name && skill.sourceKind === 'upload_md',
        );
        const detail = existing && (await api.get(existing.id, signal));
        if (!detail || detail.skillMd !== preview.text || detail.fileCount !== 0) {
          throw new Error('已存在同名技能，请为这套流程使用其他名称。');
        }
      }
      signal.throwIfAborted();
      void queryClient?.invalidateQueries({ queryKey: agentSkillsQueryKey });
      close();
      onSaved();
    } catch (failure) {
      if (active.current && !active.current.signal.aborted) {
        setError(
          failure instanceof BackendApiError &&
            (failure.code === 'upstream_timeout' || failure.status === 504 || failure.status === 524)
            ? UPSTREAM_TIMEOUT_MESSAGE
            : failure instanceof Error
              ? failure.message
              : '保存技能失败，请重试。',
        );
      }
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  return (
    <>
      {renderTrigger ? (
        renderTrigger(() => void load())
      ) : (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button size="icon-sm" variant="ghost" aria-label="保存为技能" onClick={() => void load()}>
              <BookmarkPlus aria-hidden />
            </Button>
          </TooltipTrigger>
          <TooltipContent>保存为技能</TooltipContent>
        </Tooltip>
      )}
      <Dialog
        open={open}
        onOpenChange={next => {
          if (!next && !locked.current) close();
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>保存为个人技能</DialogTitle>
            <DialogDescription>{`SKILL.md · v${output.version}`}</DialogDescription>
          </DialogHeader>
          {preview && (
            <div className="min-w-0 space-y-2 text-sm">
              <p className="font-medium">{preview.name}</p>
              <p>{preview.description}</p>
              <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-kb-tile bg-kb-well/65 p-3.5">
                {preview.text}
              </pre>
            </div>
          )}
          {error && (
            <p role="alert" className="text-sm text-kb-danger">
              {error}
            </p>
          )}
          {busy && !preview && (
            <p role="status">
              <Spinner className="me-1.5 align-middle" />
              正在读取这版技能…
            </p>
          )}
          <DialogFooter>
            <Button variant="ghost" disabled={busy && !!preview} onClick={close}>
              取消
            </Button>
            <Button loading={busy && !!preview} disabled={busy || !preview} onClick={() => void save()}>
              确认保存
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function canSaveOutputSkill(output: WorkspaceOutputItem): boolean {
  return (
    output.fileName === 'SKILL.md' &&
    output.size > 0 &&
    output.size <= MAX_SKILL_MD_BYTES &&
    /^[a-f0-9]{64}$/i.test(output.sha256) &&
    output.assetId !== ''
  );
}
