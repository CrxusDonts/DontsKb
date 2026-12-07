import { extractPlainText } from '@dontskb/editor';
import { Button } from '@dontskb/ui/kit/button';
import { cn } from '@dontskb/ui/kit/cn';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@dontskb/ui/kit/tabs';
import { TooltipProvider } from '@dontskb/ui/kit/tooltip';
import { useBlocker } from '@tanstack/react-router';
import { CheckCircle2, ExternalLink } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useBackendClient } from '../../app/providers';
import { confirmAction } from '../../ui/confirm-action';
import { InlineNotice } from '../../ui/inline-notice';
import { LoadingPlaceholder } from '../../ui/loading-placeholder';
import { createAssetApi } from '../assets/asset-api';
import { BlogApiError, type BlogPostRecord, type BlogPreview, type BlogSiteDraft, createBlogApi } from './blog-api';
import {
  BlogDepartureDialog,
  BlogSettingsActionBar,
  BlogSettingsHeader,
  type BlogSiteStep,
  BlogSiteStepper,
} from './blog-settings-chrome';
import { BlogSettingsPosts } from './blog-settings-posts';
import { BlogSiteFields } from './blog-site-fields';
import { BlogSitePreviewCard } from './blog-site-preview-card';
import { BlogTagManager } from './blog-tag-manager';
import { PreviewFrame } from './preview-frame';
import { publicationStorage } from './publication-storage';
import { PublishFlow } from './publish-flow';
import { ShareManager } from './share-manager';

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
type ManagementTab = 'site' | 'posts' | 'tags' | 'shares';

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
    initialTab ?? (['site', 'posts', 'tags', 'shares'].includes(restored?.tab) ? restored.tab : 'site'),
  );
  const [step, setStep] = useState<BlogSiteStep>(restored?.step === 'about' ? 'about' : 'basic');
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
  const moveTo = (value: BlogSiteStep) => {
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
          <BlogDepartureDialog
            open={departureOpen}
            saving={departureSaving}
            onKeepEditing={() => finishDeparture(true)}
            onDiscardAndLeave={() => finishDeparture(false)}
            onSaveAndLeave={() => {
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
          />
          <BlogSettingsHeader
            loaded={loaded}
            loading={loading}
            dirty={dirty}
            revision={revision}
            draft={draft}
            origin={origin}
            publicBlogUrl={publicBlogUrl}
            copiedUrl={copiedUrl}
            statusLabel={statusLabel}
            onCopyUrl={() => void copyBlogUrl()}
            readOverview={api.overview}
            overviewRevision={postChanges.revision}
          />
          <Tabs value={tab} onValueChange={value => setTab(value as ManagementTab)}>
            <TabsList variant="underline" aria-label="博客管理" className="mb-4 w-full justify-start">
              {(
                [
                  ['site', '站点资料'],
                  ['posts', '文章管理'],
                  ['tags', '标签管理'],
                  ['shares', '分享链接'],
                ] as const
              ).map(([value, label]) => (
                <TabsTrigger key={value} value={value} disabled={busy || unknown || tagBusy}>
                  {label}
                </TabsTrigger>
              ))}
            </TabsList>

            <TabsContent value="site" forceMount hidden={tab !== 'site'} aria-label="站点资料管理">
              {step !== 'complete' && (
                <BlogSiteStepper
                  step={step}
                  busy={busy}
                  unknown={unknown}
                  loaded={loaded}
                  hasPreview={Boolean(preview)}
                  onMoveTo={moveTo}
                />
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

            <TabsContent value="shares" forceMount hidden={tab !== 'shares'} aria-label="分享链接">
              <ShareManager enabled={tab === 'shares'} />
            </TabsContent>
          </Tabs>
        </div>

        <BlogSettingsActionBar
          tab={tab}
          step={step}
          notice={notice}
          noticeTone={noticeTone}
          unknown={unknown}
          hasPendingFlow={Boolean(flow.pending)}
          pendingWithdrawal={withdrawal.current?.post ?? null}
          busy={busy}
          busyLabel={busyLabel}
          dirty={dirty}
          loaded={loaded}
          revision={revision}
          draftName={draft.name}
          previewReady={previewReady}
          resultButton={resultButton}
          onRetryWithdraw={withdraw}
          onMoveTo={moveTo}
          onSaveDraft={() =>
            void run(async () => {
              await save();
              setNoticeTone('success');
              setNotice('草稿已保存，博客尚未更新。');
            }, '正在保存草稿…')
          }
          onReload={reload}
          onNext={next}
          onPrepare={prepare}
          onConfirm={confirm}
        />
      </div>
    </TooltipProvider>
  );
}
