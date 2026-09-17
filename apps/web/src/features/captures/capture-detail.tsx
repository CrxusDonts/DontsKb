import { ArrowLeftIcon, DotsThreeIcon } from '@phosphor-icons/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { useApiClient } from '../../app/providers';
import { Button } from '../../ui/button';
import { confirmAction } from '../../ui/confirm-action';
import { useLogoutDeparture } from '../auth/logout-button';
import {
  type Capture,
  type CaptureDetailApi,
  type CaptureReceipt,
  CaptureRevisionConflictError,
  captureKeys,
  useCaptureDetailApi,
} from './capture-api';
import {
  type CapturePosition,
  removeCaptureFromLists,
  restoreCapturePositions,
  updateCaptureCaches,
} from './capture-cache';
import { CaptureImage, captureKindLabels, captureSourceLabels } from './capture-card';
import { createCaptureDocumentApi } from './capture-document-api';
import { CaptureDocumentDialog } from './capture-document-dialog';
import { type CaptureUndo, CaptureUndoNotice, captureUndoKey } from './capture-undo';
import './capture-detail.css';

export function CaptureDetail({
  id,
  api: override,
  onBack,
}: {
  id: string;
  api?: CaptureDetailApi;
  onBack: () => void;
}) {
  const api = useCaptureDetailApi(override);
  const detail = useQuery({
    queryKey: captureKeys.detail(id),
    queryFn: ({ signal }) => api.get(id, signal),
    refetchOnWindowFocus: false,
  });
  return (
    <section className="capture-detail" aria-label="卡片详情">
      <Button
        className="min-h-11 leading-normal capture-back"
        type="button"
        aria-label="返回收集箱"
        title="返回收集箱"
        onClick={onBack}
      >
        <ArrowLeftIcon size={19} aria-hidden="true" />
      </Button>
      {detail.isPending ? <p role="status">正在加载卡片…</p> : null}
      {detail.error ? (
        <div role="alert">
          <p>{detail.error.message}</p>
          <Button className="min-h-11 leading-normal" type="button" onClick={() => void detail.refetch()}>
            重试
          </Button>
        </div>
      ) : null}
      {detail.data ? <CaptureDetailForm key={id} initial={detail.data} api={api} /> : null}
    </section>
  );
}
function CaptureDetailForm({ initial, api }: { initial: Capture; api: CaptureDetailApi }) {
  const client = useQueryClient();
  const apiClient = useApiClient();
  const [documentMode, setDocumentMode] = useState<'create' | 'link' | null>(null);
  const router = useRouter({ warn: false });
  const [capture, setCapture] = useState(initial);
  const captureRef = useRef(capture);
  captureRef.current = capture;
  const [title, setTitle] = useState(initial.userTitle ?? '');
  const [note, setNote] = useState(initial.note ?? '');
  const [busy, setBusy] = useState(false);
  const [undoBusy, setUndoBusy] = useState(false);
  const registerLogoutDeparture = useLogoutDeparture();
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [status, setStatus] = useState('');
  const positions = useRef<CapturePosition[]>([]);
  const heading = useRef<HTMLHeadingElement>(null);
  const alive = useRef(true);
  const dirty = title !== (capture.userTitle ?? '') || note !== (capture.note ?? '');
  const guard = useRef({ dirty, busy: busy || undoBusy, formBusy: busy });
  guard.current = { dirty, busy: busy || undoBusy, formBusy: busy };
  const mayLeave = useRef(async () => true);
  mayLeave.current = async () => {
    if (guard.current.busy) {
      setStatus('正在处理修改，请稍后再离开。');
      return false;
    }
    return (
      !guard.current.dirty ||
      (await confirmAction('修改尚未保存，离开将放弃本地修改。', {
        confirmLabel: '放弃修改并离开',
        cancelLabel: '继续编辑',
      }))
    );
  };
  useEffect(
    () => registerLogoutDeparture(() => mayLeave.current(), { isBusy: () => guard.current.busy }),
    [registerLogoutDeparture],
  );
  useEffect(() => {
    alive.current = true;
    window.scrollTo({ top: 0, behavior: 'instant' });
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
    updateCaptureCaches(client, next);
    if (!alive.current) return;
    setCapture(next);
    setTitle(next.userTitle ?? '');
    setNote(next.note ?? '');
    setConflict(false);
    setError(null);
  }
  async function received(receipt: CaptureReceipt, fields: Partial<Capture>) {
    const next = { ...capture, ...fields, revision: receipt.revision, previewStatus: receipt.previewStatus };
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
  async function save() {
    if (busy) return;
    setBusy(true);
    setError(null);
    setStatus('');
    try {
      const fields = { userTitle: title || null, note: note || null };
      await received(await api.update(capture.id, { baseRevision: capture.revision, ...fields }), fields);
      setStatus('修改已保存');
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
      !(await confirmAction('先放弃未保存的修改，再继续此操作。', {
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
  const sourcePreview = (
    <div className="capture-source-preview">
      {capture.sourceUrl ? (
        <a
          className="capture-source-link"
          href={capture.sourceUrl}
          target="_blank"
          rel="noopener noreferrer"
          referrerPolicy="no-referrer"
        >
          访问原始链接 <span>{capture.sourceUrl}</span>
        </a>
      ) : null}
      {capture.assetIds.length ? (
        <section aria-label="收集的图片">
          <h2>内容预览</h2>
          <div className="capture-detail-images">
            {capture.assetIds.map((assetId, index) => (
              <CaptureImage key={assetId} assetId={assetId} alt={`收集的图片 ${index + 1}`} />
            ))}
          </div>
        </section>
      ) : null}
      {capture.sourceUrl ? (
        <section aria-label="链接预览" className="capture-detail-preview">
          <h2>链接预览</h2>
          {capture.previewStatus === 'pending' ? (
            <p>正在补齐预览</p>
          ) : capture.previewStatus === 'unavailable' ? (
            <p>暂时没有预览，原始内容已保留。</p>
          ) : (
            <>
              {capture.previewImageAssetId ? (
                <CaptureImage assetId={capture.previewImageAssetId} alt="链接预览图片" />
              ) : null}
              <h3>{capture.previewTitle || '未提供标题'}</h3>
              <p>{capture.previewDescription || '未提供摘要'}</p>
              <small>{capture.previewSiteName}</small>
            </>
          )}
        </section>
      ) : null}
    </div>
  );
  return (
    <div className="capture-detail-body">
      <header className="capture-detail-header">
        <div>
          <h1 ref={heading} tabIndex={-1}>
            {capture.displayTitle}
          </h1>
          <p className="capture-detail-meta">
            {captureKindLabels[capture.kind]} · {captureSourceLabels[capture.source]} ·{' '}
            <time dateTime={capture.createdAt}>{new Date(capture.createdAt).toLocaleString('zh-CN')}</time>
          </p>
        </div>
        {!capture.trashedAt ? (
          <details className="capture-detail-more">
            <summary aria-label="更多操作" title="更多操作">
              <DotsThreeIcon size={20} aria-hidden="true" />
            </summary>
            <div>
              <Button
                className="min-h-11 leading-normal"
                type="button"
                disabled={busy}
                onClick={() => void lifecycle(false)}
              >
                移入回收站
              </Button>
            </div>
          </details>
        ) : null}
      </header>
      {capture.trashedAt ? <p className="capture-trash-state">这张卡片在回收站中</p> : null}
      {sourcePreview}
      <div className="capture-detail-fields">
        <label>
          我的标题
          <input value={title} disabled={busy || Boolean(capture.trashedAt)} onChange={e => setTitle(e.target.value)} />
        </label>
        <label>
          我的备注
          <textarea
            rows={5}
            value={note}
            disabled={busy || Boolean(capture.trashedAt)}
            onChange={e => setNote(e.target.value)}
          />
        </label>
        {!capture.trashedAt && dirty ? (
          <div className="capture-detail-actions">
            <>
              <Button
                className="min-h-11 leading-normal"
                type="button"
                variant="primary"
                disabled={busy || !dirty || [...title].length > 300 || [...note].length > 10000}
                onClick={() => void save()}
              >
                {busy ? '正在处理…' : '保存修改'}
              </Button>
              <Button
                className="min-h-11 leading-normal"
                type="button"
                disabled={busy || !dirty}
                onClick={() => {
                  setTitle(capture.userTitle ?? '');
                  setNote(capture.note ?? '');
                }}
              >
                取消修改
              </Button>
            </>
          </div>
        ) : null}
        <div className="capture-detail-actions">
          {capture.trashedAt ? (
            <Button
              className="min-h-11 leading-normal"
              type="button"
              disabled={busy}
              onClick={() => void lifecycle(true)}
            >
              恢复卡片
            </Button>
          ) : null}
        </div>
        {[...title].length > 300 || [...note].length > 10000 ? (
          <p role="alert">标题最多 300 字，备注最多 10,000 字。</p>
        ) : null}
        {error ? (
          <div role="alert">
            <p>{error}</p>
            {conflict ? (
              <div className="capture-detail-actions">
                <Button className="min-h-11 leading-normal" type="button" disabled={busy} onClick={() => void reload()}>
                  重新载入服务器版本
                </Button>
                <Button
                  className="min-h-11 leading-normal"
                  type="button"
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
            ) : null}
          </div>
        ) : null}
        <div role="status" aria-live="polite">
          {status}
        </div>
        <CaptureUndoNotice
          api={api}
          onBusyChange={setUndoBusy}
          onRestored={next => {
            if (next.id !== initial.id || guard.current.dirty || guard.current.formBusy) return;
            accept(next);
            setStatus('已恢复到收集箱');
          }}
        />
      </div>
      <section aria-label="关联页面">
        <h2>关联页面</h2>
        {(capture.documentLinks ?? []).map(link => (
          <div key={link.documentId} className="capture-detail-actions">
            {link.status === 'active' ? (
              <a href={`/documents/${link.documentId}`}>{link.title}</a>
            ) : (
              <span>{link.title}（回收站）</span>
            )}
            {!capture.trashedAt ? (
              <Button
                className="min-h-11 leading-normal"
                type="button"
                disabled={busy || dirty}
                onClick={() => {
                  setBusy(true);
                  void createCaptureDocumentApi(apiClient)
                    .unlink(capture.id, link.documentId)
                    .then(documentLinks => accept({ ...captureRef.current, documentLinks }))
                    .catch(failed)
                    .finally(() => setBusy(false));
                }}
              >
                取消关联
              </Button>
            ) : null}
          </div>
        ))}
        {!capture.trashedAt ? (
          <div className="capture-detail-actions">
            <Button
              className="min-h-11 leading-normal"
              variant="primary"
              type="button"
              disabled={busy || dirty}
              onClick={() => setDocumentMode('create')}
            >
              整理成页面
            </Button>
            <Button
              className="min-h-11 leading-normal"
              type="button"
              variant="ghost"
              disabled={busy || dirty}
              onClick={() => setDocumentMode('link')}
            >
              关联已有页面
            </Button>
          </div>
        ) : null}
        {dirty ? <p>先保存修改，再关联或整理成页面。</p> : null}
      </section>
      {documentMode ? (
        <CaptureDocumentDialog
          capture={capture}
          mode={documentMode}
          onClose={() => setDocumentMode(null)}
          onLinked={documentLinks => accept({ ...captureRef.current, documentLinks })}
          onRefresh={reload}
          onCreated={(receipt, pageTitle) => {
            accept({
              ...captureRef.current,
              revision: Math.max(captureRef.current.revision, receipt.captureRevision),
              documentLinks: [
                ...(captureRef.current.documentLinks ?? []).filter(link => link.documentId !== receipt.documentId),
                { documentId: receipt.documentId, title: pageTitle, status: 'active' },
              ],
            });
            void client.invalidateQueries({ queryKey: ['document-tree'] });
          }}
        />
      ) : null}
      <details className="capture-original-section" aria-label="原始输入">
        <summary>原始信息</summary>
        <p className="capture-original">{capture.rawText || '无文字输入'}</p>
      </details>
    </div>
  );
}
