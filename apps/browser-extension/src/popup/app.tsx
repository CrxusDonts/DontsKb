import type { CaptureInput } from '@dontskb/sdk';
import { Button } from '@dontskb/ui/kit/button';
import { Input } from '@dontskb/ui/kit/input';
import { Textarea } from '@dontskb/ui/kit/textarea';
import { useEffect, useRef, useState } from 'react';
import type { ExtensionAuth } from '../auth';
import type { CaptureJob } from '../capture-queue';
import type { CaptureBinding, ExtensionMessage, Reply } from '../messages';
import { type PageMetadata, parseTagsText, readTabMetadata, toCaptureInput } from '../page-metadata';
import { normalizeServer, serverPermission } from '../server';

type Status = Awaited<ReturnType<ExtensionAuth['status']>> & { pendingCount?: number };
export async function request<T>(message: ExtensionMessage): Promise<T> {
  const reply = (await chrome.runtime.sendMessage(message)) as Reply<T>;
  if (!reply?.ok) throw new Error(reply?.errorCode ?? 'REQUEST_FAILED');
  return reply.data;
}
function jobLabel(job: CaptureJob) {
  if (job.state === 'succeeded') return '已收藏';
  if (job.errorCode === 'LOGIN_REQUIRED') return '重新连接后继续保存';
  if (job.state === 'failed') return '保存未完成，内容已保留';
  if (job.state === 'unknown') return '结果待确认，内容已保留';
  return '正在保存…';
}
function saveErrorMessage(code: string): string {
  switch (code) {
    case 'CAPTURE_BINDING_MISMATCH':
      return '连接已更改，请切回原服务器和账号后重试。';
    case 'INVALID_TAG':
      return '标签格式无效：每个标签最多 50 个字符，且不能包含空白或控制字符。';
    case 'TOO_MANY_TAGS':
      return '标签数量过多：单条收集最多支持 20 个标签。';
    case 'QUEUE_FULL':
      return '本地待保存队列已满，请先等待或重试已有待保存内容。';
    case 'ENTRY_TOO_LONG':
      return '追记过长，请精简到 10000 字以内后重试。';
    case 'SELECTION_TOO_LONG':
      return '选区过长，请收集少于 20000 字的内容。';
    case 'PAGE_UNAVAILABLE':
      return '这个页面暂时无法收集。请打开普通网页后再试。';
    default:
      return '保存结果尚未确认，请重试。重试会使用同一条内容。';
  }
}
function jobTitle(item: CaptureJob) {
  return (
    item.input?.title ||
    item.input?.clientSnapshot?.title ||
    item.input?.rawText?.slice(0, 80) ||
    item.input?.sourceUrl ||
    '链接'
  );
}
function openCard(job: CaptureJob) {
  if (job.receipt)
    void chrome.tabs.create({
      url: new URL(`/captures/${encodeURIComponent(job.receipt.id)}`, job.server).href,
    });
}
export function App() {
  const [status, setStatus] = useState<Status | null>(null);
  const [server, setServer] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [page, setPage] = useState<PageMetadata | null>(null);
  const [pageError, setPageError] = useState('');
  const [entry, setEntry] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [saving, setSaving] = useState(false);
  const [job, setJob] = useState<CaptureJob | null>(null);
  const [jobs, setJobs] = useState<CaptureJob[]>([]);
  const frozen = useRef<CaptureInput | null>(null);
  const frozenOwner = useRef<CaptureBinding | null>(null);
  const jobId = useRef<string | null>(null);
  const entryRef = useRef<HTMLTextAreaElement>(null);
  const openRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    let alive = true;
    let updating = false;
    const update = async () => {
      if (updating) return;
      updating = true;
      try {
        const next = await request<Status>({ type: 'GET_STATUS' });
        const recent = await request<CaptureJob[]>({ type: 'LIST_JOBS' });
        if (alive) {
          setStatus(next);
          setServer(value => value || next.server || '');
          setJobs(recent);
          if (jobId.current) setJob(recent.find(item => item.id === jobId.current) ?? null);
        }
      } catch {
        if (alive) setError('暂时无法连接扩展后台，请重新打开。');
      } finally {
        updating = false;
      }
    };
    void update();
    // Opening the action popup is the explicit gesture granting activeTab.
    void chrome.tabs
      .query({ active: true, currentWindow: true })
      .then(async tabs => {
        const id = tabs[0]?.id;
        if (id === undefined) throw new Error('PAGE_UNAVAILABLE');
        const metadata = await readTabMetadata(id);
        toCaptureInput({ ...metadata, selection: null }, '', crypto.randomUUID());
        if (alive) setPage({ ...metadata, selection: null });
      })
      .catch(() => {
        if (alive) setPageError('这个页面暂时无法收集。请打开普通网页后再试。');
      });
    const timer = setInterval(() => void update(), 800);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);
  useEffect(() => {
    if (page && status?.state === 'active') entryRef.current?.focus();
  }, [page, status?.state]);
  useEffect(() => {
    if (job?.state === 'succeeded' && job.id === jobId.current) openRef.current?.focus();
  }, [job?.state, job?.id]);
  async function login() {
    setBusy(true);
    setError('');
    try {
      const normalized = normalizeServer(server);
      const granted = await chrome.permissions.request(serverPermission(normalized));
      if (!granted) {
        setError('需要允许访问这台服务器，才能连接收集箱。');
        return;
      }
      setStatus(await request<Status>({ type: 'START_LOGIN', server: normalized }));
    } catch {
      setError('连接失败。请使用服务器的 HTTPS 首页地址后重试。');
    } finally {
      setBusy(false);
    }
  }
  async function restorePermission() {
    if (!status?.server) return;
    setBusy(true);
    setError('');
    try {
      const granted = await chrome.permissions.request(serverPermission(status.server));
      if (!granted) {
        setError('尚未允许访问，已保存的内容会继续保留。');
        return;
      }
      setStatus(await request<Status>({ type: 'GET_STATUS' }));
    } catch {
      setError('暂时无法恢复访问，请重试。');
    } finally {
      setBusy(false);
    }
  }
  async function logout() {
    setBusy(true);
    try {
      setStatus(await request<Status>({ type: 'LOGOUT' }));
      setJob(null);
      setJobs([]);
    } catch {
      setError('退出尚未确认，请重试。');
    } finally {
      setBusy(false);
    }
  }
  async function save() {
    if (!page || saving) return;
    setSaving(true);
    setError('');
    const alreadyFrozen = frozen.current !== null;
    try {
      if (!status?.server || !status.identity) throw new Error('CAPTURE_BINDING_MISMATCH');
      const owner = { server: status.server, identity: status.identity };
      if (frozenOwner.current && JSON.stringify(frozenOwner.current) !== JSON.stringify(owner))
        throw new Error('CAPTURE_BINDING_MISMATCH');
      const input =
        frozen.current ?? toCaptureInput(page, { entry, tags: parseTagsText(tagsText) }, crypto.randomUUID());
      frozenOwner.current ??= structuredClone(owner);
      frozen.current ??= input;
      const next = await request<CaptureJob>({
        type: 'CAPTURE_CURRENT_PAGE',
        input: frozen.current,
        expected: frozenOwner.current,
      });
      jobId.current = next.id;
      setJob(next);
    } catch (error) {
      const code = error instanceof Error ? error.message : '';
      if (
        !alreadyFrozen &&
        [
          'INVALID_TAG',
          'TOO_MANY_TAGS',
          'ENTRY_TOO_LONG',
          'SELECTION_TOO_LONG',
          'PAGE_UNAVAILABLE',
          'INVALID_MESSAGE',
        ].includes(code)
      ) {
        frozen.current = null;
        frozenOwner.current = null;
      }
      setError(saveErrorMessage(code));
    } finally {
      setSaving(false);
    }
  }
  async function retry(target: CaptureJob) {
    setBusy(true);
    setError('');
    try {
      if (!status?.server || !status.identity) throw new Error('CAPTURE_BINDING_MISMATCH');
      const next = await request<CaptureJob>({
        type: 'RETRY_JOB',
        id: target.id,
        expected: { server: status.server, identity: status.identity },
      });
      if (target.id === jobId.current) setJob(next);
      setJobs(items => items.map(item => (item.id === next.id ? next : item)));
    } catch {
      setError('暂时无法重试。请确认服务器连接和原账号，内容已保留。');
    } finally {
      setBusy(false);
    }
  }
  const available = status?.state === 'active';
  return (
    <main className="min-h-screen bg-linear-to-br from-kb-shell-from to-kb-shell-to p-5 font-kb-ui text-[13px] text-kb-fg [&_p]:my-2 [&_p]:break-words [&_h2]:my-2 [&_h2]:break-words [&_h2]:text-[18px] [&_h2]:font-semibold [&_label]:mb-2 [&_label]:block">
      <header className="mb-5 flex items-center gap-3">
        <img src="../../icons/32.png" alt="" width="28" height="28" />
        <div>
          <h1 className="m-0 text-xl font-semibold">收集箱</h1>
          <p className="text-kb-fg-muted">留住链接与片刻想法</p>
        </div>
      </header>
      {available && (
        <section aria-label="收藏当前页">
          <div className="mb-5 min-h-28 rounded-kb-card border border-kb-line bg-kb-surface p-4 shadow-kb-card">
            <p className="text-kb-fg-muted">
              {page
                ? [page.siteName || new URL(page.url).hostname, page.author].filter(Boolean).join(' · ')
                : '当前页面'}
            </p>
            <h2>{page?.title || (page ? new URL(page.url).hostname : '准备收集…')}</h2>
            <p className="max-h-18 overflow-auto text-kb-fg-muted">{page?.url}</p>
            {page?.readableMarkdown && <p className="text-xs text-kb-fg-muted">已提取网页正文快照</p>}
            {pageError && <p role="status">{pageError}</p>}
          </div>
          <label htmlFor="entry">追记（可选）</label>
          <Textarea
            id="entry"
            className="text-base"
            ref={entryRef}
            value={entry}
            rows={3}
            maxLength={10000}
            onChange={event => setEntry(event.target.value)}
            disabled={saving || !!frozen.current}
            placeholder="为什么想留下它？"
          />
          <label htmlFor="tags" className="mt-3">
            标签（可选）
          </label>
          <Input
            id="tags"
            className="text-base"
            type="text"
            value={tagsText}
            onChange={event => setTagsText(event.target.value)}
            disabled={saving || !!frozen.current}
            placeholder="用空格或逗号分隔，如：阅读, AI"
          />
          <Button
            variant="primary"
            className="mt-3 min-h-11 w-full"
            type="button"
            disabled={!page || saving || !!job}
            onClick={() => void save()}
          >
            {saving ? '正在保存…' : job ? jobLabel(job) : frozen.current ? '重试收藏' : '收藏'}
          </Button>
          <div className="min-h-18" role="status" aria-live="polite">
            <span className="sr-only">{job ? jobLabel(job) : saving ? '正在保存…' : ''}</span>
            {job?.state === 'succeeded' && (
              <Button
                className="mt-3 min-h-11 w-full"
                ref={openRef}
                variant="secondary"
                type="button"
                onClick={() => openCard(job)}
              >
                打开卡片
              </Button>
            )}
            {job && ['unknown', 'failed'].includes(job.state) && (
              <Button
                className="mt-3 min-h-11 w-full"
                variant="secondary"
                type="button"
                disabled={busy}
                onClick={() => void retry(job)}
              >
                重试保存
              </Button>
            )}
            {job?.state === 'queued' && <p>内容已加入队列，关闭弹窗后仍会继续保存。</p>}
          </div>
        </section>
      )}
      {status?.state === 'permission_missing' ? (
        <section>
          <p>服务器访问权限已关闭</p>
          <p className="server">{status.server}</p>
          <p>重新允许后会继续保存，原来的连接和队列会保留。</p>
          <Button
            variant="primary"
            className="mt-3 min-h-11 w-full"
            type="button"
            disabled={busy}
            onClick={() => void restorePermission()}
          >
            重新允许访问
          </Button>
        </section>
      ) : (
        !available && (
          <section>
            <label htmlFor="server">你的 DontsKb 服务器</label>
            <Input
              id="server"
              className="text-base"
              type="url"
              placeholder="https://kb.example.com"
              value={server}
              onChange={event => setServer(event.target.value)}
              autoComplete="url"
              disabled={busy}
            />
            <Button
              variant="primary"
              className="mt-3 min-h-11 w-full"
              type="button"
              onClick={() => void login()}
              disabled={busy}
            >
              {busy ? '正在连接…' : status?.state === 'recovery_required' || status?.login ? '重新连接' : '连接收集箱'}
            </Button>
            {status?.login && (
              <p role="status">
                请在打开的页面确认授权。确认码 <strong>{status.login.userCode}</strong>
              </p>
            )}
            {status?.errorCode && <p role="status">授权未完成，请重新连接。</p>}
          </section>
        )
      )}
      {!!jobs.filter(item => item.id !== job?.id).length && (
        <section className="mt-4 border-t border-kb-line pt-4" aria-label="最近收集">
          <h2>最近收集</h2>
          <ul className="m-0 max-h-70 list-none overflow-y-auto p-0">
            {jobs
              .filter(item => item.id !== job?.id)
              .map(item => (
                <li key={item.id} className="border-b border-kb-line py-3">
                  <p className="font-semibold">{jobTitle(item)}</p>
                  <p>{jobLabel(item)}</p>
                  {item.state === 'succeeded' ? (
                    <Button
                      className="mt-3 min-h-11 w-full"
                      variant="secondary"
                      type="button"
                      onClick={() => openCard(item)}
                    >
                      打开卡片
                    </Button>
                  ) : (
                    <Button
                      className="mt-3 min-h-11 w-full"
                      variant="secondary"
                      type="button"
                      disabled={busy || !available || item.state === 'sending'}
                      onClick={() => void retry(item)}
                    >
                      重试
                    </Button>
                  )}
                </li>
              ))}
          </ul>
        </section>
      )}
      <p className="my-2 min-h-6 text-kb-danger" role="status" aria-live="polite">
        {error}
      </p>
      {available && (
        <details>
          <summary className="min-h-11 cursor-pointer py-2.5 text-kb-fg-muted">连接设置</summary>
          <p className="text-kb-fg-muted">已连接 · {status.server}</p>
          <Button
            className="mt-3 min-h-11 w-full"
            variant="secondary"
            type="button"
            onClick={() => void logout()}
            disabled={busy}
          >
            退出连接
          </Button>
        </details>
      )}
    </main>
  );
}
