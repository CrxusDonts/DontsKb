import { extractPlainText } from '@dontskb/editor';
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
import { Spinner } from '@dontskb/ui/kit/spinner';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@dontskb/ui/kit/tabs';
import { Tooltip, TooltipProvider } from '@dontskb/ui/kit/tooltip';
import { useBlocker } from '@tanstack/react-router';
import { Check, CheckCircle2, CircleUser, Copy, ExternalLink, RefreshCw } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useBackendClient } from '../../app/providers';
import { confirmAction } from '../../ui/confirm-action';
import { InlineNotice } from '../../ui/inline-notice';
import { LoadingPlaceholder } from '../../ui/loading-placeholder';
import { createAssetApi } from '../assets/asset-api';
import { BlogApiError, type BlogPostRecord, type BlogPreview, type BlogSiteDraft, createBlogApi } from './blog-api';
import { BlogSettingsPosts } from './blog-settings-posts';
import { BlogAvatar, BlogSiteFields } from './blog-site-fields';
import { BlogSiteOverview } from './blog-site-overview';
import { BlogSitePreviewCard } from './blog-site-preview-card';
import { BlogTagManager } from './blog-tag-manager';
import { PreviewFrame } from './preview-frame';
import { publicationStorage } from './publication-storage';
import { PublishFlow } from './publish-flow';

const emptyDraft: BlogSiteDraft = {
  siteKey: '',
  name: '',
  tagline: '',
  role: '',
  introduction: '',
  about: { type: 'doc', content: [{ type: 'paragraph', attrs: { blockId: 'about-empty' }, content: [] }] },
  avatarAssetId: null,
  links: [],
};
type ManagementTab = 'site' | 'posts' | 'tags';
type SiteStep = 'basic' | 'about' | 'preview' | 'complete';
const siteSteps = [
  { value: 'basic', label: '基本信息' },
  { value: 'about', label: '关于' },
  { value: 'preview', label: '预览' },
] as const;

