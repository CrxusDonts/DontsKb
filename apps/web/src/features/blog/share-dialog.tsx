import { Badge } from '@dontskb/ui/kit/badge';
import { Button, IconButton } from '@dontskb/ui/kit/button';
import { cn } from '@dontskb/ui/kit/cn';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@dontskb/ui/kit/dialog';
import { Segmented } from '@dontskb/ui/kit/segmented';
import { Switch } from '@dontskb/ui/kit/switch';
import { Tooltip } from '@dontskb/ui/kit/tooltip';
import { QueryClientContext } from '@tanstack/react-query';
import { Check, Copy, ExternalLink, RefreshCw, Share2, Trash2 } from 'lucide-react';
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useBackendClient } from '../../app/providers';
import { formatLocalDateTime24 } from '../../ui/format-utils';
import { InlineNotice } from '../../ui/inline-notice';
import { LoadingPlaceholder } from '../../ui/loading-placeholder';
import { notify } from '../../ui/notifications';
import { documentPageMenuItemClass, PageActionSlotContext, PageActionTrigger } from '../shell/page-action-slot';
import {
  createShareApi,
  type DocumentShareView,
  documentShareQueryKey,
  documentSharesQueryKey,
  isShareLive,
  resolveShareUrl,
  type ShareApi,
  ShareApiError,
} from './share-api';

type ExpiryPreset = 'never' | '7d' | '30d';

const DAY_MS = 24 * 60 * 60 * 1000;

function inferPreset(share: DocumentShareView | null | undefined): ExpiryPreset {
  if (!share?.expiresAt) return 'never';
  const remainingMs = Date.parse(share.expiresAt) - Date.now();
  if (Number.isNaN(remainingMs)) return 'never';
  return remainingMs <= 14 * DAY_MS ? '7d' : '30d';
}

function buildExpiryRequest(preset: ExpiryPreset) {
  if (preset === 'never') {
    return { expirationPolicy: 'never' as const };
  }
  const days = preset === '7d' ? 7 : 30;
  return {
    expirationPolicy: 'until' as const,
    expiresAt: new Date(Date.now() + days * DAY_MS).toISOString(),
  };
}

function statusMeta(share: DocumentShareView | null): { label: string; tone: 'success' | 'warning' | 'neutral' } {
  if (!share) return { label: '未分享', tone: 'neutral' };
  if (share.expired) return { label: '已过期', tone: 'warning' };
  if (share.enabled) return { label: '分享中', tone: 'success' };
  return { label: '已关闭', tone: 'neutral' };
}

