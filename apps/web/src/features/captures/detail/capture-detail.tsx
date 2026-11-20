import { Button, IconButton } from '@dontskb/ui/kit/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@dontskb/ui/kit/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@dontskb/ui/kit/dropdown-menu';
import { Input } from '@dontskb/ui/kit/input';
import { Popover, PopoverContent, PopoverTrigger } from '@dontskb/ui/kit/popover';
import { Tooltip, TooltipProvider } from '@dontskb/ui/kit/tooltip';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import {
  Archive,
  ArrowLeft,
  ArrowRightToLine,
  Copy,
  Ellipsis,
  FileText,
  Hash,
  Link2,
  LoaderCircle,
  Pencil,
  Plus,
  Sparkles,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useBackendClient } from '../../../app/providers';
import { confirmAction } from '../../../ui/confirm-action';
import { isImeComposing } from '../../../ui/ime';
import { LoadingPlaceholder } from '../../../ui/loading-placeholder';
import { useLogoutDeparture } from '../../auth/logout-button';
import {
  type Capture,
  type CaptureDetailApi,
  type CaptureReceipt,
  type CaptureTagSummary,
  CaptureRevisionConflictError,
  captureKeys,
  useCaptureDetailApi,
} from '../capture-api';
import {
  type CapturePosition,
  invalidateCaptureCounts,
  removeCaptureFromLists,
  restoreCapturePositions,
  updateCaptureCaches,
} from '../capture-cache';
import { normalizeTagInput } from '../composing/capture-tags';
import { CaptureImage } from '../listing/capture-card';
import { captureCardCopy, captureSourceLabels } from '../listing/capture-copy';
import { createCaptureDocumentApi } from '../workflow/capture-document-api';
import { CaptureDocumentDialog } from '../workflow/capture-document-dialog';
import { type CaptureUndo, CaptureUndoNotice, captureUndoKey } from '../workflow/capture-undo';
import { type AnnotationField, CaptureAnnotations } from './capture-annotations';
import { CaptureUrlPreviewPanel } from './capture-url-preview';

