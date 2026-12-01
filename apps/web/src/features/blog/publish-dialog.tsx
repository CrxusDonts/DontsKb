import type { EditorBlock, EditorDocument } from '@dontskb/editor';
import { Button, IconButton } from '@dontskb/ui/kit/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@dontskb/ui/kit/dialog';
import { Input } from '@dontskb/ui/kit/input';
import { Switch } from '@dontskb/ui/kit/switch';
import { Textarea } from '@dontskb/ui/kit/textarea';
import { Tooltip, TooltipProvider } from '@dontskb/ui/kit/tooltip';
import { useBlocker } from '@tanstack/react-router';
import {
  ArrowLeft as ArrowLeftIcon,
  ArrowRight as ArrowRightIcon,
  Check as CheckIcon,
  Clock as ClockIcon,
  File as FileIcon,
  Globe,
  Globe as GlobeIcon,
  Image as ImageIcon,
  Plus as PlusIcon,
  Sparkles,
  Upload as UploadSimpleIcon,
  X as XIcon,
} from 'lucide-react';
import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useBackendClient } from '../../app/providers';
import { Field } from '../../ui/field';
import { isImeComposing } from '../../ui/ime';
import { InlineNotice } from '../../ui/inline-notice';
import { LoadingPlaceholder } from '../../ui/loading-placeholder';
import { createAssetApi } from '../assets/asset-api';
import { documentPageMenuItemClass, PageActionSlotContext, PageActionTrigger } from '../shell/page-action-slot';
import { BlogApiError, type BlogMetadata, type BlogPostRecord, type BlogPreview, createBlogApi } from './blog-api';
import { automaticPostSlug, initialBlogMetadata, tagFromName } from './blog-metadata';
import { PreviewFrame } from './preview-frame';
import { PublicationResult } from './publication-result';
import { publicationStorage } from './publication-storage';
import { PublicationCover, PublicationSummary } from './publication-summary';
import { PublishFlow } from './publish-flow';
import { useMetadataSuggestion } from './use-metadata-suggestion';

