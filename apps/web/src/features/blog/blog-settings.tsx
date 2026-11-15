import { extractPlainText } from '@dontskb/editor';
import { Button } from '@dontskb/ui/kit/button';
import { Dialog, DialogContent, DialogTitle } from '@dontskb/ui/kit/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@dontskb/ui/kit/tabs';
import { useBlocker } from '@tanstack/react-router';
import { RefreshCw } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useBackendClient } from '../../app/providers';
import { confirmAction } from '../../ui/confirm-action';
import { InlineNotice } from '../../ui/inline-notice';
import { LoadingPlaceholder } from '../../ui/loading-placeholder';
import { createAssetApi } from '../assets/asset-api';
import { BlogApiError, type BlogPostRecord, type BlogPreview, type BlogSiteDraft, createBlogApi } from './blog-api';
import { BlogSettingsPosts } from './blog-settings-posts';
import { BlogSiteFields } from './blog-site-fields';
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
  const assetClient = useBackendClient();
  const api = useMemo(() => createBlogApi(client), [client]);
  const assets = useMemo(() => createAssetApi(assetClient), [assetClient]);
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
  const [noticeTone, setNoticeTone] = useState<'error' | 'success' | 'info'>('info');
  const [busyLabel, setBusyLabel] = useState('正在处理…');
  const [draft, setDraft] = useState<BlogSiteDraft>(emptyDraft);
  const [revision, setRevision] = useState(0);
  const [origin, setOrigin] = useState<string | null>(null);
  const [posts, setPosts] = useState<BlogPostRecord[]>([]);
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
      const [config, records] = await Promise.all([api.site(), api.posts()]);
      setOrigin(config.origin);
      setPosts(records.items);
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
      setPosts(current => {
        const updated = {
          ...post,
          revision: receipt.revision,
          status: receipt.status,
          currentVersion: receipt.version,
        };
        return current.some(value => value.id === receipt.ownerId)
          ? current.map(value => (value.id === receipt.ownerId ? updated : value))
          : [...current, updated];
      });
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
  return (
    <div className="min-w-0" data-blog-settings>
      <Dialog
        open={departureOpen}
        onOpenChange={open => {
          if (!open && !departureSaving) finishDeparture(true);
        }}
      >
        <DialogContent showCloseButton={false} aria-describedby={undefined}>
          <DialogTitle>站点资料尚未保存</DialogTitle>
          <p>保存草稿后可以离开，也可以继续编辑或放弃本次修改。</p>
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" disabled={departureSaving} onClick={() => finishDeparture(true)}>
              继续编辑
            </Button>
            <Button variant="ghost" disabled={departureSaving} onClick={() => finishDeparture(false)}>
              放弃并离开
            </Button>
            <Button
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
          </div>
        </DialogContent>
      </Dialog>
      <header
        className="mb-4 flex flex-wrap items-center gap-3 rounded-[14px] border border-solid border-kb-line px-3.5 py-2.75"
        aria-label="站点状态"
      >
        <div className="min-w-0">
          <p className="m-0 text-[13px] font-medium">{loaded ? draft.name || '个人博客' : '个人博客'}</p>
          <p className="mt-1 mb-0 break-all text-[12px] text-kb-fg-muted">
            {!loaded ? '读取站点配置后显示访问地址' : origin || '博客地址尚未配置'}
          </p>
        </div>
        <span className="ml-auto text-[12px] text-kb-fg-muted">
          {loading
            ? '正在读取'
            : !loaded
              ? '无法读取资料'
              : dirty
                ? '有未保存的更改'
                : revision > 0
                  ? '草稿已保存'
                  : '尚未保存资料'}
        </span>
      </header>
      <Tabs value={tab} onValueChange={value => setTab(value as ManagementTab)}>
        <TabsList variant="underline" aria-label="博客管理" className="mb-3">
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
            <nav aria-label="站点发布步骤" className="mb-3 flex flex-wrap items-center gap-1 text-[12px]">
              {siteSteps.map((item, index) => (
                <Button
                  key={item.value}
                  variant="ghost"
                  className={step === item.value ? 'px-1 font-medium text-kb-fg' : 'px-1 font-normal text-kb-fg-faint'}
                  aria-current={step === item.value ? 'step' : undefined}
                  disabled={
                    busy ||
                    unknown ||
                    !loaded ||
                    (item.value === 'about' && step === 'basic') ||
                    (item.value === 'preview' && !preview)
                  }
                  onClick={() => moveTo(item.value)}
                >
                  <span className="text-[12px]" aria-hidden="true">
                    {index + 1}
                  </span>
                  {item.label}
                  {index < siteSteps.length - 1 && (
                    <span className="ml-2 text-kb-fg-faint" aria-hidden="true">
                      ·
                    </span>
                  )}
                </Button>
              ))}
            </nav>
          )}
          {loading ? (
            <LoadingPlaceholder list label="正在读取博客设置…" />
          ) : !loaded && step !== 'complete' ? (
            <div className="py-5">
              <Button onClick={reload} disabled={busy || unknown}>
                重新读取
              </Button>
            </div>
          ) : null}
          {step === 'complete' ? (
            <section className="grid justify-items-start gap-3 py-8" aria-label="站点发布结果">
              <h3 className="m-0 text-xl font-semibold">站点公开版本已确认</h3>
              <p className="m-0 text-sm text-kb-fg-muted">公开页面已更新。</p>
              {resultUrl && (
                <Button asChild variant="primary">
                  <a href={resultUrl} target="_blank" rel="noopener noreferrer">
                    查看博客页面
                  </a>
                </Button>
              )}
            </section>
          ) : loaded ? (
            <>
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
            </>
          ) : null}
          {step === 'preview' && preview && origin && (
            <section className="grid gap-4 py-5" aria-label="站点发布预览">
              <h3 ref={stepHeading} tabIndex={-1} className="m-0 text-base font-semibold outline-none">
                预览发布
              </h3>
              <p className="m-0 text-sm leading-7 text-kb-fg-muted">
                核对实际页面。预览加载完成后，确认才会更新公开站点。
              </p>
              {preview.warnings.map((warning, index) => (
                <InlineNotice key={`${preview.id}-${index}`}>{warning.message}</InlineNotice>
              ))}
              <div className="overflow-hidden rounded-[14px] border border-solid border-kb-line">
                <PreviewFrame key={preview.id} origin={origin} preview={preview} onReady={setPreviewReady} />
              </div>
            </section>
          )}
        </TabsContent>
        <TabsContent value="posts" forceMount hidden={tab !== 'posts'} aria-label="文章管理">
          <BlogSettingsPosts
            siteKey={draft.siteKey}
            posts={posts}
            origin={origin}
            busy={busy || tagBusy}
            unknown={unknown}
            onWithdraw={withdraw}
          />
        </TabsContent>
        <TabsContent value="tags" forceMount hidden={tab !== 'tags'} aria-label="标签管理">
          <BlogTagManager posts={posts} onPostsChange={setPosts} blocked={busy || unknown} onBusyChange={setTagBusy} />
        </TabsContent>
      </Tabs>
      <div
        className="sticky bottom-0 z-20 mt-4 border-0 border-t border-solid border-kb-line bg-kb-surface py-3"
        data-blog-settings-actions
      >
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
              variant="primary"
              aria-busy={busy}
              disabled={busy}
              onClick={() => withdrawal.current && withdraw(withdrawal.current.post)}
            >
              {busy ? '正在确认撤回…' : '重试撤回'}
            </Button>
          </div>
        )}
        {tab === 'site' && (
          <div className="flex flex-wrap items-center justify-end gap-3">
            {step === 'complete' ? (
              <>
                <span className="text-xs text-kb-fg-muted">站点公开版本已确认</span>
                <Button ref={resultButton} onClick={() => moveTo('basic')}>
                  继续编辑
                </Button>
              </>
            ) : unknown && flow.pending ? (
              <>
                <span className="text-xs text-kb-fg-muted">请先确认站点发布结果</span>
                <Button variant="primary" aria-busy={busy} disabled={busy} onClick={confirm}>
                  {busy ? '正在确认站点发布…' : '重试并确认站点发布结果'}
                </Button>
              </>
            ) : (
              <>
                {dirty && <span className="mr-auto text-[12px] text-kb-warning">有未保存的修改</span>}
                <div className="flex flex-wrap items-center gap-2">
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
                      disabled={!loaded || busy || unknown || !dirty || !draft.name.trim()}
                      onClick={() =>
                        void run(async () => {
                          await save();
                          setNoticeTone('success');
                          setNotice('草稿已保存，博客尚未更新。');
                        }, '正在保存草稿…')
                      }
                    >
                      {busy && busyLabel === '正在保存草稿…' ? busyLabel : '保存草稿'}
                    </Button>
                  )}
                  {step !== 'preview' && (
                    <Button variant="ghost" disabled={busy || unknown} onClick={reload}>
                      <RefreshCw size={16} aria-hidden="true" />
                      重新读取
                    </Button>
                  )}
                </div>
                {step === 'basic' ? (
                  <Button variant="primary" disabled={!loaded || busy || unknown} onClick={next}>
                    下一步
                  </Button>
                ) : step === 'about' ? (
                  <Button variant="primary" aria-busy={busy} disabled={!loaded || busy || unknown} onClick={prepare}>
                    {busy ? busyLabel : '保存草稿并预览'}
                  </Button>
                ) : (
                  <Button
                    variant="primary"
                    aria-busy={busy}
                    disabled={busy || !previewReady || unknown}
                    onClick={confirm}
                  >
                    {busy ? '正在确认站点发布…' : '确认发布站点资料'}
                  </Button>
                )}
                {step !== 'preview' && (
                  <p className="m-0 w-full text-xs leading-5 text-kb-fg-muted">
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
  );
}
