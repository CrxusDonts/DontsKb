import { backendData } from '@dontskb/api-client';
import { Button } from '@dontskb/ui/kit/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@dontskb/ui/kit/dialog';
import { invoke } from '@tauri-apps/api/core';
import { useEffect, useRef, useState } from 'react';
import { useBackendClient } from '../../../app/providers';
import { getPlatform } from '../../../platform/runtime';
import { InlineNotice } from '../../../ui/inline-notice';
import { notify } from '../../../ui/notifications';
import { createAssetApi } from '../../assets/asset-api';
import { authSession } from '../../auth/auth-client';
import { createCaptureWriterApi, notifyCaptureCreated } from '../capture-api';
import { type MobileShare, type MobileShareCheckpoint, submitMobileShare } from './mobile-share';

/** Native inbox stays durable before login; nothing is sent without confirmation. */
export function MobileShareInbox() {
  const client = useBackendClient();
  const [share, setShare] = useState<MobileShare | null>(null);
  const [identity, setIdentity] = useState<{ owner: string; label: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef(false);
  const dismissed = useRef(new Set<string>());
  const activeGuard = useRef<() => boolean>(() => false);

  useEffect(() => {
    if (getPlatform().kind !== 'mobile') return;
    let disposed = false;
    let loading = false;
    let reread = false;
    const read = async () => {
      if (loading || pending.current || disposed) return;
      loading = true;
      const current = authSession.createSessionGuard();
      let accountConfirmed = false;
      try {
        const data = backendData(await client.GET('/api/v1/auth/me', {}));
        if (!data?.id || disposed || !current()) return;
        const owner = `backend-v1:${data.id}`;
        accountConfirmed = true;
        const result = await invoke<{ shares: MobileShare[] }>('mobile_list_shares', { owner });
        if (disposed || !current()) return;
        const next = result.shares.find(
          item => !dismissed.current.has(item.id) && (item.owner === null || item.owner === owner),
        );
        activeGuard.current = current;
        setIdentity({ owner, label: getPlatform().apiOrigin });
        setShare(next ?? null);
      } catch {
        if (accountConfirmed && !disposed && current()) {
          notify({
            topic: 'mobile-share-read',
            message: '无法读取待提交分享，本机内容仍保留。',
            tone: 'error',
            onRetry: () => {
              void read();
            },
          });
        }
      } finally {
        loading = false;
        if (reread && !disposed) {
          reread = false;
          void read();
        }
      }
    };
    const refresh = () => {
      if (loading) {
        reread = true;
        return;
      }
      void read();
    };
    const reopen = () => {
      dismissed.current.clear();
      refresh();
    };
    window.addEventListener('dontskb:mobile-shares', refresh);
    window.addEventListener('dontskb:mobile-shares-open', reopen);
    const unsubscribe = authSession.subscribe(event => {
      if (event === 'signed-out') {
        dismissed.current.clear();
        activeGuard.current = () => false;
        setShare(null);
        setIdentity(null);
      } else refresh();
    });
    refresh();
    return () => {
      disposed = true;
      unsubscribe();
      window.removeEventListener('dontskb:mobile-shares', refresh);
      window.removeEventListener('dontskb:mobile-shares-open', reopen);
    };
  }, [client]);

  if (!share || !identity || getPlatform().kind !== 'mobile') return null;
  const close = () => {
    if (busy) return;
    dismissed.current.add(share.id);
    setShare(null);
  };
  const save = async () => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    const ownedShare = share;
    const current = activeGuard.current;
    try {
      const assets = createAssetApi(client);
      const writer = createCaptureWriterApi(client);
      await submitMobileShare(ownedShare, {
        owner: identity.owner,
        isCurrent: current,
        persist: (id, owner, submission: MobileShareCheckpoint) =>
          invoke('mobile_update_share', { id, owner, submission }),
        complete: (id, owner) => invoke('mobile_complete_share', { id, owner }),
        readFile: async (id, fileId) => {
          const result = await invoke<{ base64: string }>('mobile_read_share_file', {
            id,
            fileId,
            owner: identity.owner,
          });
          const item = ownedShare.files.find(file => file.id === fileId)!;
          const binary = atob(result.base64);
          const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
          return new File([bytes], item.name, { type: item.mimeType });
        },
        upload: assets.upload,
        create: writer.create,
      });
      if (current()) {
        setShare(null);
        notifyCaptureCreated();
        notify({ topic: 'mobile-share', message: '已保存到收集箱。', tone: 'success' });
      }
    } catch (caught) {
      if (current()) setError(caught instanceof Error ? caught.message : '提交失败，分享内容已保留。');
    } finally {
      pending.current = false;
      setBusy(false);
      // Reload the native checkpoint before any retry, including unknown receipt results.
      window.dispatchEvent(new Event('dontskb:mobile-shares'));
    }
  };
  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open) close();
      }}
    >
      <DialogContent
        className="kb-reading-sheet rounded-kb-hero-panel max-md:inset-0 max-md:h-dvh max-md:max-h-dvh max-md:w-full max-md:max-w-none max-md:translate-x-0 max-md:translate-y-0 max-md:rounded-none"
        onEscapeKeyDown={event => {
          if (busy) event.preventDefault();
        }}
        onPointerDownOutside={event => {
          if (busy) event.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle>收集分享内容</DialogTitle>
          <DialogDescription>保存到当前知识库：{identity.label}</DialogDescription>
        </DialogHeader>
        {share.title && <p className="m-0 font-semibold text-kb-ink">{share.title}</p>}
        <pre className="m-0 max-h-[40dvh] overflow-auto rounded-kb-tile border-[0.5px] border-kb-hairline bg-kb-well/65 p-3.5 whitespace-pre-wrap font-kb-ui text-[13px] leading-relaxed text-kb-ink [overflow-wrap:anywhere]">
          {share.text}
        </pre>
        {share.files.length > 0 && (
          <ul className="m-0 grid list-none gap-1 rounded-kb-tile border-[0.5px] border-kb-hairline bg-kb-well/50 p-3 text-xs text-kb-ink-2">
            {share.files.map(file => (
              <li key={file.id} className="truncate">
                {file.name}
              </li>
            ))}
          </ul>
        )}
        <p className="m-0 text-sm text-kb-ink-2">内容已保留在本机，确认后提交。</p>
        {error && <InlineNotice tone="error">{error}</InlineNotice>}
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="ghost" disabled={busy} onClick={close}>
            稍后
          </Button>
          <Button variant="primary" busy={busy} aria-label={busy ? '正在保存…' : undefined} onClick={() => void save()}>
            保存到收集箱
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