export function BlogSettings({ initialTab, viewKey }: { initialTab?: ManagementTab; viewKey?: string } = {}) {
  const viewStorageKey = viewKey ? `dontskb:blog-view:v1:${viewKey}` : null;
  const restored = useMemo(() => {
    if (!viewStorageKey) return null;
    try {
      const value = JSON.parse(sessionStorage.getItem(viewStorageKey) ?? 'null');
      return value && typeof value === 'object' ? value : null;
    } catch {
      return null;
    }
  }, [viewStorageKey]);
  const client = useBackendClient();
  const api = useMemo(() => createBlogApi(client), [client]);
  const assets = useMemo(() => createAssetApi(client), [client]);
  const [tab, setTab] = useState<ManagementTab>(
    initialTab ?? (['site', 'posts', 'tags'].includes(restored?.tab) ? restored.tab : 'site'),
  );
  const [step, setStep] = useState<SiteStep>(restored?.step === 'about' ? 'about' : 'basic');
  useEffect(() => {
    if (!viewStorageKey) return;
    try {
      sessionStorage.setItem(viewStorageKey, JSON.stringify({ tab, step: step === 'about' ? 'about' : 'basic' }));
    } catch {
      /* optional view state */
    }
  }, [viewStorageKey, tab, step]);
  const [resultUrl, setResultUrl] = useState<string | null>(null);
  const resultButton = useRef<HTMLButtonElement>(null);
  const stepHeading = useRef<HTMLHeadingElement>(null);
  const focusStep = useRef(false);
  const nameInput = useRef<HTMLInputElement>(null);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [noticeTone, setNoticeTone] = useState<'error' | 'success' | 'info'>('info');
  const [busyLabel, setBusyLabel] = useState('正在处理…');
  const [draft, setDraft] = useState<BlogSiteDraft>(emptyDraft);
  const [revision, setRevision] = useState(0);
  const [origin, setOrigin] = useState<string | null>(null);
  // Only mutation receipts are shared. Each listing owns its server page and total.
  const [postChanges, setPostChanges] = useState({ revision: 0, receipts: new Map<string, BlogPostRecord>() });
  const recordPostChanges = (changed: BlogPostRecord[]) => {
    setPostChanges(previous => {
      const receipts = new Map(previous.receipts);
      for (const post of changed) {
        if ((receipts.get(post.id)?.revision ?? -1) <= post.revision) receipts.set(post.id, post);
      }
      return { revision: previous.revision + 1, receipts };
    });
  };
  const [about, setAbout] = useState('');
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [previewReady, setPreviewReady] = useState(false);
  const [preview, setPreview] = useState<BlogPreview | null>(null);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [tagBusy, setTagBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [unknown, setUnknown] = useState(false);
  const [departureOpen, setDepartureOpen] = useState(false);
  const [departureSaving, setDepartureSaving] = useState(false);
  const departure = useRef<((blocked: boolean) => void) | null>(null);
  const finishDeparture = (blocked: boolean) => {
    const resolve = departure.current;
    departure.current = null;
    setDepartureOpen(false);
    resolve?.(blocked);
  };
  const state = useRef({ draft, revision });
  state.current = { draft, revision };
  const active = useRef(false);
  const withdrawal = useRef<{ id: string; baseRevision: number; operationId: string; post: BlogPostRecord } | null>(
    null,
  );
  const flow = useMemo(
    () => new PublishFlow(async value => api.prepareSite(value), api.publish, publicationStorage('site')),
    [api],
  );
  useEffect(() => {
    return () => {
      if (copyTimer.current) clearTimeout(copyTimer.current);
    };
  }, []);
  useEffect(() => {
    if (flow.pending) {
      setUnknown(true);
      setTab('site');
      setStep('preview');
      setNoticeTone('error');
      setNotice('上次站点发布结果尚未确认，请重试。');
    }
  }, [flow]);
  useBlocker({
    disabled: !dirty && !unknown && !tagBusy,
    enableBeforeUnload: dirty || unknown || tagBusy,
    shouldBlockFn: () => {
      if (tagBusy || unknown || busy || departure.current) return true;
      if (!dirty) return false;
      return new Promise<boolean>(resolve => {
        departure.current = resolve;
        setDepartureOpen(true);
      });
    },
  });
  useEffect(() => {
    if (step === 'complete') resultButton.current?.focus();
    else if (focusStep.current) {
      stepHeading.current?.focus();
      focusStep.current = false;
    }
  }, [step]);
  const moveTo = (value: SiteStep) => {
    setNotice('');
    focusStep.current = true;
    setStep(value);
  };
  const load = async () => {
    setLoading(true);
    try {
      const config = await api.site();
      setOrigin(config.origin);
      const value = config.site?.draft ?? emptyDraft;
      setDraft(value);
      setRevision(config.site?.revision ?? 0);
      setAbout(extractPlainText(value.about));
      setDirty(false);
      setLoaded(true);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    let mounted = true;
    void load().catch(() => {
      if (mounted) {
        setNoticeTone('error');
        setNotice('无法读取博客配置，请重试。');
      }
    });
    return () => {
      mounted = false;
    };
  }, [api]);
  const change = (value: BlogSiteDraft) => {
    if (unknown) return;
    flow.invalidate();
    setPreview(null);
    setDraft(value);
    setNotice('');
    setDirty(true);
  };
  const run = async (action: () => Promise<void>, label = '正在处理…') => {
    if (active.current) return;
    active.current = true;
    setBusy(true);
    setBusyLabel(label);
    setNotice('');
    try {
      await action();
    } catch (error) {
      if (error instanceof BlogApiError && [400, 401, 404, 409, 422].includes(error.status)) {
        const wasPublication = Boolean(flow.pending);
        flow.rejected();
        if (wasPublication) moveTo('about');
        withdrawal.current = null;
        setUnknown(false);
        setPreview(null);
      }
      setUnknown(Boolean(flow.pending || withdrawal.current));
      setNoticeTone('error');
      setNotice(error instanceof Error ? error.message : '操作失败，请重试。');
    } finally {
      active.current = false;
      setBusy(false);
    }
  };
  const save = async () => {
    const result = await api.saveSite(state.current.revision, {
      ...state.current.draft,
      links: state.current.draft.links.map(link => ({ label: link.label.trim(), url: link.url.trim() })),
    });
    setRevision(result.revision);
    setDirty(false);
    return result.revision;
  };
  const next = () => {
    if (!loaded || busy || unknown) return;
    if (!draft.name.trim()) {
      setNoticeTone('error');
      setNotice('请填写站点名称。');
      nameInput.current?.focus();
      return;
    }
    moveTo('about');
  };
  const prepare = () => {
    if (!loaded || busy || unknown) return;
    if (!origin) {
      setNoticeTone('error');
      setNotice('博客地址尚未配置，请重新读取后重试。');
      return;
    }
    if (!draft.name.trim()) {
      moveTo('basic');
      setNoticeTone('error');
      setNotice('请填写站点名称。');
      return;
    }
    setPreviewReady(false);
    void run(async () => {
      const result = await flow.prepare(save);
      setPreview(result);
      moveTo('preview');
    }, '正在保存草稿并生成预览…');
  };
  const confirm = () =>
    void run(async () => {
      setUnknown(true);
      const result = await flow.confirm();
      setUnknown(false);
      setRevision(result.revision);
      setPreview(null);
      setResultUrl(result.url ?? origin);
      setDirty(false);
      moveTo('complete');
    }, '正在确认站点发布…');
  const withdraw = (post: BlogPostRecord) =>
    void run(async () => {
      if (
        !withdrawal.current &&
        !(await confirmAction(`撤回「${post.metadata.title}」后，读者将无法访问文章和其中的媒体。`, {
          title: '撤回文章？',
          confirmLabel: '撤回文章',
          cancelLabel: '保留文章',
        }))
      )
        return;
      withdrawal.current ??= { id: post.id, baseRevision: post.revision, operationId: crypto.randomUUID(), post };
      setUnknown(true);
      const request = withdrawal.current;
      const receipt = await api.withdraw(request.id, {
        baseRevision: request.baseRevision,
        operationId: request.operationId,
      });
      withdrawal.current = null;
      setUnknown(false);
      recordPostChanges([{ ...request.post, revision: receipt.revision, status: receipt.status }]);
      setNoticeTone('success');
      setNotice('文章已撤回。');
    }, '正在撤回文章…');
  const reload = () =>
    void run(async () => {
      if (
        dirty &&
        !(await confirmAction('重新读取会丢弃尚未保存的站点资料。', {
          title: '重新读取资料？',
          confirmLabel: '重新读取',
          cancelLabel: '继续编辑',
        }))
      )
        return;
      await load();
      moveTo('basic');
    }, '正在重新读取…');

  const publicBlogUrl = loaded && origin && draft.siteKey.trim() ? `${origin}/blog/${draft.siteKey.trim()}` : null;
  const statusLabel = loading
    ? '正在读取'
    : !loaded
      ? '无法读取资料'
      : dirty
        ? '有未保存的更改'
        : revision > 0
          ? '草稿已保存'
          : '尚未保存资料';

  const copyBlogUrl = async () => {
    if (!publicBlogUrl || !navigator.clipboard?.writeText) return;
    try {
      await navigator.clipboard.writeText(publicBlogUrl);
      setCopiedUrl(true);
      if (copyTimer.current) clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      /* ignore clipboard denial */
    }
  };

  return (
    <TooltipProvider>
      <div className="flex min-h-full w-full min-w-0 flex-col @container" data-blog-settings>
        <div className="mx-auto w-full max-w-[980px] min-w-0 flex-1 px-6 pt-6 pb-6 max-sm:px-4 max-sm:pt-4 max-sm:pb-4">
          <Dialog
            open={departureOpen}
            onOpenChange={open => {
              if (!open && !departureSaving) finishDeparture(true);
            }}
          >
            <DialogContent showCloseButton={false}>
              <DialogHeader>
                <DialogTitle>站点资料尚未保存</DialogTitle>
                <DialogDescription>保存草稿后可以离开，也可以继续编辑或放弃本次修改。</DialogDescription>
              </DialogHeader>
              <DialogFooter className="border-t border-kb-line pt-4">
                <Button variant="ghost" disabled={departureSaving} onClick={() => finishDeparture(true)}>
                  继续编辑
                </Button>
                <Button variant="ghost" disabled={departureSaving} onClick={() => finishDeparture(false)}>
                  放弃并离开
                </Button>
                <Button
                  variant="primary"
                  disabled={departureSaving}
                  onClick={() => {
                    setDepartureSaving(true);
                    void save()
                      .then(() => finishDeparture(false))
                      .catch(() => {
                        setNoticeTone('error');
                        setNotice('保存草稿失败，请重试。');
                        finishDeparture(true);
                      })
                      .finally(() => setDepartureSaving(false));
                  }}
                >
                  保存草稿并离开
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          <header
            className="kb-glass-panel mb-5 flex flex-col gap-4 rounded-kb-panel p-5 @2xl:flex-row @2xl:items-center @2xl:justify-between"
            aria-label="站点状态"
          >
            <div className="flex min-w-0 items-start gap-4">
              <div className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-full border-0 bg-kb-well text-kb-ink-3">
                {loaded && draft.avatarAssetId ? (
                  <BlogAvatar assetId={draft.avatarAssetId} iconSize={28} />
                ) : (
                  <CircleUser size={28} aria-hidden="true" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="m-0 font-kb-ui text-[19px] font-semibold tracking-[-0.015em] text-kb-ink">
                    {loaded ? draft.name || '个人博客' : '个人博客'}
                  </p>
                  {loaded && draft.role.trim() && <Badge tone="neutral">{draft.role.trim()}</Badge>}
                </div>
                {loaded && draft.tagline.trim() && (
                  <p className="mt-1 mb-0 break-words text-[13px] text-kb-ink-2">{draft.tagline.trim()}</p>
                )}
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <span className="break-all rounded-full border-0 bg-kb-well px-2.5 py-0.5 font-kb-mono text-[11.5px] text-kb-amber">
                    {!loaded ? '读取站点配置后显示访问地址' : publicBlogUrl || origin || '博客地址尚未配置'}
                  </span>
                  {publicBlogUrl && (
                    <>
                      <Tooltip content={copiedUrl ? '已复制' : '复制博客地址'}>
                        <IconButton
                          type="button"
                          size="sm"
                          variant="ghost"
                          label="复制博客地址"
                          icon={
                            copiedUrl ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />
                          }
                          onClick={() => void copyBlogUrl()}
                        />
                      </Tooltip>
                      <Tooltip content="在新标签页打开公开博客">
                        <Button asChild size="sm" variant="ghost" className="h-7 px-2 text-[11.5px] text-kb-ink-2">
                          <a href={publicBlogUrl} target="_blank" rel="noopener noreferrer">
                            访问博客
                            <ExternalLink size={12} aria-hidden="true" />
                          </a>
                        </Button>
                      </Tooltip>
                    </>
                  )}
                </div>
              </div>
            </div>
            <div className="flex shrink-0 flex-col items-start gap-2.5 border-0 border-t-[0.5px] border-solid border-kb-hairline pt-3 @2xl:items-end @2xl:border-t-0 @2xl:pt-0">
              <div className="inline-flex items-center gap-1.5 rounded-full border-0 bg-kb-well px-3 py-1 text-[12px] text-kb-ink-2">
                {loading ? (
                  <Spinner />
                ) : (
                  <span
                    aria-hidden="true"
                    className={cn(
                      'size-2 rounded-full',
                      !loaded
                        ? 'bg-kb-danger'
                        : dirty
                          ? 'bg-kb-warning'
                          : revision > 0
                            ? 'bg-kb-success'
                            : 'bg-kb-ink-3',
                    )}
                  />
                )}
                <span>{statusLabel}</span>
              </div>
              <BlogSiteOverview read={api.overview} revision={postChanges.revision} />
            </div>
          </header>

          <Tabs value={tab} onValueChange={value => setTab(value as ManagementTab)}>
            <TabsList variant="underline" aria-label="博客管理" className="mb-4 w-full justify-start">
              {(
                [
                  ['site', '站点资料'],
                  ['posts', '文章管理'],
                  ['tags', '标签管理'],
                ] as const
              ).map(([value, label]) => (
                <TabsTrigger key={value} value={value} disabled={busy || unknown || tagBusy}>
                  {label}
                </TabsTrigger>
              ))}
            </TabsList>

            <TabsContent value="site" forceMount hidden={tab !== 'site'} aria-label="站点资料管理">
              {step !== 'complete' && (
                <nav aria-label="站点发布步骤" className="mb-5 flex flex-wrap items-center gap-2">
                  {siteSteps.map((item, index) => {
                    const isActive = step === item.value;
                    const activeIndex = siteSteps.findIndex(entry => entry.value === step);
                    const isDone = activeIndex > index;
                    return (
                      <div key={item.value} className="flex items-center gap-2">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className={cn(
                            'h-8.5 gap-1.5 rounded-full border-0 px-3 text-[12.5px] transition-all sm:gap-2 sm:px-3.5',
                            isActive
                              ? 'kb-glass-chrome font-semibold text-kb-ink'
                              : isDone
                                ? 'bg-kb-well/70 font-medium text-kb-ink hover:bg-kb-well'
                                : 'bg-transparent font-normal text-kb-ink-3',
                          )}
                          aria-current={isActive ? 'step' : undefined}
                          disabled={
                            busy ||
                            unknown ||
                            !loaded ||
                            (item.value === 'about' && step === 'basic') ||
                            (item.value === 'preview' && !preview)
                          }
                          onClick={() => moveTo(item.value)}
                        >
                          <span
                            className={cn(
                              'inline-flex size-5 items-center justify-center rounded-full text-[11px] font-semibold',
                              isActive
                                ? 'bg-kb-amber text-kb-on-solid'
                                : isDone
                                  ? 'bg-kb-well text-kb-ink'
                                  : 'bg-kb-well text-kb-ink-3',
                            )}
                            aria-hidden="true"
                          >
                            {index + 1}
                          </span>
                          {item.label}
                        </Button>
                        {index < siteSteps.length - 1 && (
                          <span className="hidden h-[0.5px] w-6 bg-kb-hairline sm:inline-block" aria-hidden="true" />
                        )}
                      </div>
                    );
                  })}
                </nav>
              )}
              {loading && !loaded ? (
                <LoadingPlaceholder list label="正在读取博客设置…" />
              ) : !loaded && step !== 'complete' ? (
                <div className="kb-glass-panel rounded-kb-panel p-6">
                  <Button onClick={reload} disabled={busy || unknown}>
                    重新读取
                  </Button>
                </div>
              ) : null}
              {step === 'complete' ? (
                <section
                  className="kb-glass-panel my-4 grid justify-items-start gap-3 rounded-kb-panel p-7"
                  aria-label="站点发布结果"
                >
                  <span className="inline-flex size-10 items-center justify-center rounded-full bg-kb-accent-soft text-kb-amber">
                    <CheckCircle2 size={22} aria-hidden="true" />
                  </span>
                  <h3 className="m-0 font-kb-ui text-[22px] font-bold tracking-[-0.015em] text-kb-ink">
                    站点公开版本已确认
                  </h3>
                  <p className="m-0 text-sm text-kb-ink-2">公开页面已更新，新的站点资料与简介已向读者生效。</p>
                  {resultUrl && (
                    <Button asChild variant="primary" className="mt-1">
                      <a href={resultUrl} target="_blank" rel="noopener noreferrer">
                        查看博客页面
                        <ExternalLink size={14} aria-hidden="true" />
                      </a>
                    </Button>
                  )}
                </section>
              ) : loaded ? (
                <div
                  className={cn(
                    step === 'basic' || step === 'about'
                      ? 'grid grid-cols-1 items-start gap-5 @3xl:grid-cols-[minmax(0,1fr)_308px]'
                      : 'block',
                    loading && 'opacity-60 transition-opacity',
                  )}
                >
                  <BlogSiteFields
                    draft={draft}
                    about={about}
                    step={step}
                    disabled={busy || unknown}
                    busy={busy}
                    siteKeyFixed={revision > 0}
                    nameRef={nameInput}
                    headingRef={stepHeading}
                    onChange={change}
                    onAboutChange={value => {
                      setAbout(value);
                      change({
                        ...draft,
                        about: {
                          type: 'doc',
                          content: value.split('\n').map(text => ({
                            type: 'paragraph',
                            attrs: { blockId: crypto.randomUUID() },
                            content: text ? [{ type: 'text', text }] : [],
                          })),
                        },
                      });
                    }}
                    onUpload={file =>
                      void run(async () => {
                        const result = await assets.upload(file);
                        change({ ...state.current.draft, avatarAssetId: result.id });
                      }, '正在上传头像…')
                    }
                  />
                  {(step === 'basic' || step === 'about') && (
                    <BlogSitePreviewCard draft={draft} origin={origin} about={about} />
                  )}
                </div>
              ) : null}
              {step === 'preview' && preview && origin && (
                <section className="grid gap-4 py-2" aria-label="站点发布预览">
                  <div>
                    <h3
                      ref={stepHeading}
                      tabIndex={-1}
                      className="m-0 font-kb-ui text-[18px] font-semibold text-kb-ink outline-none"
                    >
                      预览发布
                    </h3>
                    <p className="mt-1 mb-0 text-sm leading-relaxed text-kb-ink-2">
                      核对实际页面。预览加载完成后，确认才会更新公开站点。
                    </p>
                  </div>
                  {preview.warnings.map((warning, index) => (
                    <InlineNotice key={`${preview.id}-${index}`}>{warning.message}</InlineNotice>
                  ))}
                  <div className="kb-reading-sheet overflow-hidden rounded-kb-hero-panel [&_iframe]:block [&_iframe]:rounded-none [&_iframe]:border-0">
                    <div className="flex items-center gap-2 border-0 border-b-[0.5px] border-solid border-kb-hairline bg-kb-well/50 px-4 py-2">
                      <span className="flex shrink-0 items-center gap-1" aria-hidden="true">
                        <span className="size-2 rounded-full bg-kb-ink-3/40" />
                        <span className="size-2 rounded-full bg-kb-ink-3/40" />
                        <span className="size-2 rounded-full bg-kb-ink-3/40" />
                      </span>
                      <span className="truncate font-kb-mono text-[11.5px] text-kb-ink-2">
                        {publicBlogUrl ?? `${origin}/blog/${draft.siteKey}`}
                      </span>
                    </div>
                    <PreviewFrame key={preview.id} origin={origin} preview={preview} onReady={setPreviewReady} />
                  </div>
                </section>
              )}
            </TabsContent>

            <TabsContent value="posts" forceMount hidden={tab !== 'posts'} aria-label="文章管理">
              <BlogSettingsPosts
                enabled={tab === 'posts'}
                siteKey={draft.siteKey}
                receipts={postChanges.receipts}
                origin={origin}
                busy={busy || tagBusy}
                unknown={unknown}
                onWithdraw={withdraw}
              />
            </TabsContent>

            <TabsContent value="tags" forceMount hidden={tab !== 'tags'} aria-label="标签管理">
              <BlogTagManager
                enabled={tab === 'tags'}
                onPostsChange={recordPostChanges}
                blocked={busy || unknown}
                onBusyChange={setTagBusy}
              />
            </TabsContent>
          </Tabs>
        </div>

        <div
          className="kb-glass-chrome sticky bottom-0 z-20 mt-auto rounded-none border-0 border-t-[0.5px] border-solid border-kb-hairline px-4 py-2.5 sm:px-6 sm:py-3"
          data-blog-settings-actions
        >
          <div className="mx-auto w-full max-w-[980px] min-w-0">
            {notice && (
              <div className="mb-3" data-blog-settings-notice>
                <InlineNotice tone={noticeTone}>
                  <span>{notice}</span>
                  {unknown && <p className="mt-1 mb-0">操作结果尚未确认，请沿用原请求重试。</p>}
                </InlineNotice>
              </div>
            )}
            {unknown && withdrawal.current && (
              <div className="flex flex-wrap items-center justify-end gap-3">
                <span className="min-w-0 flex-1 text-xs break-words text-kb-fg-muted [overflow-wrap:anywhere]">
                  确认「{withdrawal.current.post.metadata.title}」的撤回结果
                </span>
                <Button
                  aria-label={busy ? '正在确认撤回…' : undefined}
                  variant="primary"
                  aria-busy={busy}
                  disabled={busy}
                  onClick={() => withdrawal.current && withdraw(withdrawal.current.post)}
                >
                  重试撤回
                </Button>
              </div>
            )}
            {tab === 'site' && (
              <div className="flex flex-nowrap items-center justify-end gap-2 sm:flex-wrap sm:gap-3">
                {step === 'complete' ? (
                  <>
                    <span className="text-xs text-kb-fg-muted">站点公开版本已确认</span>
                    <Button ref={resultButton} onClick={() => moveTo('basic')}>
                      继续编辑
                    </Button>
                  </>
                ) : unknown && flow.pending ? (
                  <>
                    <span className="hidden text-xs text-kb-fg-muted sm:inline">请先确认站点发布结果</span>
                    <Button
                      aria-label={busy ? '正在确认站点发布…' : undefined}
                      variant="primary"
                      aria-busy={busy}
                      disabled={busy}
                      onClick={confirm}
                    >
                      重试并确认站点发布结果
                    </Button>
                  </>
                ) : (
                  <>
                    {dirty && (
                      <span className="mr-auto hidden text-[12px] font-medium text-kb-warning sm:inline">
                        有未保存的修改
                      </span>
                    )}
                    <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
                      {step === 'about' && (
                        <Button variant="ghost" disabled={busy} onClick={() => moveTo('basic')}>
                          上一步
                        </Button>
                      )}
                      {step === 'preview' && (
                        <Button variant="ghost" disabled={busy || unknown} onClick={() => moveTo('about')}>
                          返回修改
                        </Button>
                      )}
                      {step !== 'preview' && (
                        <Button
                          busy={busy && busyLabel === '正在保存草稿…'}
                          aria-label={busy && busyLabel === '正在保存草稿…' ? busyLabel : undefined}
                          disabled={!loaded || busy || unknown || !dirty || !draft.name.trim()}
                          onClick={() =>
                            void run(async () => {
                              await save();
                              setNoticeTone('success');
                              setNotice('草稿已保存，博客尚未更新。');
                            }, '正在保存草稿…')
                          }
                        >
                          保存草稿
                        </Button>
                      )}
                      {step !== 'preview' && (
                        <Button
                          variant="ghost"
                          aria-label="重新读取"
                          className="max-sm:px-2"
                          disabled={busy || unknown}
                          onClick={reload}
                        >
                          <RefreshCw size={15} aria-hidden="true" />
                          <span className="hidden sm:inline">重新读取</span>
                        </Button>
                      )}
                    </div>
                    {step === 'basic' ? (
                      <Button
                        variant="primary"
                        className="shrink-0"
                        disabled={!loaded || busy || unknown}
                        onClick={next}
                      >
                        下一步
                      </Button>
                    ) : step === 'about' ? (
                      <Button
                        aria-label={busy && busyLabel === '正在保存草稿并生成预览…' ? busyLabel : undefined}
                        variant="primary"
                        className="shrink-0"
                        busy={busy && busyLabel === '正在保存草稿并生成预览…'}
                        disabled={!loaded || busy || unknown}
                        onClick={prepare}
                      >
                        保存草稿并预览
                      </Button>
                    ) : (
                      <Button
                        aria-label={busy ? '正在确认站点发布…' : undefined}
                        variant="primary"
                        className="shrink-0"
                        aria-busy={busy}
                        disabled={busy || !previewReady || unknown}
                        onClick={confirm}
                      >
                        确认发布站点资料
                      </Button>
                    )}
                    {step !== 'preview' && (
                      <p className="m-0 hidden w-full text-xs leading-5 text-kb-fg-muted sm:block">
                        {dirty ? '' : revision > 0 ? '资料已保存为草稿，博客尚未更新' : '填写资料后可保存草稿'}
                      </p>
                    )}
                  </>
                )}
              </div>
            )}
            {busy && tab !== 'site' && (
              <p role="status" className="m-0 text-xs text-kb-fg-muted">
                {busyLabel}
              </p>
            )}
          </div>
        </div>
      </div>
    </TooltipProvider>
  );
}
