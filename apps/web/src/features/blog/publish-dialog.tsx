import type { EditorBlock, EditorDocument } from '@dontskb/editor';
import { isImeComposing } from '@dontskb/editor/browser/ime';
import { Button, IconButton } from '@dontskb/ui/kit/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@dontskb/ui/kit/dialog';
import { Tooltip, TooltipProvider } from '@dontskb/ui/kit/tooltip';
import { useBlocker } from '@tanstack/react-router';
import {
  ArrowLeft as ArrowLeftIcon,
  ArrowRight as ArrowRightIcon,
  Check as CheckIcon,
  Globe,
  Globe as GlobeIcon,
  X as XIcon,
} from 'lucide-react';
import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useBackendClient } from '../../app/providers';
import { InlineNotice } from '../../ui/inline-notice';
import { LoadingPlaceholder } from '../../ui/loading-placeholder';
import { createAssetApi } from '../assets/asset-api';
import { documentPageMenuItemClass, PageActionSlotContext, PageActionTrigger } from '../shell/page-action-slot';
import { BlogApiError, type BlogMetadata, type BlogPostRecord, type BlogPreview, createBlogApi } from './blog-api';
import { initialBlogMetadata } from './blog-metadata';
import { PublicationResult } from './publication-result';
import { publicationStorage } from './publication-storage';
import { PublicationSummary } from './publication-summary';
import { PublishFlow } from './publish-flow';
import {
  PublishInformationStep,
  PublishPendingSection,
  PublishPreviewStep,
  PublishScopeStep,
} from './publish-step-panels';
import { useMetadataSuggestion } from './use-metadata-suggestion';

type PublishStep = 'information' | 'scope' | 'preview' | 'complete';
const publishSteps = [
  { value: 'information', label: '文章信息' },
  { value: 'scope', label: '发布范围' },
  { value: 'preview', label: '预览确认' },
] as const;

