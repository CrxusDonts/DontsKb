import type { EditorBlock, EditorDocument } from '@dontskb/editor';
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  CheckIcon,
  GlobeIcon,
  ImageIcon,
  PlusIcon,
  SparkleIcon,
  UploadSimpleIcon,
  XIcon,
} from '@phosphor-icons/react';
import { useBlocker } from '@tanstack/react-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useApiClient } from '../../app/providers';
import { Button, buttonClassName } from '../../ui/button';
import { InlineNotice } from '../../ui/inline-notice';
import './publish-dialog.css';
import { Checkbox } from '../../ui/checkbox';
import { Dialog } from '../../ui/dialog';
import { Field } from '../../ui/field';
import { Input } from '../../ui/input';
import { LoadingPlaceholder } from '../../ui/loading-placeholder';
import { Textarea } from '../../ui/textarea';
import { createAssetApi } from '../assets/asset-api';
import { useProtectedImage } from '../assets/asset-content';
import { BlogApiError, type BlogMetadata, type BlogPostRecord, type BlogPreview, createBlogApi } from './blog-api';
import { automaticPostSlug, initialBlogMetadata, tagFromName } from './blog-metadata';
import { BlogMetadataAssistant } from './blog-metadata-assistant';
import { canonicalBlogTags } from './blog-tags';
import { PreviewFrame } from './preview-frame';
import { publicationStorage } from './publication-storage';
import { PublishFlow } from './publish-flow';