type PublishStep = 'information' | 'scope' | 'preview' | 'complete';
const publishSteps = [
  { value: 'information', label: '文章信息' },
  { value: 'scope', label: '发布范围' },
  { value: 'preview', label: '预览确认' },
] as const;
export function PublishAction({
  documentId,
  title,
  content,
  beforePublish,
  disabledReason,
  apiOverride,
}: {
  documentId: string;
  title: string;
  content: EditorDocument;
  beforePublish: () => Promise<number>;
  disabledReason?: string | undefined;
  apiOverride?: ReturnType<typeof createBlogApi>;
}) {
  const assetClient = useBackendClient();
  const actionSlot = useContext(PageActionSlotContext);
  const api = useMemo(() => apiOverride ?? createBlogApi(assetClient), [assetClient, apiOverride]);
  const assets = useMemo(() => createAssetApi(assetClient), [assetClient]);
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<PublishStep>('information');
  const [isUpdate, setIsUpdate] = useState(false);
  const scrollBody = useRef<HTMLDivElement>(null);
  const doneButton = useRef<HTMLButtonElement>(null);
  const triggerButton = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);
  const stepHeading = useRef<HTMLHeadingElement>(null);
  const [focusStep, setFocusStep] = useState(false);
  const [busy, setBusy] = useState(false);
  const [busyLabel, setBusyLabel] = useState('正在处理…');
  const [notice, setNotice] = useState('');
  const [origin, setOrigin] = useState<string | null>(null);
  const [siteKey, setSiteKey] = useState<string | null>(null);
  const [post, setPost] = useState<BlogPostRecord | null>(null);
  const [metadata, setMetadata] = useState<BlogMetadata>(() => initialBlogMetadata(title, content));
  const [loaded, setLoaded] = useState(false);
  const [knownTags, setKnownTags] = useState<BlogMetadata['tags']>([]);
  const article = useRef({ documentId, title, content });
  article.current = { documentId, title, content };
  const suggestion = useMetadataSuggestion(api, article, setMetadata);
  const coverInput = useRef<HTMLInputElement>(null);
  const titleInput = useRef<HTMLInputElement>(null);
  const slugInput = useRef<HTMLInputElement>(null);
  const [previewReady, setPreviewReady] = useState(false);
  const [preview, setPreview] = useState<BlogPreview | null>(null);
  const [unknown, setUnknown] = useState(false);
  const [resultUrl, setResultUrl] = useState<string | null>(null);
  const inputs = useRef({ metadata, post, beforePublish });
  inputs.current = { metadata, post, beforePublish };
  const flow = useMemo(
    () =>
      new PublishFlow(
        async revision => {
          const draft = await api.savePost(documentId, inputs.current.post?.revision ?? 0, inputs.current.metadata);
          setPost(draft);
          return api.prepare(draft.id, draft.revision, revision);
        },
        api.publish,
        publicationStorage(documentId),
      ),
    [api, documentId],
  );
  useEffect(() => {
    if (flow.pending) {
      setUnknown(true);
      setStep('preview');
      setOpen(true);
      setNotice('上次发布结果尚未确认，请沿用原请求重试。');
    }
  }, [flow]);
  const operation = useRef(false);
  useEffect(() => {
    if (open) wasOpen.current = true;
    else if (wasOpen.current) {
      wasOpen.current = false;
      // Recovered pending publications open without a clicked trigger to restore.
      queueMicrotask(() => (actionSlot ? actionSlot.returnFocus() : triggerButton.current?.focus()));
    }
  }, [open]);
  useEffect(() => {
    if (open && loaded && !unknown) titleInput.current?.focus();
  }, [open, loaded, unknown]);
  useEffect(() => {
    if (flow.pending) return;
    flow.invalidate();
    setPreview(null);
    setPreviewReady(false);
    setStep(current => (current === 'preview' ? 'scope' : current));
  }, [content, title, metadata, flow]);
  useEffect(() => {
    scrollBody.current?.scrollTo?.({ top: 0 });
    if (step === 'complete') doneButton.current?.focus();
    else if (focusStep) stepHeading.current?.focus();
  }, [step, focusStep]);
  const moveTo = (value: PublishStep, focus = true) => {
    if (value !== 'information') suggestion.reset();
    setNotice('');
    setFocusStep(focus);
    setStep(value);
  };
  const attachments: {
    id: string;
    filename: string;
  }[] = [];
  const collect = (node: EditorBlock) => {
    if (node.type === 'attachment' && typeof node.attrs?.assetId === 'string')
      attachments.push({ id: node.attrs.assetId, filename: String(node.attrs.filename) });
    for (const child of node.content ?? []) collect(child);
  };
  collect(content);
  const run = async (action: () => Promise<void>, label = '正在处理…') => {
    if (operation.current) return;
    operation.current = true;
    setBusy(true);
    setBusyLabel(label);
    setNotice('');
    try {
      await action();
    } catch (error) {
      if (error instanceof BlogApiError && [400, 401, 404, 409, 422].includes(error.status)) {
        flow.rejected();
        setPreview(null);
        setPreviewReady(false);
        setStep(current => (current === 'preview' ? 'scope' : current));
        setUnknown(false);
      }
      setUnknown(Boolean(flow.pending));
      setNotice(error instanceof Error ? error.message : '操作失败，请重试。');
    } finally {
      operation.current = false;
      setBusy(false);
    }
  };
  const start = () => {
    setOpen(true);
    setResultUrl(null);
    if (flow.pending) return;
    setStep('information');
    setFocusStep(false);
    suggestion.reset();
    setLoaded(false);
    setKnownTags([]);

    void run(async () => {
      const source = await api.source(documentId);
      const value = source.post?.metadata ?? initialBlogMetadata(article.current.title, article.current.content);
      setOrigin(source.origin);
      setSiteKey(source.siteKey);
      setPost(source.post);
      setIsUpdate(source.post?.status === 'published');
      setMetadata(value);
      setLoaded(true);
      if (!source.post) suggestion.generate(value, false);
      void api
        .tags()
        .then(page => setKnownTags(page.items.map(({ name, slug }) => ({ name, slug }))))
        .catch(() => {
          /* Existing tags are optional; typing a new tag remains available. */
        });
    });
  };
  const close = () => {
    suggestion.reset();
    setOpen(false);
  };
  const next = () => {
    if (!metadata.title.trim()) {
      setNotice('请填写公开标题。');
      titleInput.current?.focus();
      return;
    }

    moveTo('scope');
  };
  const prepare = () => {
    if (!loaded) return;
    if (!origin || !siteKey) {
      setNotice('博客地址尚未配置，请先在「博客管理」保存站点资料。');
      return;
    }
    if (!metadata.title.trim()) {
      setNotice('请填写公开标题。');
      titleInput.current?.focus();
      return;
    }
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(metadata.slug) || metadata.slug.length > 100) {
      setNotice('文章网址只能使用小写英文字母、数字和连字符。可在更多选项中恢复自动生成的网址。');
      slugInput.current?.closest('details')?.setAttribute('open', '');
      slugInput.current?.focus();
      return;
    }

    void run(async () => {
      const value = await flow.prepare(() => inputs.current.beforePublish());
      setPreviewReady(false);
      setPreview(value);
      moveTo('preview');
    }, '正在保存并生成预览…');
  };
  const uniqueAttachments = [...new Map(attachments.map(value => [value.id, value])).values()];
  const articleUrl = origin && siteKey ? `${origin}/blog/${siteKey}/${metadata.slug}` : '尚未配置博客地址';
  const terminal = step === 'complete' || unknown;
  const confirm = () =>
    void run(async () => {
      setUnknown(true);
      const receipt = await flow.confirm();
      setUnknown(false);
      setPreview(null);
      setResultUrl(receipt.url);
      // The publication receipt is authoritative. A later source read must not turn success into failure.
      moveTo('complete');
    }, '正在确认发布…');
  return (
    <>
      {unknown && <PendingPublicationGuard />}
      <PageActionTrigger>
        <Button
          ref={triggerButton}
          variant="ghost"
          className={actionSlot ? documentPageMenuItemClass : 'shrink-0 gap-1.5 border-kb-line px-3 font-normal'}
          onClick={start}
          aria-label="发布到博客"
          title={disabledReason ?? '发布到博客'}
          disabled={Boolean(disabledReason)}
        >
          <Globe size={16} className="shrink-0" aria-hidden="true" />
          发布
        </Button>
      </PageActionTrigger>
      <Dialog
        open={open}
        onOpenChange={value => {
          if (!busy && !unknown) {
            if (!value) close();
          }
        }}
      >
        <DialogContent
          className="flex flex-col gap-0 overflow-hidden p-0 max-h-[min(670px,calc(100dvh-2rem))] data-[layout=preview]:max-h-[min(740px,calc(100dvh-2rem))] data-[layout=preview]:max-w-[1080px] data-[layout=result]:max-w-[520px] max-sm:w-[calc(100%-1rem)]"
          size="xl"
          showCloseButton={false}
          aria-modal="true"
          style={{ maxWidth: terminal ? 520 : step === 'preview' ? 1080 : 940 }}
          onCloseAutoFocus={event => event.preventDefault()}
          onEscapeKeyDown={event => {
            if (busy || unknown || isImeComposing(event)) event.preventDefault();
          }}
          // Match the native dialog: background clicks never discard publication edits.
          onInteractOutside={event => event.preventDefault()}
          data-layout={terminal ? 'result' : step === 'preview' ? 'preview' : 'form'}
          aria-labelledby="publish-title"
          aria-describedby="publish-description"
        >
          <TooltipProvider>
            <header className="shrink-0 border-b border-kb-line/70 bg-kb-surface px-6 pt-5 max-sm:px-4">
              <div className="flex items-center gap-3 pb-4">
                <span className="grid size-9 shrink-0 place-items-center rounded-kb-control bg-kb-accent-soft text-kb-accent-fg max-sm:hidden">
                  <GlobeIcon size={20} aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <DialogTitle id="publish-title" className="font-kb-serif text-[20px]">
                    {isUpdate ? '更新博客文章' : '发布到博客'}
                  </DialogTitle>
                  <DialogDescription id="publish-description">
                    {step === 'complete'
                      ? '本次公开版本已确认，可以查看博客页面。'
                      : unknown
                        ? '确认本次发布请求的结果。'
                        : step === 'preview'
                          ? '检查真实页面，再确认公开。'
                          : step === 'scope'
                            ? '检查封面与可下载附件。'
                            : '整理对外展示的信息，私人正文保持不变。'}
                  </DialogDescription>
                </div>
                <Tooltip content={unknown ? '请先确认本次发布结果' : busy ? '正在处理，请稍候' : '关闭'}>
                  <IconButton
                    variant="ghost"
                    label="关闭"
                    className="self-start"
                    icon={<XIcon size={16} aria-hidden="true" />}
                    disabled={busy || unknown}
                    onClick={close}
                  />
                </Tooltip>
              </div>
              {!terminal && (
                <nav className="border-t border-kb-line py-2" aria-label="发布步骤">
                  <ol className="m-0 flex list-none justify-between gap-3 p-0">
                    {publishSteps.map((item, index) => {
                      const selected = step === item.value;
                      const completed = publishSteps.findIndex(value => value.value === step) > index;
                      return (
                        <li key={item.value} className="min-w-0">
                          <Button
                            variant="ghost"
                            className="group min-h-8 justify-start gap-2 rounded-kb-control px-1 text-xs text-kb-fg-muted aria-[current=step]:font-semibold aria-[current=step]:text-kb-primary forced-colors:aria-[current=step]:outline"
                            aria-current={selected ? 'step' : undefined}
                            disabled={
                              busy ||
                              unknown ||
                              !loaded ||
                              (item.value === 'scope' && step === 'information') ||
                              (item.value === 'preview' && !preview)
                            }
                            onClick={() => {
                              moveTo(item.value, false);
                            }}
                          >
                            <span
                              className="grid size-5 shrink-0 place-items-center rounded-full border border-kb-line bg-kb-subtle text-[11px] group-aria-[current=step]:border-kb-primary group-aria-[current=step]:bg-kb-primary group-aria-[current=step]:text-kb-on-primary"
                              aria-hidden="true"
                            >
                              {completed ? <CheckIcon size={12} /> : index + 1}
                            </span>
                            {item.label}
                          </Button>
                        </li>
                      );
                    })}
                  </ol>
                </nav>
              )}
            </header>
            {notice && (
              <div className="shrink-0 px-5 pt-3 sm:px-6" data-blog-notice>
                <InlineNotice tone="error">
                  <span>{notice}</span>
                  {unknown && <p className="mt-1 mb-0">发布结果尚未确认。请重试以确认原请求的结果。</p>}
                </InlineNotice>
              </div>
            )}
            <div
              ref={scrollBody}
              data-publish-scroll
              className={`grid min-h-0 flex-1 items-start gap-6 overflow-y-auto overscroll-contain bg-kb-paper p-6 [scrollbar-gutter:stable] [&>[hidden]]:hidden max-sm:p-4 ${terminal ? 'block' : step === 'preview' ? 'md:grid-cols-[minmax(0,17fr)_minmax(0,8fr)]' : 'md:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]'}`}
            >
              {step === 'complete' && resultUrl ? (
                <PublicationResult url={resultUrl} isUpdate={isUpdate} headingRef={stepHeading} />
              ) : unknown ? (
                <section
                  className="flex flex-col items-center gap-4.5 text-center [&_h3]:m-0 [&_h3]:text-[22px] [&_h3]:font-semibold [&_h3]:outline-none [&>p]:m-0 [&>p]:max-w-[360px] [&>p]:text-[13px] [&>p]:leading-relaxed [&>p]:text-kb-fg-muted"
                  aria-label="发布结果待确认"
                >
                  <span className="grid size-13 place-items-center rounded-full border border-transparent bg-kb-tint text-kb-primary forced-colors:border-current">
                    <ClockIcon size={26} aria-hidden="true" />
                  </span>
                  <h3 ref={stepHeading} tabIndex={-1}>
                    {busy ? '正在确认发布…' : '发布结果待确认'}
                  </h3>
                  <p role="status">
                    {busy
                      ? '正在核实这个版本是否已公开，请稍候。'
                      : '请求已发出，但尚未收到确定结果。重试会确认同一次发布，不会重复创建文章。'}
                  </p>
                </section>
              ) : !loaded ? (
                busy ? (
                  <LoadingPlaceholder list label="正在读取发布信息…" />
                ) : (
                  <Button onClick={start}>重新读取发布信息</Button>
                )
              ) : (
                <>
                  <section
                    hidden={step !== 'information'}
                    className="min-w-0 rounded-[16px] border-0 bg-kb-surface p-5 shadow-kb-card"
                  >
                    <fieldset disabled={busy || unknown} className="m-0 grid min-w-0 gap-3 border-0 p-0">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                        <Button
                          size="sm"
                          variant="ghost"
                          className="gap-1.5"
                          busy={suggestion.generating}
                          onClick={() => suggestion.generate(metadata, Boolean(post?.slug))}
                        >
                          <Sparkles size={15} aria-hidden="true" /> AI 整理发布信息
                        </Button>
                        <span role="status" className="text-xs leading-relaxed text-kb-fg-muted">
                          {suggestion.notice}
                        </span>
                      </div>
                      <Field
                        label="公开标题"
                        className="gap-1.5 [&>label]:text-[13px] [&>label]:text-kb-fg [&_p]:text-kb-fg-muted"
                      >
                        {props => (
                          <Input
                            {...props}
                            ref={titleInput}
                            value={metadata.title}
                            maxLength={200}
                            onChange={e => setMetadata({ ...metadata, title: e.target.value })}
                          />
                        )}
                      </Field>
                      <Field
                        label="摘要"
                        className="gap-1.5 [&>label]:text-[13px] [&>label]:text-kb-fg [&_p]:text-kb-fg-muted"
                        description="可选，用于文章列表。"
                      >
                        {props => (
                          <Textarea
                            {...props}
                            value={metadata.summary}
                            rows={3}
                            className="min-h-20 resize-none text-sm leading-5 max-sm:text-base"
                            maxLength={1000}
                            onChange={e => setMetadata({ ...metadata, summary: e.target.value })}
                          />
                        )}
                      </Field>
                      <Field
                        label="标签"
                        className="gap-1.5 [&>label]:text-[13px] [&>label]:text-kb-fg [&_p]:text-kb-fg-muted"
                      >
                        {props => (
                          <PublishTags
                            {...props}
                            tags={metadata.tags}
                            suggestions={knownTags}
                            search={async q => (await api.tags({ q })).items.map(({ name, slug }) => ({ name, slug }))}
                            onChange={tags => setMetadata({ ...metadata, tags })}
                          />
                        )}
                      </Field>
                    </fieldset>
                  </section>
                  <section
                    hidden={step !== 'scope'}
                    className="min-w-0 [&>fieldset>div]:rounded-[16px] [&>fieldset>div]:border-0 [&>fieldset>div]:bg-kb-surface [&>fieldset>div]:p-4 [&>fieldset>div]:shadow-kb-card"
                  >
                    <h3
                      ref={step === 'scope' ? stepHeading : undefined}
                      tabIndex={-1}
                      className="m-0 mb-1 text-sm font-semibold outline-none"
                    >
                      发布范围
                    </h3>
                    <p className="mt-0 mb-3 text-sm leading-5 text-kb-fg-muted">
                      检查封面和可下载附件。正文中的图片与图表会公开，附件下载由你选择。
                    </p>
                    {!origin && (
                      <InlineNotice tone="error">博客地址尚未配置，请到设置 → 博客中完成站点设置。</InlineNotice>
                    )}
                    <fieldset disabled={busy || unknown} className="m-0 grid min-w-0 gap-3 border-0 p-0">
                      <Field
                        label="封面（可选）"
                        className="gap-1.5 [&>label]:text-[13px] [&>label]:text-kb-fg [&_p]:text-kb-fg-muted"
                        description="支持 JPG、PNG、WebP、GIF 和 AVIF 图片。"
                      >
                        {props => (
                          <div className="flex flex-wrap items-center gap-3 rounded-kb-card border border-dashed border-kb-control bg-kb-panel p-2.5">
                            {metadata.coverAssetId ? (
                              <PublicationCover assetId={metadata.coverAssetId} />
                            ) : (
                              <div className="grid h-14 w-24 shrink-0 place-items-center rounded-kb-control border border-kb-line bg-kb-surface text-kb-fg-muted">
                                <ImageIcon size={24} aria-hidden="true" />
                              </div>
                            )}
                            <div className="flex flex-wrap gap-2">
                              <input
                                {...props}
                                ref={coverInput}
                                hidden
                                type="file"
                                accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
                                onChange={e => {
                                  const file = e.currentTarget.files?.[0];
                                  e.currentTarget.value = '';
                                  if (file)
                                    void run(async () => {
                                      const result = await assets.upload(file);
                                      setMetadata({ ...inputs.current.metadata, coverAssetId: result.id });
                                    }, '正在上传封面…');
                                }}
                              />
                              <Button
                                onClick={() => coverInput.current?.click()}
                                aria-describedby={props['aria-describedby']}
                              >
                                <UploadSimpleIcon size={16} aria-hidden="true" />
                                {metadata.coverAssetId ? '更换封面' : '上传封面'}
                              </Button>
                              {metadata.coverAssetId && (
                                <Button
                                  variant="ghost"
                                  onClick={() => setMetadata({ ...metadata, coverAssetId: null })}
                                >
                                  移除封面
                                </Button>
                              )}
                            </div>
                          </div>
                        )}
                      </Field>
                      {uniqueAttachments.length > 0 && (
                        <section
                          className="grid gap-2 rounded-[16px] border-0 bg-kb-surface p-4 shadow-kb-card [&>p]:m-0 [&>p]:text-xs [&>p]:leading-relaxed [&>p]:text-kb-fg-muted"
                          aria-label="附件下载权限"
                        >
                          <div className="flex items-center justify-between gap-2 [&_h3]:m-0 [&_h3]:text-sm [&_h3]:font-semibold [&_h4]:m-0 [&_h4]:text-sm [&_h4]:font-semibold [&>span]:text-[11px] [&>span]:text-kb-fg-muted">
                            <h4>附件下载</h4>
                            <span>
                              已允许 {metadata.downloadAssetIds.length} / {uniqueAttachments.length} 项
                            </span>
                          </div>
                          <p>未勾选的附件不提供公开下载。</p>
                          <div className="overflow-hidden rounded-kb-control border-0 bg-kb-subtle/50 divide-y divide-kb-line/70">
                            {uniqueAttachments.map(asset => (
                              <label
                                key={asset.id}
                                className="flex min-h-10 items-center gap-2.5 px-2.5 py-2 text-[13px] transition-colors hover:bg-kb-hover pointer-coarse:min-h-11"
                              >
                                <Switch
                                  aria-label={asset.filename}
                                  checked={metadata.downloadAssetIds.includes(asset.id)}
                                  onCheckedChange={checked =>
                                    setMetadata({
                                      ...metadata,
                                      downloadAssetIds: checked
                                        ? [...metadata.downloadAssetIds, asset.id]
                                        : metadata.downloadAssetIds.filter(id => id !== asset.id),
                                    })
                                  }
                                />
                                <FileIcon size={18} className="shrink-0 text-kb-fg-muted" aria-hidden="true" />
                                <span className="min-w-0 flex-1 break-words" title={asset.filename}>
                                  {asset.filename}
                                </span>
                                <span className="whitespace-nowrap text-[11px] text-kb-fg-muted">
                                  {metadata.downloadAssetIds.includes(asset.id) ? '允许下载' : '私有'}
                                </span>
                              </label>
                            ))}
                          </div>
                        </section>
                      )}
                      <details className="rounded-[16px] border-0 bg-kb-surface px-4 py-3 shadow-kb-card">
                        <summary className="cursor-pointer text-sm font-medium">更多选项</summary>
                        <div className="mt-4 grid gap-4">
                          <Field
                            label="文章网址"
                            description={
                              post?.slug ? '文章已发布，网址保持固定。' : '已自动生成，无需填写。首次发布后保持固定。'
                            }
                          >
                            {props => (
                              <div className="grid min-w-0 gap-2">
                                <Input
                                  {...props}
                                  ref={slugInput}
                                  value={metadata.slug}
                                  maxLength={100}
                                  readOnly={Boolean(post?.slug)}
                                  onChange={e => setMetadata({ ...metadata, slug: e.target.value })}
                                />
                                <span className="m-0 break-all font-kb-mono text-xs leading-relaxed text-kb-fg-muted">
                                  {articleUrl}
                                </span>
                                {!post?.slug && (
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    className="justify-self-start"
                                    onClick={() =>
                                      setMetadata({
                                        ...metadata,
                                        slug: automaticPostSlug(metadata.title, metadata.slug),
                                      })
                                    }
                                  >
                                    恢复自动网址
                                  </Button>
                                )}
                              </div>
                            )}
                          </Field>
                          <label className="flex items-center gap-2 text-sm">
                            <Switch
                              checked={metadata.pinned}
                              onCheckedChange={checked => setMetadata({ ...metadata, pinned: checked })}
                            />
                            首页置顶
                          </label>
                        </div>
                      </details>
                    </fieldset>
                  </section>
                  {preview && origin && step === 'preview' && (
                    <section className="grid min-w-0 gap-3">
                      <h3 ref={stepHeading} tabIndex={-1} className="m-0 text-base font-semibold outline-none">
                        博客发布预览
                      </h3>
                      {previewReady && (
                        <p className="text-sm text-kb-fg-muted" role="status">
                          预览已加载，可以确认发布。
                        </p>
                      )}
                      {preview.warnings.map((warning, index) => (
                        <InlineNotice key={`${preview.id}-${index}`} tone="info">
                          {warning.message}
                        </InlineNotice>
                      ))}
                      <div className="overflow-hidden rounded-[16px] border-0 bg-kb-surface shadow-kb-card [&_iframe]:block [&_iframe]:h-[min(430px,54dvh)] [&_iframe]:w-full [&_iframe]:rounded-none [&_iframe]:border-0 [&>p[role=alert]]:m-0 [&>p[role=alert]]:p-3 [&>p[role=alert]]:text-kb-danger">
                        <PreviewFrame key={preview.id} origin={origin} preview={preview} onReady={setPreviewReady} />
                      </div>
                      {preview.previousHtml && (
                        <details className="rounded-kb-card border border-kb-line bg-kb-panel px-4 py-3">
                          <summary className="cursor-pointer text-xs font-medium text-kb-fg-muted">
                            查看当前公开版本
                          </summary>
                          <div className="mt-3 whitespace-pre-wrap rounded-kb-control border border-kb-line bg-kb-surface p-4 text-sm">
                            {new DOMParser().parseFromString(preview.previousHtml, 'text/html').body.textContent}
                          </div>
                        </details>
                      )}
                    </section>
                  )}
                </>
              )}
              {loaded && !terminal && (
                <PublicationSummary
                  articleUrl={articleUrl}
                  metadata={metadata}
                  origin={origin}
                  attachments={uniqueAttachments.length}
                  confirmation={step === 'preview'}
                />
              )}
            </div>
            <footer className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-kb-line bg-kb-surface px-6 py-3.5 max-sm:px-4">
              {step === 'complete' ? (
                <>
                  <span className="text-xs text-kb-fg-muted">发布完成</span>
                  <Button ref={doneButton} onClick={close}>
                    完成
                  </Button>
                </>
              ) : unknown ? (
                <>
                  <span className="text-xs leading-5 text-kb-fg-muted">请先确认发布结果</span>
                  <Button variant="primary" aria-busy={busy} disabled={busy} onClick={confirm}>
                    {busy ? '正在确认发布…' : '重试并确认发布结果'}
                  </Button>
                </>
              ) : step === 'information' ? (
                <>
                  <span className="text-xs leading-relaxed text-kb-fg-muted">下一步检查范围，尚未公开</span>
                  <Button variant="primary" disabled={!loaded || busy} onClick={next}>
                    下一步
                    <ArrowRightIcon size={16} aria-hidden="true" />
                  </Button>
                </>
              ) : step === 'scope' ? (
                <>
                  <Button variant="ghost" disabled={busy} onClick={() => moveTo('information')}>
                    <ArrowLeftIcon size={16} aria-hidden="true" />
                    上一步
                  </Button>
                  <Button variant="primary" aria-busy={busy} disabled={busy || !loaded} onClick={prepare}>
                    {busy ? busyLabel : '保存文章并预览'}
                  </Button>
                </>
              ) : (
                <>
                  <Button variant="ghost" disabled={busy} onClick={() => moveTo('scope')}>
                    返回修改
                  </Button>
                  <Button variant="primary" aria-busy={busy} disabled={busy || !previewReady} onClick={confirm}>
                    确认发布这个版本
                  </Button>
                </>
              )}
            </footer>
          </TooltipProvider>
        </DialogContent>
      </Dialog>
    </>
  );
}
function PendingPublicationGuard() {
  useBlocker({ enableBeforeUnload: true, shouldBlockFn: () => true });
  return null;
}
function PublishTags({
  tags,
  suggestions,
  search,
  onChange,
  ...props
}: {
  tags: BlogMetadata['tags'];
  suggestions: BlogMetadata['tags'];
  search: (query: string) => Promise<BlogMetadata['tags']>;
  onChange: (tags: BlogMetadata['tags']) => void;
  id: string;
  'aria-invalid': boolean;
  'aria-describedby': string | undefined;
}) {
  const [name, setName] = useState('');
  const [lookup, setLookup] = useState<{
    query: string;
    items: BlogMetadata['tags'];
    failed: boolean;
  } | null>(null);
  const [retry, setRetry] = useState(0);
  const matches = lookup?.items ?? suggestions;
  const lookupReady = lookup?.query === name && !lookup.failed;
  const lookupFailed = lookup?.query === name && lookup.failed;
  const [error, setError] = useState('');
  const searchRef = useRef(search);
  searchRef.current = search;
  useEffect(() => {
    let current = true;
    const timer = setTimeout(() => {
      void searchRef
        .current(name)
        .then(value => {
          if (current) {
            setLookup({ query: name, items: value, failed: false });
            setError('');
          }
        })
        .catch(() => {
          if (current) {
            setLookup({ query: name, items: [], failed: true });
            setError('无法读取已有标签，请重试添加。');
          }
        });
    }, 150);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [name, retry]);
  const add = () => {
    if (!lookupReady) {
      setError('正在读取已有标签，请稍后再添加。');
      if (lookupFailed) {
        setLookup(null);
        setRetry(value => value + 1);
      }
      return;
    }
    const tag =
      matches.find(
        value => value.name.normalize('NFKC').toLowerCase() === name.trim().normalize('NFKC').toLowerCase(),
      ) ?? tagFromName(name);
    if (!tag.name) return;
    if (tags.length >= 20) {
      setError('最多添加 20 个标签。');
      return;
    }
    if (tags.some(value => value.slug === tag.slug)) {
      setError('这个标签已经添加。');
      return;
    }
    onChange([...tags, tag]);
    setName('');
    setError('');
  };
  return (
    <div className="grid gap-2">
      {tags.length > 0 && (
        <ul className="m-0 flex list-none flex-wrap gap-2 p-0" aria-label="文章标签">
          {tags.map(tag => (
            <li
              key={tag.slug}
              className="flex min-w-0 items-center rounded-full border-0 bg-kb-subtle pl-2.5 text-xs text-kb-fg-muted"
            >
              <span className="min-w-0 break-words">{tag.name}</span>
              <Button
                variant="ghost"
                size="sm"
                className="min-h-7 w-7 shrink-0 rounded-full px-0 py-0 text-kb-fg-faint hover:bg-kb-hover hover:text-kb-fg pointer-coarse:min-h-11 pointer-coarse:w-11"
                aria-label={`移除标签 ${tag.name}`}
                onClick={() => onChange(tags.filter(value => value.slug !== tag.slug))}
              >
                <XIcon size={14} aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex min-w-0 gap-2">
        <Input
          {...props}
          value={name}
          maxLength={50}
          placeholder="输入标签，按 Enter 添加"
          onChange={event => {
            setName(event.target.value);
            setError('');
          }}
          onKeyDown={event => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
              event.preventDefault();
              add();
            }
          }}
        />
        <Tooltip content="添加标签">
          <IconButton
            variant="secondary"
            label="添加标签"
            icon={<PlusIcon size={16} aria-hidden="true" />}
            disabled={!name.trim() || tags.length >= 20 || (!lookupReady && !lookupFailed)}
            onClick={add}
          />
        </Tooltip>
      </div>
      {tags.length < 20 && matches.some(value => !tags.some(tag => tag.slug === value.slug)) && (
        <div className="flex flex-wrap items-center gap-1.5" aria-label="已有标签建议">
          <span className="mr-1 text-xs text-kb-fg-muted">已有标签</span>
          {matches
            .filter(
              value =>
                !tags.some(tag => tag.slug === value.slug) &&
                value.name.toLocaleLowerCase().includes(name.trim().toLocaleLowerCase()),
            )
            .slice(0, 8)
            .map(tag => (
              <Button
                key={tag.slug}
                size="sm"
                variant="ghost"
                className="h-6 rounded-full border-0 bg-kb-subtle px-2.5 text-[11.5px] text-kb-fg-muted hover:bg-kb-tint hover:text-kb-fg"
                aria-label={`使用已有标签 ${tag.name}`}
                onClick={() => {
                  onChange([...tags, tag]);
                  setName('');
                  setError('');
                }}
              >
                {tag.name}
              </Button>
            ))}
        </div>
      )}
      {error && (
        <p role="alert" className="m-0 text-xs text-kb-danger">
          {error}
        </p>
      )}
    </div>
  );
}