function collectUniqueAttachments(content: EditorDocument): { id: string; filename: string }[] {
  const attachments: { id: string; filename: string }[] = [];
  const collect = (node: EditorBlock) => {
    if (node.type === 'attachment' && typeof node.attrs?.assetId === 'string') {
      attachments.push({ id: node.attrs.assetId, filename: String(node.attrs.filename) });
    }
    for (const child of node.content ?? []) collect(child);
  };
  collect(content);
  return [...new Map(attachments.map(value => [value.id, value])).values()];
}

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
  const [coverBusy, setCoverBusy] = useState(false);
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
    if (!loaded || coverBusy) return;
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

  const uniqueAttachments = collectUniqueAttachments(content);
  const articleUrl = origin && siteKey ? `${origin}/blog/${siteKey}/${metadata.slug}` : '尚未配置博客地址';
  const terminal = step === 'complete' || unknown;
  const confirm = () =>
    void run(async () => {
      setUnknown(true);
      const receipt = await flow.confirm();
      setUnknown(false);
      setPreview(null);
      setResultUrl(receipt.url);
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
          if (!busy && !unknown && !value) close();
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
          onInteractOutside={event => event.preventDefault()}
          data-layout={terminal ? 'result' : step === 'preview' ? 'preview' : 'form'}
          aria-labelledby="publish-title"
          aria-describedby="publish-description"
        >
          <TooltipProvider>
            <header className="shrink-0 border-b-[0.5px] border-kb-hairline bg-transparent px-6 pt-5 max-sm:px-4">
              <div className="flex items-center gap-3 pb-4">
                <GlobeIcon size={20} aria-hidden="true" className="shrink-0 text-kb-amber max-sm:hidden" />
                <div className="min-w-0 flex-1">
                  <DialogTitle id="publish-title" className="font-kb-ui text-[20px] font-bold tracking-[-0.015em]">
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
                <nav className="border-t-[0.5px] border-kb-hairline py-2" aria-label="发布步骤">
                  <ol className="m-0 flex list-none justify-between gap-1 p-0 sm:gap-3">
                    {publishSteps.map((item, index) => {
                      const selected = step === item.value;
                      const completed = publishSteps.findIndex(value => value.value === step) > index;
                      return (
                        <li key={item.value} className="min-w-0">
                          <Button
                            variant="ghost"
                            size="sm"
                            className="group h-8 max-w-full justify-start gap-1 rounded-full px-2 text-[11.5px] text-kb-ink-2 aria-[current=step]:font-semibold aria-[current=step]:text-kb-amber forced-colors:aria-[current=step]:outline sm:gap-2 sm:text-xs"
                            aria-current={selected ? 'step' : undefined}
                            disabled={
                              busy ||
                              unknown ||
                              !loaded ||
                              (item.value === 'scope' && step === 'information') ||
                              (item.value === 'preview' && !preview)
                            }
                            onClick={() => moveTo(item.value, false)}
                          >
                            <span
                              className="grid size-4.5 shrink-0 place-items-center rounded-full border-[0.5px] border-kb-hairline bg-kb-well text-[10.5px] group-aria-[current=step]:border-kb-amber group-aria-[current=step]:bg-kb-amber group-aria-[current=step]:text-kb-on-solid sm:size-5 sm:text-[11px]"
                              aria-hidden="true"
                            >
                              {completed ? <CheckIcon size={11} /> : index + 1}
                            </span>
                            <span className="truncate">{item.label}</span>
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
              className={`grid min-h-0 flex-1 items-start gap-6 overflow-y-auto overscroll-contain bg-transparent p-6 [scrollbar-gutter:stable] [&>[hidden]]:hidden max-sm:p-4 ${terminal ? 'block' : step === 'preview' ? 'md:grid-cols-[minmax(0,17fr)_minmax(0,8fr)]' : 'md:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]'}`}
            >
              {step === 'complete' && resultUrl ? (
                <PublicationResult url={resultUrl} isUpdate={isUpdate} headingRef={stepHeading} />
              ) : unknown ? (
                <PublishPendingSection busy={busy} headingRef={stepHeading} />
              ) : !loaded ? (
                busy ? (
                  <LoadingPlaceholder list label="正在读取发布信息…" />
                ) : (
                  <Button onClick={start}>重新读取发布信息</Button>
                )
              ) : (
                <>
                  <PublishInformationStep
                    hidden={step !== 'information'}
                    disabled={busy || unknown}
                    metadata={metadata}
                    setMetadata={setMetadata}
                    post={post}
                    knownTags={knownTags}
                    api={api}
                    titleInput={titleInput}
                    suggestionGenerating={suggestion.generating}
                    suggestionNotice={suggestion.notice}
                    onGenerateSuggestion={() => suggestion.generate(metadata, Boolean(post?.slug))}
                  />
                  <PublishScopeStep
                    active={step === 'scope'}
                    disabled={busy || unknown}
                    documentId={documentId}
                    origin={origin}
                    articleUrl={articleUrl}
                    post={post}
                    metadata={metadata}
                    setMetadata={setMetadata}
                    assets={assets}
                    uniqueAttachments={uniqueAttachments}
                    onCoverBusy={setCoverBusy}
                    stepHeading={stepHeading}
                    slugInput={slugInput}
                  />
                  {preview && origin && step === 'preview' && (
                    <PublishPreviewStep
                      origin={origin}
                      preview={preview}
                      previewReady={previewReady}
                      onReady={setPreviewReady}
                      stepHeading={stepHeading}
                    />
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
            <footer className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t-[0.5px] border-kb-hairline bg-transparent px-6 py-3.5 max-sm:px-4">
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
                  <Button
                    aria-label={busy ? '正在确认发布…' : undefined}
                    variant="primary"
                    aria-busy={busy}
                    disabled={busy}
                    onClick={confirm}
                  >
                    重试并确认发布结果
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
                  <Button
                    aria-label={busy ? busyLabel : undefined}
                    variant="primary"
                    aria-busy={busy}
                    disabled={busy || coverBusy || !loaded}
                    onClick={prepare}
                  >
                    保存文章并预览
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