export function DocumentShareDialog({
  open,
  onOpenChange,
  documentId,
  documentTitle,
  beforeShare,
  disabledReason,
  apiOverride,
  onShareChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  documentId: string;
  documentTitle: string;
  beforeShare?: (() => Promise<number>) | undefined;
  disabledReason?: string | undefined;
  apiOverride?: ShareApi | undefined;
  onShareChange?: ((share: DocumentShareView | null) => void) | undefined;
}) {
  const client = useBackendClient();
  const queryClient = useContext(QueryClientContext);
  const api = useMemo(() => apiOverride ?? createShareApi(client), [apiOverride, client]);
  const [share, setShare] = useState<DocumentShareView | null>(
    () => queryClient?.getQueryData<DocumentShareView | null>(documentShareQueryKey(documentId)) ?? null,
  );
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [reloadNonce, setReloadNonce] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState(false);
  const [copied, setCopied] = useState(false);
  const [confirmAction, setConfirmAction] = useState<'rotate' | 'delete' | null>(null);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const refetchShare = useCallback(() => setReloadNonce(n => n + 1), []);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setLoading(true);
    setLoadError('');
    void api
      .get(documentId, controller.signal)
      .then(value => {
        if (controller.signal.aborted) return;
        setShare(value);
        queryClient?.setQueryData(documentShareQueryKey(documentId), value);
      })
      .catch(err => {
        if (!controller.signal.aborted) {
          setLoadError(err instanceof Error ? err.message : '无法读取分享状态');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [api, documentId, open, queryClient, reloadNonce]);

  const live = isShareLive(share);
  const status = statusMeta(share);
  const shareUrl = share ? resolveShareUrl(share) : '';
  const activePreset = inferPreset(share);

  useEffect(() => {
    if (!open) {
      setError('');
      setConflict(false);
      setCopied(false);
      setConfirmAction(null);
    }
  }, [open]);

  useEffect(
    () => () => {
      if (copyTimer.current) clearTimeout(copyTimer.current);
    },
    [],
  );

  const syncShare = (next: DocumentShareView | null) => {
    setShare(next);
    queryClient?.setQueryData(documentShareQueryKey(documentId), next);
    void queryClient?.invalidateQueries({ queryKey: documentSharesQueryKey });
    onShareChange?.(next);
  };

  const runMutation = async (fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError('');
    setConflict(false);
    setConfirmAction(null);
    try {
      await fn();
    } catch (err) {
      if (err instanceof ShareApiError && err.status === 409) {
        setConflict(true);
        setError('分享配置已在其他窗口更新，请重新读取后重试。');
      } else {
        setError(err instanceof Error ? err.message : '操作失败，请稍后重试。');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleToggle = (nextEnabled: boolean) => {
    if (nextEnabled && disabledReason) {
      setError(disabledReason);
      return;
    }
    void runMutation(async () => {
      if (nextEnabled && beforeShare) {
        await beforeShare();
      }
      const policyBody = !share
        ? { expirationPolicy: 'never' as const }
        : nextEnabled && share.expired
          ? { expirationPolicy: 'never' as const }
          : { expirationPolicy: 'keep' as const };
      const saved = await api.upsert(documentId, {
        enabled: nextEnabled,
        ...policyBody,
        baseRevision: share?.revision ?? 0,
      });
      syncShare(saved);
      notify({
        topic: 'document-share',
        tone: 'success',
        message: nextEnabled ? '已开启分享链接' : '已关闭分享链接',
      });
    });
  };

  const handleExpiryChange = (preset: ExpiryPreset) => {
    if (!share) return;
    if (disabledReason && (share.enabled || share.expired)) {
      setError(disabledReason);
      return;
    }
    void runMutation(async () => {
      const shouldEnable = share.enabled || share.expired;
      if (shouldEnable && beforeShare) {
        await beforeShare();
      }
      const saved = await api.upsert(documentId, {
        enabled: shouldEnable,
        ...buildExpiryRequest(preset),
        baseRevision: share.revision,
      });
      syncShare(saved);
      notify({
        topic: 'document-share',
        tone: 'success',
        message: preset === 'never' ? '已设为永久有效' : `已设为 ${preset === '7d' ? '7 天' : '30 天'}内有效`,
      });
    });
  };

  const handleRotate = () => {
    if (!share) return;
    void runMutation(async () => {
      const rotated = await api.rotate(documentId, share.revision);
      syncShare(rotated);
      notify({ topic: 'document-share', tone: 'success', message: '已重置分享链接，旧链接立即失效' });
    });
  };

  const handleDelete = () => {
    if (!share) return;
    void runMutation(async () => {
      await api.remove(documentId);
      syncShare(null);
      notify({ topic: 'document-share', tone: 'success', message: '已删除分享链接' });
    });
  };

  const handleCopy = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      if (copyTimer.current) clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopied(false), 2000);
      notify({ topic: 'document-share-copy', tone: 'success', message: '分享链接已复制' });
    } catch {
      setError('无法访问剪贴板，请手动选中上方链接复制。');
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[468px]">
        <DialogHeader>
          <div className="flex items-center gap-2 pr-6">
            <DialogTitle>分享文章</DialogTitle>
            <Badge tone={status.tone}>{status.label}</Badge>
          </div>
          <DialogDescription className="truncate">{documentTitle.trim() || '未命名页面'}</DialogDescription>
        </DialogHeader>

        {loading ? (
          <LoadingPlaceholder compact label="正在读取分享状态…" />
        ) : loadError ? (
          <div className="grid gap-3 py-2">
            <InlineNotice tone="error">{loadError}</InlineNotice>
            <div>
              <Button variant="secondary" size="sm" onClick={refetchShare}>
                重新读取
              </Button>
            </div>
          </div>
        ) : (
          <div className="grid gap-4 py-1">
            <div className="flex items-start justify-between gap-4 rounded-kb-tile border-[0.5px] border-kb-hairline bg-kb-well/60 px-3.5 py-3">
              <div className="min-w-0">
                <p className="m-0 text-[13.5px] font-medium text-kb-ink">通过链接只读访问</p>
                <p className="mt-1 mb-0 text-[12px] leading-relaxed text-kb-ink-2">
                  拿到链接的人无需登录即可阅读最新保存的内容；页面独立呈现，不含博客或知识库入口。
                </p>
              </div>
              <Switch
                aria-label="开启文章分享链接"
                checked={live}
                disabled={busy || (!live && Boolean(disabledReason))}
                onCheckedChange={handleToggle}
                className="mt-0.5"
              />
            </div>

            {disabledReason && !live && <InlineNotice tone="info">{disabledReason}</InlineNotice>}

            {share && (
              <>
                <div className="grid gap-2">
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      readOnly
                      aria-label="文章分享链接"
                      value={shareUrl}
                      onFocus={event => event.currentTarget.select()}
                      className={cn(
                        'h-9 min-w-0 flex-1 rounded-kb-control border-[0.5px] border-kb-hairline bg-kb-well px-3 font-kb-mono text-[12px] outline-none focus:border-kb-amber',
                        live ? 'text-kb-ink' : 'text-kb-ink-3 line-through',
                      )}
                    />
                    <Button
                      type="button"
                      variant={live ? 'primary' : 'secondary'}
                      size="sm"
                      disabled={busy || !live}
                      onClick={() => void handleCopy()}
                      className="h-9 shrink-0 px-3"
                    >
                      {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                      {copied ? '已复制' : '复制'}
                    </Button>
                    <Tooltip content="在新标签页打开">
                      {live ? (
                        <Button asChild size="sm" variant="ghost" className="size-9 shrink-0 p-0">
                          <a
                            href={shareUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label="在新标签页打开分享链接"
                          >
                            <ExternalLink size={15} aria-hidden="true" />
                          </a>
                        </Button>
                      ) : (
                        <IconButton
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled
                          className="size-9 shrink-0"
                          label="在新标签页打开分享链接"
                          icon={<ExternalLink size={15} aria-hidden="true" />}
                        />
                      )}
                    </Tooltip>
                  </div>
                  {share.expired ? (
                    <p className="m-0 text-[12px] text-kb-warning">链接已过期，可点击上方开关或下方有效期重新开启。</p>
                  ) : !share.enabled ? (
                    <p className="m-0 text-[12px] text-kb-ink-3">链接当前已关闭，访客打开将显示已失效。</p>
                  ) : null}
                </div>

                <div className="grid gap-2">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[12.5px] font-medium text-kb-ink">链接有效期</span>
                    <Segmented<ExpiryPreset>
                      size="sm"
                      aria-label="链接有效期"
                      value={activePreset}
                      onValueChange={handleExpiryChange}
                      options={[
                        { value: 'never', label: '永久有效', disabled: busy },
                        { value: '7d', label: '7 天', disabled: busy },
                        { value: '30d', label: '30 天', disabled: busy },
                      ]}
                    />
                  </div>
                  <p className="m-0 text-[12px] text-kb-ink-2">
                    {share.expiresAt
                      ? `${share.expired ? '已于' : '将于'} ${formatLocalDateTime24(share.expiresAt, 'zh-CN')} 失效`
                      : '当前无自动过期时间，可随时手动关闭或重置链接。'}
                  </p>
                </div>

                {confirmAction && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-kb-tile border-[0.5px] border-kb-danger/30 bg-kb-danger-tint px-3 py-2.5 text-[12.5px] text-kb-danger">
                    <span>
                      {confirmAction === 'rotate'
                        ? '重置后将生成全新地址，旧链接立即失效。'
                        : '删除后该文章的分享记录将被清除，链接立即失效。'}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={busy}
                        onClick={() => setConfirmAction(null)}
                      >
                        取消
                      </Button>
                      <Button
                        type="button"
                        variant="danger"
                        size="sm"
                        disabled={busy}
                        onClick={confirmAction === 'rotate' ? handleRotate : handleDelete}
                      >
                        {confirmAction === 'rotate' ? '确认重置' : '确认删除'}
                      </Button>
                    </div>
                  </div>
                )}
              </>
            )}

            {error && (
              <InlineNotice tone="error">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>{error}</span>
                  {conflict && (
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setError('');
                        setConflict(false);
                        refetchShare();
                      }}
                    >
                      重新读取
                    </Button>
                  )}
                </div>
              </InlineNotice>
            )}
          </div>
        )}

        <DialogFooter className="border-t border-kb-hairline pt-3 sm:justify-between">
          {share ? (
            <div className="flex items-center gap-1">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => setConfirmAction('rotate')}
              >
                <RefreshCw size={14} aria-hidden="true" />
                重置链接
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="text-kb-danger hover:text-kb-danger"
                disabled={busy}
                onClick={() => setConfirmAction('delete')}
              >
                <Trash2 size={14} aria-hidden="true" />
                删除
              </Button>
            </div>
          ) : (
            <span />
          )}
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
            完成
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ShareAction({
  documentId,
  title,
  beforeShare,
  disabledReason,
  apiOverride,
}: {
  documentId: string;
  title: string;
  beforeShare: () => Promise<number>;
  disabledReason?: string | undefined;
  apiOverride?: ShareApi | undefined;
}) {
  const client = useBackendClient();
  const actionSlot = useContext(PageActionSlotContext);
  const queryClient = useContext(QueryClientContext);
  const api = useMemo(() => apiOverride ?? createShareApi(client), [apiOverride, client]);
  const [open, setOpen] = useState(false);
  const [share, setShare] = useState<DocumentShareView | null>(
    () => queryClient?.getQueryData<DocumentShareView | null>(documentShareQueryKey(documentId)) ?? null,
  );

  useEffect(() => {
    const controller = new AbortController();
    void api
      .get(documentId, controller.signal)
      .then(value => {
        if (controller.signal.aborted) return;
        setShare(value);
        queryClient?.setQueryData(documentShareQueryKey(documentId), value);
      })
      .catch(() => {
        /* non-critical indicator read */
      });
    return () => controller.abort();
  }, [api, documentId, queryClient]);

  const live = isShareLive(share);

  const desktopTrigger = (
    <Tooltip content={live ? '分享链接（已开启）' : '分享链接'}>
      <IconButton
        type="button"
        variant="glass"
        size="lg"
        className={cn('relative size-9', live && 'text-kb-amber')}
        label="分享文章"
        aria-pressed={live}
        icon={
          <>
            <Share2 size={17} aria-hidden="true" />
            {live && (
              <span
                aria-hidden="true"
                data-share-active-dot=""
                className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-kb-amber"
              />
            )}
          </>
        }
        onClick={() => setOpen(true)}
      />
    </Tooltip>
  );

  const mobileMenuTrigger = (
    <Button
      type="button"
      variant="ghost"
      className={cn(documentPageMenuItemClass, 'md:hidden')}
      onClick={() => setOpen(true)}
    >
      <Share2 aria-hidden="true" />
      <span>分享链接</span>
      {live && (
        <span className="ml-auto inline-flex items-center gap-1 text-[11px] font-medium text-kb-amber">
          <span aria-hidden="true" className="size-1.5 rounded-full bg-kb-amber" />
          分享中
        </span>
      )}
    </Button>
  );

  return (
    <>
      {actionSlot ? (
        <>
          <PageActionTrigger slot="topBar">{desktopTrigger}</PageActionTrigger>
          <PageActionTrigger>{mobileMenuTrigger}</PageActionTrigger>
        </>
      ) : (
        desktopTrigger
      )}
      <DocumentShareDialog
        open={open}
        onOpenChange={setOpen}
        documentId={documentId}
        documentTitle={title}
        beforeShare={beforeShare}
        disabledReason={disabledReason}
        apiOverride={api}
        onShareChange={setShare}
      />
    </>
  );
}