export function CaptureDetail({
  id,
  api: override,
  onBack,
  registerDeparture,
  preserveScroll = false,
  workflowDisabled = false,
  compact = false,
  onAppend,
  onAgent,
  onArchive,
  onRestore,
  onInspectCapture,
}: {
  id: string;
  compact?: boolean;
  onAppend?: (() => void) | undefined;
  onAgent?: (() => void) | undefined;
  onArchive?: (() => void) | undefined;
  onRestore?: (() => void) | undefined;
  onInspectCapture?: ((captureId: string) => void) | undefined;
  api?: CaptureDetailApi;
  onBack: () => void;
  preserveScroll?: boolean | undefined;
  workflowDisabled?: boolean | undefined;
  registerDeparture?: ((guard: () => Promise<boolean>) => () => void) | undefined;
}) {
  const api = useCaptureDetailApi(override);
  const detail = useQuery({
    queryKey: captureKeys.detail(id),
    queryFn: ({ signal }) => api.get(id, signal),
    refetchOnWindowFocus: false,
  });
  return (
    <section
      className={
        compact
          ? 'flex min-h-full min-w-0 flex-1 flex-col text-kb-fg [overflow-wrap:anywhere]'
          : 'min-w-0 text-kb-fg [overflow-wrap:anywhere]'
      }
      aria-label="卡片详情"
    >
      {!compact && (
        <Button variant="ghost" type="button" aria-label="返回收集箱" disabled={workflowDisabled} onClick={onBack}>
          <ArrowLeft size={18} aria-hidden="true" />
          返回收集箱
        </Button>
      )}
      {detail.isPending ? <LoadingPlaceholder article label="正在加载卡片…" /> : null}
      {detail.error ? (
        <div role="alert">
          <p>{detail.error.message}</p>
          <Button className="min-h-11 leading-normal" type="button" onClick={() => void detail.refetch()}>
            重试
          </Button>
        </div>
      ) : null}
      {detail.data ? (
        <CaptureDetailForm
          key={id}
          initial={detail.data}
          compact={compact}
          onAppend={onAppend}
          onAgent={onAgent}
          onArchive={onArchive}
          onRestore={onRestore}
          onInspectCapture={onInspectCapture}
          api={api}
          registerDeparture={registerDeparture}
          preserveScroll={preserveScroll}
          workflowDisabled={workflowDisabled}
        />
      ) : null}
    </section>
  );
}
function CaptureDetailForm({
  initial,
  api,
  registerDeparture,
  preserveScroll,
  workflowDisabled,
  compact,
  onAppend,
  onAgent,
  onArchive,
  onRestore,
  onInspectCapture,
}: {
  initial: Capture;
  compact: boolean;
  onAppend?: (() => void) | undefined;
  onAgent?: (() => void) | undefined;
  onArchive?: (() => void) | undefined;
  onRestore?: (() => void) | undefined;
  onInspectCapture?: ((captureId: string) => void) | undefined;
  api: CaptureDetailApi;
  preserveScroll?: boolean | undefined;
  workflowDisabled: boolean;
  registerDeparture?: ((guard: () => Promise<boolean>) => () => void) | undefined;
}) {
  const client = useQueryClient();
  const apiClient = useBackendClient();
  const [documentMode, setDocumentMode] = useState<'create' | 'link' | null>(null);
  const router = useRouter({ warn: false });
  const [capture, setCapture] = useState(initial);
  const captureRef = useRef(capture);
  captureRef.current = capture;
  const [title, setTitle] = useState(initial.userTitle ?? '');
  const [note, setNote] = useState(initial.note ?? '');
  const [annotationField, setAnnotationField] = useState<AnnotationField | null>(compact ? null : 'title');
  const editTrigger = useRef<HTMLButtonElement>(null);
  const previouslyEditing = useRef(false);
  const menuTrigger = useRef<HTMLButtonElement>(null);
  const menuAction = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (compact && !annotationField && previouslyEditing.current) editTrigger.current?.focus({ preventScroll: true });
    previouslyEditing.current = annotationField !== null;
  }, [compact, annotationField]);
  function cancelAnnotations() {
    setTitle(capture.userTitle ?? '');
    setNote(capture.note ?? '');
    if (compact) setAnnotationField(null);
  }
  const [formBusy, setBusy] = useState(false);
  const busy = formBusy || workflowDisabled;
  const [undoBusy, setUndoBusy] = useState(false);
  const [tagPopoverOpen, setTagPopoverOpen] = useState(false);
  const [tagInput, setTagInput] = useState('');
  const [linkingDocId, setLinkingDocId] = useState<string | null>(null);
  const related = useQuery({
    queryKey: captureKeys.related(capture.id, capture.revision),
    queryFn: ({ signal }) => api.relatedDocuments!(capture.id, 3, signal),
    enabled: Boolean(api.relatedDocuments && !capture.trashedAt),
    refetchOnWindowFocus: false,
    retry: false,
  });
  const cachedTagsRaw = client.getQueryData<CaptureTagSummary[]>(captureKeys.tags);
  const cachedTags = Array.isArray(cachedTagsRaw) ? cachedTagsRaw : [];
  const relatedItems = Array.isArray(related.data?.items) ? related.data.items : [];
  const duplicateCaptures = Array.isArray(related.data?.duplicateCaptures) ? related.data.duplicateCaptures : [];
  const currentTags = capture.tags ?? [];
  const currentTagSet = useMemo(() => new Set(currentTags.map(tag => tag.toLocaleLowerCase())), [currentTags]);
  const tagSuggestions = useMemo(() => {
    const q = tagInput.trim().replace(/^#+/u, '').toLocaleLowerCase();
    return cachedTags
      .map(item => item.name)
      .filter(name => !currentTagSet.has(name.toLocaleLowerCase()))
      .filter(name => !q || name.toLocaleLowerCase().includes(q))
      .slice(0, 8);
  }, [cachedTags, currentTagSet, tagInput]);
  const registerLogoutDeparture = useLogoutDeparture();
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [status, setStatus] = useState('');
  const positions = useRef<CapturePosition[]>([]);
  const heading = useRef<HTMLHeadingElement>(null);
  const alive = useRef(true);
  const [confirmation, setConfirmation] = useState<{
    message: string;
    title: string;
    accept: string;
    cancel: string;
  } | null>(null);
  const pendingConfirmation = useRef<{ resolve: (accepted: boolean) => void; previous: Element | null } | null>(null);
  const confirmationReturnFocus = useRef<Element | null>(null);
  function finishConfirmation(accepted: boolean) {
    const pending = pendingConfirmation.current;
    pendingConfirmation.current = null;
    setConfirmation(null);
    confirmationReturnFocus.current = accepted ? null : (pending?.previous ?? null);
    pending?.resolve(accepted);
  }
  function confirm(message: string, options: NonNullable<Parameters<typeof confirmAction>[1]> = {}) {
    // Panel forms can move into a Sheet while an exit is being requested.
    // Always keep their confirmation in Radix's modal stack across breakpoints.
    if (!compact) return confirmAction(message, options);
    if (pendingConfirmation.current) return Promise.resolve(false);
    return new Promise<boolean>(resolve => {
      pendingConfirmation.current = { resolve, previous: document.activeElement };
      setConfirmation({
        message,
        title: options.title ?? '有修改尚未保存',
        accept: options.confirmLabel ?? '仍然离开',
        cancel: options.cancelLabel ?? '继续编辑',
      });
    });
  }
  useEffect(
    () => () => {
      pendingConfirmation.current?.resolve(false);
      pendingConfirmation.current = null;
    },
    [],
  );
  const dirty = title !== (capture.userTitle ?? '') || note !== (capture.note ?? '');
  const guard = useRef({ dirty, busy: busy || undoBusy, formBusy: busy });
  guard.current = { dirty, busy: busy || undoBusy, formBusy: busy };
  const mayLeave = useRef(async () => true);
  mayLeave.current = async () => {
    if (guard.current.busy) {
      setStatus('正在处理修改，请稍后再离开。');
      return false;
    }
    if (!guard.current.dirty) return true;
    const accepted = await confirm('修改尚未保存，离开将放弃本地修改。', {
      title: '卡片修改尚未保存',
      confirmLabel: '仍然离开',
      cancelLabel: '继续编辑',
    });
    if (accepted) {
      guard.current.dirty = false;
      setTitle(captureRef.current.userTitle ?? '');
      setNote(captureRef.current.note ?? '');
    }
    return accepted;
  };
  useEffect(() => registerDeparture?.(() => mayLeave.current()), [registerDeparture]);
  useEffect(
    () => registerLogoutDeparture(() => mayLeave.current(), { isBusy: () => guard.current.busy }),
    [registerLogoutDeparture],
  );
  useEffect(() => {
    alive.current = true;
    if (!preserveScroll) window.scrollTo({ top: 0, behavior: 'instant' });
    heading.current?.focus({ preventScroll: true });
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => {
    if (!guard.current.dirty && !guard.current.busy && initial.revision >= capture.revision) {
      setCapture(initial);
      setTitle(initial.userTitle ?? '');
      setNote(initial.note ?? '');
    }
  }, [initial]);
  useEffect(() => {
    if (!router) return;
    return router.history.block({
      enableBeforeUnload: false,
      blockerFn: async () => !(await mayLeave.current()),
    });
  }, [router]);
  useEffect(() => {
    const before = (event: BeforeUnloadEvent) => {
      if (guard.current.dirty || guard.current.busy) {
        event.preventDefault();
      }
    };
    window.addEventListener('beforeunload', before);
    return () => window.removeEventListener('beforeunload', before);
  }, []);
  function accept(next: Capture) {
    if (!alive.current) return;
    updateCaptureCaches(client, next);
    setCapture(next);
    setTitle(next.userTitle ?? '');
    setNote(next.note ?? '');
    setConflict(false);
    setError(null);
  }
  async function received(receipt: CaptureReceipt, fields: Partial<Capture>) {
    if (receipt.capture) {
      accept(receipt.capture);
      return receipt.capture;
    }
    const next = {
      ...capture,
      ...fields,
      revision: receipt.revision,
      ...(receipt.previewStatus === undefined ? {} : { previewStatus: receipt.previewStatus }),
    };
    next.displayTitle =
      next.userTitle ??
      next.previewTitle ??
      next.rawText
        .split(/\r?\n/u)
        .map(line => line.trim())
        .find(Boolean) ??
      next.sourceUrl ??
      '无标题卡片';
    accept(next);
    // A failed follow-up read never rolls back an acknowledged mutation.
    try {
      const fresh = await api.get(capture.id);
      if (fresh.revision >= next.revision) {
        accept(fresh);
        return fresh;
      }
    } catch {
      /* The receipt remains authoritative. */
    }
    return next;
  }
  function failed(cause: unknown) {
    if (!alive.current) return;
    setError(cause instanceof Error ? cause.message : '操作失败，请重试。');
    setConflict(cause instanceof CaptureRevisionConflictError);
  }
  async function saveTags(nextTags: string[]) {
    if (busy || capture.trashedAt) return;
    setBusy(true);
    setError(null);
    setStatus('');
    try {
      await received(await api.update(capture.id, { baseRevision: capture.revision, tags: nextTags }), {
        tags: nextTags,
      });
      invalidateCaptureCounts(client);
      setStatus('标签已更新');
    } catch (cause) {
      failed(cause);
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  function addDetailTag(raw: string) {
    const normalized = normalizeTagInput(raw);
    if (!normalized) return;
    if (currentTagSet.has(normalized.toLocaleLowerCase())) {
      setTagInput('');
      return;
    }
    if (currentTags.length >= 20) {
      setError('每张卡片最多添加 20 个标签。');
      return;
    }
    setTagInput('');
    setTagPopoverOpen(false);
    void saveTags([...currentTags, normalized]);
  }
  async function quickLinkRelated(documentId: string) {
    if (busy || dirty || capture.trashedAt || capture.organizationState === 'archived') return;
    setBusy(true);
    setLinkingDocId(documentId);
    setError(null);
    try {
      await createCaptureDocumentApi(apiClient).link(capture.id, [documentId]);
      await reload();
      invalidateCaptureCounts(client);
      setStatus('已关联页面');
    } catch (cause) {
      failed(cause);
    } finally {
      if (alive.current) {
        setLinkingDocId(null);
        setBusy(false);
      }
    }
  }
  async function save() {
    if (busy) return;
    setBusy(true);
    setError(null);
    setStatus('');
    try {
      const fields = { userTitle: title || null, note: note || null };
      await received(await api.update(capture.id, { baseRevision: capture.revision, ...fields }), fields);
      setStatus('修改已保存');
      if (compact && alive.current) setAnnotationField(null);
    } catch (cause) {
      failed(cause);
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  async function reload() {
    setBusy(true);
    try {
      accept(await api.get(capture.id));
      setStatus('已载入服务器版本');
    } catch (cause) {
      failed(cause);
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  async function lifecycle(restore: boolean) {
    if (busy) return;
    if (
      dirty &&
      !(await confirm('先放弃未保存的修改，再继续此操作。', {
        confirmLabel: '放弃修改并继续',
        cancelLabel: '继续编辑',
      }))
    )
      return;
    setBusy(true);
    setError(null);
    setStatus('');
    await client.cancelQueries({ queryKey: ['captures', 'list'] });
    const removed = removeCaptureFromLists(client, capture.id);
    try {
      const receipt = await (restore
        ? api.restore(capture.id, capture.revision)
        : api.trash(capture.id, capture.revision));
      const next = await received(receipt, { trashedAt: restore ? null : new Date().toISOString() });
      if (restore) {
        restoreCapturePositions(client, positions.current, next);
        positions.current = [];
        client.setQueryData(captureUndoKey, null);
        setStatus('已恢复到收集箱');
      } else {
        positions.current = removed;
        client.setQueryData<CaptureUndo>(captureUndoKey, {
          capture: next,
          positions: removed,
          expiresAt: Date.now() + 5000,
        });
        setStatus('');
      }
      void client.invalidateQueries({ queryKey: ['captures', 'list'], refetchType: 'none' });
    } catch (cause) {
      restoreCapturePositions(client, removed);
      failed(cause);
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  return (
    <div className={compact ? 'flex min-h-full flex-1 flex-col gap-5 px-4 pt-5' : 'flex min-w-0 flex-col gap-5'}>
      <div>
        <div className="flex items-start gap-2">
          <h1 className="m-0 min-w-0 flex-1 text-base font-semibold leading-7 outline-none" ref={heading} tabIndex={-1}>
            {captureCardCopy(capture).title}
          </h1>
          {compact && !capture.trashedAt && (
            <IconButton
              ref={editTrigger}
              label="编辑标题和备注"
              icon={<Pencil aria-hidden />}
              size="sm"
              disabled={busy || annotationField !== null}
              onClick={() => setAnnotationField('title')}
            />
          )}
        </div>
        <p className="mb-0 mt-2 text-xs text-kb-fg-muted">
          <time dateTime={capture.createdAt}>
            {new Date(capture.createdAt).toLocaleDateString('zh-CN', { month: 'long', day: 'numeric' })}
          </time>
          <span aria-hidden> · </span>
          {captureSourceLabels[capture.source]}
        </p>
      </div>
      {capture.trashedAt && <p className="m-0 text-kb-fg-muted">这张卡片在回收站中</p>}
      <section aria-label="原始输入" className="space-y-3">
        {capture.sourceUrl && (
          <a
            className="block break-all text-xs leading-5 text-kb-primary underline-offset-4 hover:underline"
            href={capture.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            referrerPolicy="no-referrer"
          >
            {capture.sourceUrl}
          </a>
        )}
        {!capture.trashedAt && duplicateCaptures.length > 0 && (
          <div
            role="status"
            className="flex flex-wrap items-center gap-2 rounded-kb-control bg-kb-tint/60 px-3 py-2 text-xs text-kb-tint-fg"
          >
            <Copy size={13} className="shrink-0" aria-hidden="true" />
            <span className="min-w-0 flex-1">收集箱中还有 {duplicateCaptures.length} 张相同链接的卡片</span>
            {duplicateCaptures[0] &&
              (onInspectCapture ? (
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-6 px-2 text-xs text-kb-tint-fg"
                  onClick={() => onInspectCapture(duplicateCaptures[0]!.id)}
                >
                  查看
                </Button>
              ) : (
                <a
                  className="font-medium text-kb-tint-fg underline-offset-4 hover:underline"
                  href={`/captures/${duplicateCaptures[0]!.id}`}
                >
                  查看
                </a>
              ))}
          </div>
        )}
        {capture.rawText !== capture.sourceUrl && capture.rawText !== capture.displayTitle && (
          <p className="m-0 whitespace-pre-wrap text-sm leading-7">
            {capture.rawText || (capture.assetIds.length ? null : '无文字输入')}
          </p>
        )}
        <CaptureUrlPreviewPanel capture={capture} api={api} />
        {capture.assetIds.map((assetId, index) => (
          <CaptureImage key={assetId} assetId={assetId} alt={`收集的图片 ${index + 1}`} />
        ))}
      </section>
      <CaptureAnnotations
        capture={capture}
        compact={compact}
        field={annotationField}
        title={title}
        note={note}
        busy={busy}
        dirty={dirty}
        onEdit={setAnnotationField}
        onChange={(field, value) => (field === 'title' ? setTitle(value) : setNote(value))}
        onSave={() => void save()}
        onCancel={cancelAnnotations}
      />
      {([...title].length > 300 || [...note].length > 10000) && (
        <p role="alert">标题最多 300 字，备注最多 10,000 字。</p>
      )}
      {error && (
        <div role="alert" className="text-kb-danger">
          <p>{error}</p>
          {conflict && (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={busy} onClick={() => void reload()}>
                重新载入服务器版本
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() =>
                  void navigator.clipboard
                    .writeText(`${title}\n\n${note}`)
                    .then(() => setStatus('本地内容已复制'))
                    .catch(() => setStatus('复制失败，请选择输入框中的内容手动复制'))
                }
              >
                复制本地内容
              </Button>
            </div>
          )}
        </div>
      )}
      {(dirty || status) && (
        <div role="status" aria-live="polite" className="text-xs text-kb-fg-muted">
          {dirty && !busy && (!status || status === '修改已保存') ? '有修改尚未保存' : status}
        </div>
      )}
      <CaptureUndoNotice
        api={api}
        onBusyChange={setUndoBusy}
        onRestored={next => {
          if (next.id !== initial.id || guard.current.dirty || guard.current.formBusy) return;
          accept(next);
          setStatus('已恢复到收集箱');
        }}
      />
      <section aria-label="卡片标签" className="border-t border-kb-line pt-4">
        <h2 className="mb-2 mt-0 text-[11.5px] font-normal text-kb-fg-muted">标签</h2>
        <div className="flex flex-wrap items-center gap-1.5">
          {currentTags.map(tag => (
            <span
              key={tag}
              className="group inline-flex max-w-full items-center gap-1 rounded-full bg-kb-subtle px-2.5 py-0.5 text-xs text-kb-fg"
            >
              <Hash size={11} className="text-kb-fg-faint" aria-hidden="true" />
              <span className="truncate">{tag}</span>
              {!capture.trashedAt && (
                <button
                  type="button"
                  aria-label={`移除标签：${tag}`}
                  disabled={busy || dirty}
                  onClick={() => void saveTags(currentTags.filter(item => item !== tag))}
                  className="grid size-4 place-items-center rounded-full text-kb-fg-faint hover:bg-kb-line hover:text-kb-fg"
                >
                  <X size={11} aria-hidden="true" />
                </button>
              )}
            </span>
          ))}
          {!capture.trashedAt ? (
            <Popover open={tagPopoverOpen} onOpenChange={setTagPopoverOpen}>
              <PopoverTrigger asChild>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy || dirty || currentTags.length >= 20}
                  className="h-6 rounded-full border border-dashed border-kb-control px-2.5 text-xs font-normal text-kb-fg-muted"
                >
                  <Plus size={12} aria-hidden="true" />
                  添加标签
                </Button>
              </PopoverTrigger>
              <PopoverContent align="start" className="w-60 p-2.5">
                <form
                  className="flex items-center gap-1.5"
                  onSubmit={event => {
                    event.preventDefault();
                    addDetailTag(tagInput);
                  }}
                >
                  <Input
                    value={tagInput}
                    onChange={event => setTagInput(event.target.value)}
                    placeholder="输入标签名…"
                    aria-label="新增卡片标签"
                    className="h-8 text-xs"
                    onKeyDown={event => {
                      if (event.key === 'Enter' && isImeComposing(event)) event.preventDefault();
                    }}
                  />
                  <Button size="sm" type="submit" disabled={!normalizeTagInput(tagInput)}>
                    <Plus size={13} aria-hidden="true" />
                  </Button>
                </form>
                {tagSuggestions.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1">
                    {tagSuggestions.map(tag => (
                      <Button
                        key={tag}
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-6 rounded-full bg-kb-subtle px-2 text-[11.5px] font-normal"
                        onClick={() => addDetailTag(tag)}
                      >
                        #{tag}
                      </Button>
                    ))}
                  </div>
                )}
              </PopoverContent>
            </Popover>
          ) : (
            !currentTags.length && <span className="text-xs text-kb-fg-faint">暂无标签</span>
          )}
        </div>
      </section>
      <section aria-label="关联页面">
        <h2 className="mb-1 mt-0 text-[11.5px] font-normal text-kb-fg-muted">关联页面</h2>
        <div className="flex flex-wrap gap-1.5">
          {!(capture.documentLinks ?? []).length && <span className="text-kb-fg-faint">尚未关联页面</span>}
          {(capture.documentLinks ?? []).map(link => (
            <div
              key={link.documentId}
              className="group inline-flex max-w-full items-center rounded-full bg-kb-tint px-2.5 py-1 text-xs text-kb-tint-fg"
            >
              {link.status === 'active' ? (
                <a
                  className="inline-flex min-w-0 items-center gap-1 text-inherit no-underline"
                  href={`/documents/${link.documentId}`}
                >
                  <FileText size={14} aria-hidden="true" />
                  {link.title}
                </a>
              ) : (
                <span>{link.title}（回收站）</span>
              )}
              {!capture.trashedAt && capture.organizationState !== 'archived' && (
                <Button
                  size="sm"
                  variant="ghost"
                  className="size-6 p-0 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 pointer-coarse:opacity-100"
                  aria-label={`取消关联：${link.title}`}
                  disabled={busy || dirty}
                  onClick={() => {
                    setBusy(true);
                    void createCaptureDocumentApi(apiClient)
                      .unlink(capture.id, link.documentId)
                      .then(async () => {
                        await reload();
                      })
                      .catch(failed)
                      .finally(() => setBusy(false));
                  }}
                >
                  <X size={12} aria-hidden="true" />
                </Button>
              )}
            </div>
          ))}
        </div>
        {!capture.trashedAt && capture.organizationState !== 'archived' && relatedItems.length > 0 && (
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5" aria-label="可能相关页面">
            <span className="text-[11.5px] text-kb-fg-faint">可能相关：</span>
            <TooltipProvider>
              {relatedItems.map(item => (
                  <Tooltip key={item.documentId} content={item.reason}>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy || dirty}
                      onClick={() => void quickLinkRelated(item.documentId)}
                      className="h-6 max-w-full rounded-full border border-dashed border-kb-control px-2.5 text-xs font-normal text-kb-fg-muted hover:border-kb-primary hover:bg-kb-tint/50 hover:text-kb-tint-fg"
                    >
                      {linkingDocId === item.documentId ? (
                        <LoaderCircle size={12} className="animate-spin motion-reduce:animate-none" aria-hidden />
                      ) : (
                        <Plus size={12} aria-hidden="true" />
                      )}
                      <span className="truncate">{item.title}</span>
                    </Button>
                  </Tooltip>
                ))}
              </TooltipProvider>
            </div>
          )}
      </section>
      {compact ? (
        <footer
          aria-label="卡片操作"
          className="sticky bottom-0 -mx-4 mt-auto flex items-center gap-2 border-t border-kb-line bg-kb-surface px-4 py-3"
        >
          {annotationField !== null ? (
            <>
              <Button size="sm" variant="ghost" disabled={busy} onClick={cancelAnnotations}>
                取消修改
              </Button>
              <Button
                size="sm"
                variant="primary"
                className="ml-auto"
                busy={busy}
                disabled={!dirty || [...title].length > 300 || [...note].length > 10000}
                onClick={() => void save()}
              >
                {busy && <LoaderCircle aria-hidden className="animate-spin motion-reduce:animate-none" />}保存修改
              </Button>
            </>
          ) : capture.trashedAt ? (
            <Button variant="primary" disabled={busy} onClick={() => void lifecycle(true)}>
              恢复到收集箱
            </Button>
          ) : capture.organizationState === 'archived' ? (
            <Button variant="primary" disabled={busy} onClick={onRestore}>
              恢复到收集箱
            </Button>
          ) : (
            <>
              {onAgent ? (
                <Button
                  data-capture-agent-trigger
                  variant="primary"
                  className="flex-1"
                  disabled={busy || dirty}
                  onClick={onAgent}
                >
                  <Sparkles aria-hidden />用 Agent 整理
                </Button>
              ) : (
                <Button
                  variant="primary"
                  className="flex-1"
                  disabled={busy || dirty}
                  onClick={() => setDocumentMode('create')}
                >
                  <FileText aria-hidden />
                  生成文章预览
                </Button>
              )}
              <TooltipProvider>
                <Tooltip content="关联已有页面">
                  <IconButton
                    label="关联已有页面"
                    icon={<Link2 aria-hidden />}
                    disabled={busy || dirty}
                    onClick={() => setDocumentMode('link')}
                  />
                </Tooltip>
                {onArchive && (
                  <Tooltip content="归档">
                    <IconButton label="归档" icon={<Archive aria-hidden />} disabled={busy} onClick={onArchive} />
                  </Tooltip>
                )}
              </TooltipProvider>
            </>
          )}
          {!capture.trashedAt && annotationField === null && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <IconButton ref={menuTrigger} label="更多操作" icon={<Ellipsis aria-hidden />} disabled={busy} />
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                onCloseAutoFocus={event => {
                  const action = menuAction.current;
                  if (!action) return;
                  menuAction.current = null;
                  event.preventDefault();
                  menuTrigger.current?.focus({ preventScroll: true });
                  action();
                }}
              >
                {capture.organizationState !== 'archived' && (
                  <>
                    <DropdownMenuItem
                      disabled={busy || dirty}
                      onSelect={() => {
                        menuAction.current = () => setDocumentMode('create');
                      }}
                    >
                      <FileText aria-hidden />
                      直接生成文章预览
                    </DropdownMenuItem>
                    {onAppend && (
                      <DropdownMenuItem
                        disabled={busy || dirty}
                        onSelect={() => {
                          menuAction.current = onAppend;
                        }}
                      >
                        <ArrowRightToLine aria-hidden />
                        追加到…
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuItem
                      disabled={busy || dirty}
                      onSelect={() => {
                        menuAction.current = () => setDocumentMode('link');
                      }}
                    >
                      <Link2 aria-hidden />
                      关联已有页面
                    </DropdownMenuItem>
                    {onArchive && (
                      <DropdownMenuItem
                        disabled={busy}
                        onSelect={() => {
                          menuAction.current = onArchive;
                        }}
                      >
                        <Archive aria-hidden />
                        归档
                      </DropdownMenuItem>
                    )}
                  </>
                )}
                <DropdownMenuItem
                  tone="danger"
                  disabled={busy}
                  onSelect={() => {
                    menuAction.current = () => void lifecycle(false);
                  }}
                >
                  移入回收站
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </footer>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {capture.trashedAt ? (
            <Button size="sm" disabled={busy} onClick={() => void lifecycle(true)}>
              恢复到收集箱
            </Button>
          ) : capture.organizationState === 'archived' ? (
            <Button size="sm" disabled={busy} onClick={onRestore}>
              恢复
            </Button>
          ) : (
            <>
              <Button size="sm" variant="primary" disabled={busy || dirty} onClick={() => setDocumentMode('create')}>
                整理成文章
              </Button>
              {onAppend && (
                <Button size="sm" variant="secondary" disabled={busy || dirty} onClick={onAppend}>
                  追加到…
                </Button>
              )}
              <Button size="sm" variant="secondary" disabled={busy || dirty} onClick={() => setDocumentMode('link')}>
                关联已有页面
              </Button>
              {onAgent && (
                <Button size="sm" variant="secondary" disabled={busy} onClick={onAgent}>
                  <Sparkles size={14} aria-hidden="true" />
                  交给 Agent
                </Button>
              )}
              {onArchive && (
                <Button size="sm" variant="secondary" disabled={busy} onClick={onArchive}>
                  归档
                </Button>
              )}
            </>
          )}
          {!capture.trashedAt && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="sm" variant="ghost" aria-label="更多操作" disabled={busy}>
                  <Ellipsis size={18} aria-hidden="true" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                <DropdownMenuItem tone="danger" disabled={busy} onSelect={() => void lifecycle(false)}>
                  移入回收站
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      )}
      {!compact && dirty && <p className="m-0 text-xs text-kb-fg-muted">先保存修改，再关联或整理成文章。</p>}
      <Dialog
        open={Boolean(confirmation)}
        onOpenChange={open => {
          if (!open) finishConfirmation(false);
        }}
      >
        <DialogContent
          size="sm"
          onCloseAutoFocus={event => {
            event.preventDefault();
            const previous = confirmationReturnFocus.current;
            const form = heading.current?.closest('[aria-label="卡片详情"]');
            const target =
              previous instanceof HTMLElement && previous.isConnected && form?.contains(previous)
                ? previous
                : heading.current;
            target?.focus({ preventScroll: true });
            confirmationReturnFocus.current = null;
          }}
          onEscapeKeyDown={event => {
            if (isImeComposing(event)) event.preventDefault();
          }}
        >
          <DialogTitle>{confirmation?.title}</DialogTitle>
          <DialogDescription>{confirmation?.message}</DialogDescription>
          <DialogFooter>
            <Button variant="secondary" onClick={() => finishConfirmation(false)}>
              {confirmation?.cancel}
            </Button>
            <Button variant="danger" onClick={() => finishConfirmation(true)}>
              {confirmation?.accept}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {documentMode ? (
        <CaptureDocumentDialog
          capture={capture}
          mode={documentMode}
          onClose={() => setDocumentMode(null)}
          onLinked={() => {
            setBusy(true);
            void reload().finally(() => setBusy(false));
          }}
          onRefresh={reload}
          onCreated={(receipt, pageTitle) => {
            const { organization: _organization, ...snapshot } = captureRef.current;
            accept({
              ...snapshot,
              organizationState: 'organized',
              revision: Math.max(captureRef.current.revision, receipt.captureRevision),
              documentLinks: [
                ...(captureRef.current.documentLinks ?? []).filter(link => link.documentId !== receipt.documentId),
                { documentId: receipt.documentId, title: pageTitle, status: 'active' },
              ],
            });
            void reload();
            void client.invalidateQueries({ queryKey: ['document-tree'] });
          }}
        />
      ) : null}
    </div>
  );
}