type PublishStep = 'information' | 'scope' | 'preview' | 'complete';
const publishSteps = [
  { value: 'information', label: '文章信息' },
  { value: 'scope', label: '发布范围' },
  { value: 'preview', label: '预览发布' },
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
  const client = useApiClient();
  const api = useMemo(() => apiOverride ?? createBlogApi(client), [client, apiOverride]);
  const assets = useMemo(() => createAssetApi(client), [client]);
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
  const [post, setPost] = useState<BlogPostRecord | null>(null);
  const [metadata, setMetadata] = useState<BlogMetadata>(() => initialBlogMetadata(title, content));
  const [loaded, setLoaded] = useState(false);
  const [knownTags, setKnownTags] = useState<BlogMetadata['tags']>([]);
  const tagCatalog = useRef(knownTags);
  tagCatalog.current = knownTags;
  const [sourceRevision, setSourceRevision] = useState(1);
  const [generating, setGenerating] = useState(false);
  const [aiNotice, setAiNotice] = useState('');
  const assistant = useMemo(() => new BlogMetadataAssistant(client), [client]);
  const aiRequest = useRef<AbortController | null>(null);
  const aiContent = useRef('');
  const coverInput = useRef<HTMLInputElement>(null);
  const titleInput = useRef<HTMLInputElement>(null);
  const slugInput = useRef<HTMLInputElement>(null);
  const [previewReady, setPreviewReady] = useState(false);
  const [preview, setPreview] = useState<BlogPreview | null>(null);
  const [unknown, setUnknown] = useState(false);
  const [resultUrl, setResultUrl] = useState<string | null>(null);
  const inputs = useRef({ metadata, post, beforePublish });
  inputs.current = { metadata, post, beforePublish };
  const article = useRef({ title, content });
  article.current = { title, content };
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
      queueMicrotask(() => triggerButton.current?.focus());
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
    setNotice('');
    setFocusStep(focus);
    setStep(value);
  };
  const attachments: { id: string; filename: string }[] = [];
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
  const stopAssistant = () => {
    aiRequest.current?.abort();
    aiRequest.current = null;
    setGenerating(false);
    void assistant.cancel();
  };
  useEffect(
    () => () => {
      aiRequest.current?.abort();
      aiRequest.current = null;
      void assistant.cancel();
    },
    [assistant, documentId],
  );
  useEffect(() => {
    if ((aiRequest.current || assistant.hasPending) && aiContent.current !== JSON.stringify({ title, content })) {
      stopAssistant();
      setAiNotice('文章已变化，请重新使用 AI 整理。已填写的信息已保留。');
    }
  }, [title, content]);
  const generateMetadata = async (
    baseline = inputs.current.metadata,
    revision = sourceRevision,
    fixedAddress = Boolean(post?.slug),
  ) => {
    if (aiRequest.current || flow.pending) return;
    const controller = new AbortController();
    aiRequest.current = controller;
    const snapshot = structuredClone(article.current);
    aiContent.current = JSON.stringify(snapshot);
    setGenerating(true);
    setAiNotice('正在阅读当前草稿并整理发布信息…');
    const timeout = setTimeout(() => controller.abort(new Error('AI 整理超时，可以重试或直接预览。')), 180000);
    try {
      const suggestion = await assistant.generate(
        { documentId, title: snapshot.title, content: snapshot.content, sourceRevision: revision },
        controller.signal,
      );
      const suggestedCatalog = (
        await Promise.all(
          suggestion.tags.map(tag =>
            api
              .tags({ q: tag.name })
              .then(page => page.items.map(({ name, slug }) => ({ name, slug })))
              .catch(() => []),
          ),
        )
      ).flat();
      if (
        aiRequest.current !== controller ||
        controller.signal.aborted ||
        article.current.title !== snapshot.title ||
        JSON.stringify(article.current.content) !== JSON.stringify(snapshot.content)
      )
        return;
      setMetadata(current => ({
        ...current,
        title: current.title === baseline.title ? suggestion.title : current.title,
        summary: current.summary === baseline.summary ? suggestion.summary : current.summary,
        tags:
          JSON.stringify(current.tags) === JSON.stringify(baseline.tags)
            ? canonicalBlogTags(suggestion.tags, baseline.tags, [...tagCatalog.current, ...suggestedCatalog])
            : current.tags,
        slug:
          !fixedAddress && current.slug === baseline.slug
            ? automaticPostSlug(suggestion.slug || suggestion.title, current.slug)
            : current.slug,
      }));
      setAiNotice('AI 已整理发布信息。你在等待期间修改的字段已保留，请检查后预览。');
    } catch (error) {
      if (aiRequest.current === controller) {
        setAiNotice(error instanceof Error ? error.message : 'AI 暂时不可用，已填写的信息仍可继续使用。');
        if (controller.signal.aborted) void assistant.cancel();
      }
    } finally {
      clearTimeout(timeout);
      if (aiRequest.current === controller) {
        aiRequest.current = null;
        setGenerating(false);
      }
    }
  };
  const start = () => {
    setOpen(true);
    setResultUrl(null);
    if (flow.pending) return;
    setStep('information');
    setFocusStep(false);
    stopAssistant();
    setLoaded(false);
    setKnownTags([]);
    setAiNotice('');
    void run(async () => {
      const source = await api.source(documentId);
      const value = source.post?.metadata ?? initialBlogMetadata(title, content);
      setOrigin(source.origin);
      setPost(source.post);
      setIsUpdate(source.post?.status === 'published');
      setSourceRevision(source.sourceRevision);
      setMetadata(value);
      setLoaded(true);
      void api
        .tags()
        .then(page => setKnownTags(page.items.map(({ name, slug }) => ({ name, slug }))))
        .catch(() => {
          /* Existing tags are optional; typing a new tag remains available. */
        });
      if (!source.post) void generateMetadata(value, source.sourceRevision, false);
    });
  };
  const next = () => {
    if (!metadata.title.trim()) {
      setNotice('请填写公开标题。');
      titleInput.current?.focus();
      return;
    }
    stopAssistant();
    moveTo('scope');
  };
  const prepare = () => {
    if (!loaded) return;
    if (!origin) {
      setNotice('博客地址尚未配置，请先到设置 → 博客中完成站点设置。');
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
    stopAssistant();
    void run(async () => {
      const value = await flow.prepare(() => inputs.current.beforePublish());
      setPreviewReady(false);
      setPreview(value);
      moveTo('preview');
    }, '正在保存并生成预览…');
  };
  const confirm = () =>
    void run(async () => {
      setUnknown(true);
      const receipt = await flow.confirm();
      setUnknown(false);
      setPreview(null);
      setResultUrl(receipt.url);
      // The publication receipt is authoritative. A later source read must not turn success into failure.
      moveTo('complete');
    });
  return (
    <>
      {unknown && <PendingPublicationGuard />}
      <Button
        ref={triggerButton}
        variant="ghost"
        className="shrink-0 gap-1.5 border-subtle px-3 font-normal"
        onClick={start}
        aria-label="发布到博客"
        title={disabledReason ?? '发布到博客'}
        disabled={Boolean(disabledReason)}
      >
        <GlobeIcon size={18} className="shrink-0" aria-hidden="true" />
        发布
      </Button>
      <Dialog
        open={open}
        onOpenChange={value => {
          if (!busy && !unknown) {
            if (!value) stopAssistant();
            setOpen(value);
          }
        }}
        className="publish-dialog w-[min(72rem,calc(100vw-2rem))] overflow-hidden p-0 [&[open]]:flex [&[open]]:flex-col"
        aria-labelledby="publish-title"
        aria-describedby="publish-description"
      >
        <header className="shrink-0 border-b border-subtle px-5 pt-5 pb-4 sm:px-6">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 id="publish-title" className="m-0 text-xl font-semibold tracking-tight">
                {isUpdate ? '更新博客文章' : '发布到博客'}
              </h2>
              <p id="publish-description" className="mt-1.5 mb-0 text-sm leading-6 text-muted">
                {step === 'complete' ? '本次确认的版本已公开。' : '整理信息、检查范围，再预览并确认公开。'}
              </p>
            </div>
            <Button
              variant="ghost"
              size="icon"
              className="shrink-0 rounded-full border border-subtle"
              aria-label="关闭"
              title={unknown ? '请先确认本次发布结果' : busy ? '正在处理，请稍候' : '关闭'}
              disabled={busy || unknown}
              onClick={() => {
                stopAssistant();
                setOpen(false);
              }}
            >
              <XIcon size={18} aria-hidden="true" />
            </Button>
          </div>
          {step !== 'complete' && (
            <nav className="mt-4" aria-label="发布步骤">
              <ol className="publish-step-list">
                {publishSteps.map((item, index) => {
                  const selected = step === item.value;
                  const completed = publishSteps.findIndex(value => value.value === step) > index;
                  return (
                    <li key={item.value} className="min-w-0">
                      <Button
                        variant="ghost"
                        className="publish-step"
                        aria-current={selected ? 'step' : undefined}
                        disabled={
                          busy ||
                          unknown ||
                          !loaded ||
                          (item.value === 'scope' && step === 'information') ||
                          (item.value === 'preview' && !preview)
                        }
                        onClick={() => {
                          stopAssistant();
                          moveTo(item.value, false);
                        }}
                      >
                        <span
                          className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-xs ${selected ? 'border-accent' : 'border-subtle'}`}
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
          className="publish-workbench min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5 sm:px-6"
        >
          {step === 'complete' && resultUrl ? (
            <section
              className="flex min-h-52 flex-col items-center justify-center py-5 text-center"
              aria-label="发布结果"
            >
              <span className="mb-4 flex h-12 w-12 items-center justify-center rounded-full border border-subtle bg-panel text-success">
                <CheckIcon size={26} aria-hidden="true" />
              </span>
              <h3 ref={stepHeading} tabIndex={-1} className="m-0 text-xl font-semibold outline-none">
                {isUpdate ? '博客文章已更新' : '文章已发布'}
              </h3>
              <p role="status" className="mt-2 mb-5 text-sm leading-6 text-muted">
                读者现在可以看到这个版本。之后的修改需要再次确认发布。
              </p>
              <a
                href={resultUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={buttonClassName({ variant: 'primary' })}
              >
                查看博客文章 ↗
              </a>
              <p className="mt-3 mb-0 max-w-full break-all text-xs leading-6 text-muted">{resultUrl}</p>
            </section>
          ) : unknown && !preview ? (
            <section className="grid gap-3 py-3">
              <h3 ref={stepHeading} tabIndex={-1} className="m-0 text-base font-semibold outline-none">
                确认上次发布结果
              </h3>
              <p className="m-0 text-sm leading-7 text-muted">
                请求已发出，但尚未收到确定结果。重试会确认同一次发布，不会重复创建文章。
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
              <section hidden={step !== 'information'} className="publish-form-card">
                <h3
                  ref={step === 'information' ? stepHeading : undefined}
                  tabIndex={-1}
                  className="m-0 mb-4 text-base font-semibold outline-none"
                >
                  文章信息
                </h3>
                <section className="publish-assistant-card" aria-label="AI 发布信息">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-sm font-medium">
                      <SparkleIcon size={18} aria-hidden="true" />
                      AI 整理发布信息
                    </div>
                    <div className="flex items-center gap-2">
                      {generating && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            stopAssistant();
                            setAiNotice('已停止 AI 整理，仍可使用当前信息继续预览。');
                          }}
                        >
                          停止整理
                        </Button>
                      )}
                      <Button
                        size="sm"
                        busy={generating}
                        disabled={busy || unknown}
                        onClick={() => void generateMetadata()}
                      >
                        AI 整理
                      </Button>
                    </div>
                  </div>
                  <p className="mt-2 mb-0 text-xs leading-6 text-muted" role="status">
                    {aiNotice || '自动整理标题、摘要和标签，你可以直接修改。'}
                  </p>
                </section>
                <fieldset disabled={busy || unknown} className="m-0 grid min-w-0 gap-5 border-0 p-0">
                  <Field label="公开标题">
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
                  <Field label="摘要" description="已从正文填写，可直接使用，也可让 AI 重新整理。">
                    {props => (
                      <Textarea
                        {...props}
                        value={metadata.summary}
                        rows={4}
                        className="resize-none"
                        maxLength={1000}
                        onChange={e => setMetadata({ ...metadata, summary: e.target.value })}
                      />
                    )}
                  </Field>
                  <Field label="标签" description="填写名称即可，标签网址会自动生成。">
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
              <section hidden={step !== 'scope'} className="publish-form-card">
                <h3
                  ref={step === 'scope' ? stepHeading : undefined}
                  tabIndex={-1}
                  className="m-0 mb-2 text-base font-semibold outline-none"
                >
                  发布范围
                </h3>
                <p className="mt-0 mb-5 text-sm leading-6 text-muted">
                  检查封面和可下载附件。正文会以本次预览的版本公开。
                </p>
                {!origin && <InlineNotice tone="error">博客地址尚未配置，请到设置 → 博客中完成站点设置。</InlineNotice>}
                <fieldset disabled={busy || unknown} className="m-0 grid min-w-0 gap-5 border-0 p-0">
                  <Field label="封面（可选）" description="支持 JPG、PNG、WebP、GIF 和 AVIF 图片。">
                    {props => (
                      <div className="flex flex-wrap items-center gap-4">
                        {metadata.coverAssetId ? (
                          <PublishCover assetId={metadata.coverAssetId} />
                        ) : (
                          <div className="flex h-20 w-32 items-center justify-center rounded-lg border border-subtle bg-panel text-subtle">
                            <ImageIcon size={26} aria-hidden="true" />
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
                            <Button variant="ghost" onClick={() => setMetadata({ ...metadata, coverAssetId: null })}>
                              移除封面
                            </Button>
                          )}
                        </div>
                      </div>
                    )}
                  </Field>
                  <details className="rounded-lg border border-subtle px-4 py-3">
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
                            <span className="break-all text-xs leading-6 text-muted">
                              {origin ?? '博客域名'}/blog/{metadata.slug}
                            </span>
                            {!post?.slug && (
                              <Button
                                size="sm"
                                variant="ghost"
                                className="justify-self-start"
                                onClick={() =>
                                  setMetadata({ ...metadata, slug: automaticPostSlug(metadata.title, metadata.slug) })
                                }
                              >
                                恢复自动网址
                              </Button>
                            )}
                          </div>
                        )}
                      </Field>
                      <label className="flex items-center gap-2 text-sm">
                        <Checkbox
                          checked={metadata.pinned}
                          onChange={e => setMetadata({ ...metadata, pinned: e.target.checked })}
                        />
                        首页置顶
                      </label>
                    </div>
                  </details>
                  {attachments.length > 0 && (
                    <section className="grid gap-3 border-t border-subtle pt-4" aria-label="附件下载权限">
                      <p className="m-0 text-sm leading-7 text-muted">选择允许读者下载的附件。</p>
                      {[...new Map(attachments.map(value => [value.id, value])).values()].map(asset => (
                        <label key={asset.id} className="flex min-w-0 items-center gap-2 text-sm">
                          <Checkbox
                            checked={metadata.downloadAssetIds.includes(asset.id)}
                            onChange={e =>
                              setMetadata({
                                ...metadata,
                                downloadAssetIds: e.target.checked
                                  ? [...metadata.downloadAssetIds, asset.id]
                                  : metadata.downloadAssetIds.filter(id => id !== asset.id),
                              })
                            }
                          />
                          <span className="break-words">{asset.filename}</span>
                        </label>
                      ))}
                    </section>
                  )}
                </fieldset>
              </section>
              {preview && origin && step === 'preview' && (
                <section className="publish-preview-pane grid min-w-0 gap-4">
                  <h3 ref={stepHeading} tabIndex={-1} className="m-0 text-base font-semibold outline-none">
                    即将发布的版本
                  </h3>
                  <p className="m-0 text-sm leading-6 text-muted">检查文章效果。点击确认后，读者才能看到这个版本。</p>
                  {preview.warnings.map((warning, index) => (
                    <InlineNotice key={`${warning.blockId}-${index}`} tone="info">
                      {warning.message}
                    </InlineNotice>
                  ))}
                  <PreviewFrame key={preview.id} origin={origin} preview={preview} onReady={setPreviewReady} />
                  {preview.previousHtml && (
                    <details>
                      <summary>查看当前公开版本</summary>
                      <div className="mt-3 whitespace-pre-wrap rounded-lg border border-subtle p-4 text-sm">
                        {new DOMParser().parseFromString(preview.previousHtml, 'text/html').body.textContent}
                      </div>
                    </details>
                  )}
                </section>
              )}
            </>
          )}
          {loaded && step !== 'complete' && (
            <aside
              className={`publish-context-card ${step === 'preview' ? 'publish-context-preview' : ''}`}
              aria-label="公开快照说明"
            >
              <div className="publish-context-heading">
                <GlobeIcon size={20} aria-hidden="true" />
                <h3>{step === 'preview' ? '公开信息与许可' : '后台快照预览'}</h3>
              </div>
              {step === 'preview' ? (
                <>
                  <h4>{metadata.title}</h4>
                  <p>{metadata.summary || '未填写摘要'}</p>
                  <div className="publish-context-tags">
                    {metadata.tags.map(tag => (
                      <span key={tag.slug}>#{tag.name}</span>
                    ))}
                  </div>
                  <dl>
                    <dt>文章网址</dt>
                    <dd>/blog/{metadata.slug}</dd>
                    <dt>封面</dt>
                    <dd>{metadata.coverAssetId ? '已选择封面' : '未设置封面'}</dd>
                    <dt>允许下载的附件</dt>
                    <dd>{metadata.downloadAssetIds.length} 项</dd>
                  </dl>
                </>
              ) : (
                <div className="publish-preview-placeholder">
                  <GlobeIcon size={34} aria-hidden="true" />
                  <strong>保存文章后生成实际预览</strong>
                  <p>完成公开信息与媒体许可后，查看博客中的实际页面，再确认发布。</p>
                </div>
              )}
              <p className="publish-snapshot-note">
                发布会生成独立的公开只读快照。之后在知识库中继续编辑，需要再次预览并确认才会更新博客。
              </p>
            </aside>
          )}
        </div>
        <footer className="flex shrink-0 items-center justify-between gap-3 border-t border-subtle bg-raised px-5 py-4 sm:px-6">
          {step === 'complete' ? (
            <>
              <span className="text-xs text-muted">发布完成</span>
              <Button ref={doneButton} onClick={() => setOpen(false)}>
                完成
              </Button>
            </>
          ) : unknown ? (
            <>
              <span className="text-xs leading-5 text-muted">请先确认发布结果</span>
              <Button variant="primary" busy={busy} onClick={confirm}>
                {busy ? '正在确认发布…' : '重试并确认发布结果'}
              </Button>
            </>
          ) : step === 'information' ? (
            <>
              <span className="text-xs leading-5 text-muted">1 / 3 · 文章信息</span>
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
              <Button variant="primary" busy={busy} disabled={!loaded} onClick={prepare}>
                {busy ? busyLabel : '保存文章并预览'}
              </Button>
            </>
          ) : (
            <>
              <Button variant="ghost" disabled={busy} onClick={() => moveTo('scope')}>
                返回修改
              </Button>
              <Button variant="primary" busy={busy} disabled={!previewReady} onClick={confirm}>
                确认发布这个版本
              </Button>
            </>
          )}
        </footer>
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
  const [lookup, setLookup] = useState<{ query: string; items: BlogMetadata['tags']; failed: boolean } | null>(null);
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
    <div className="grid gap-3">
      {tags.length > 0 && (
        <ul className="m-0 flex list-none flex-wrap gap-2 p-0" aria-label="文章标签">
          {tags.map(tag => (
            <li
              key={tag.slug}
              className="flex min-w-0 items-center rounded-lg border border-subtle bg-panel pl-3 text-sm"
            >
              <span className="break-words">{tag.name}</span>
              <Button
                variant="ghost"
                size="icon"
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
        <Button
          aria-label="添加标签"
          disabled={!name.trim() || tags.length >= 20 || (!lookupReady && !lookupFailed)}
          onClick={add}
        >
          <PlusIcon size={18} aria-hidden="true" />
        </Button>
      </div>
      {tags.length < 20 && matches.some(value => !tags.some(tag => tag.slug === value.slug)) && (
        <div className="flex flex-wrap items-center gap-1.5" aria-label="已有标签建议">
          <span className="mr-1 text-xs text-muted">已有标签</span>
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
                className="border border-subtle"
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
        <p role="alert" className="m-0 text-xs text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
function PublishCover({ assetId }: { assetId: string }) {
  const image = useProtectedImage(assetId);
  return image.url ? (
    <img
      src={image.url}
      alt="当前封面"
      className="h-20 w-32 rounded-lg border border-subtle object-cover"
      onError={() => image.onError(image.version)}
    />
  ) : (
    <div
      role="img"
      aria-label="封面正在加载"
      className="flex h-20 w-32 items-center justify-center rounded-lg border border-subtle bg-panel text-subtle"
    >
      <ImageIcon size={26} aria-hidden="true" />
    </div>
  );
}
