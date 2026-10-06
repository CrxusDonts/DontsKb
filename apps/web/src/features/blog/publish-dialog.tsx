import { ImageIcon, PlusIcon, SparkleIcon, UploadSimpleIcon, XIcon } from '@phosphor-icons/react';
import type { EditorBlock, EditorDocument } from '@dontskb/editor';
import { useBlocker } from '@tanstack/react-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useApiClient } from '../../app/providers';
import { Button } from '../../ui/button';
import { Checkbox } from '../../ui/checkbox';
import { Dialog } from '../../ui/dialog';
import { Field } from '../../ui/field';
import { LoadingPlaceholder } from '../../ui/loading-placeholder';
import { Input } from '../../ui/input';
import { Textarea } from '../../ui/textarea';
import { useProtectedImage } from '../assets/asset-content';
import { automaticPostSlug, initialBlogMetadata, tagFromName } from './blog-metadata';
import { BlogMetadataAssistant } from './blog-metadata-assistant';
import { createAssetApi } from '../assets/asset-api';
import { BlogApiError, type BlogMetadata, type BlogPostRecord, type BlogPreview, createBlogApi } from './blog-api';
import { PreviewFrame } from './preview-frame';
import { publicationStorage } from './publication-storage';
import { PublishFlow } from './publish-flow';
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
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [origin, setOrigin] = useState<string | null>(null);
  const [post, setPost] = useState<BlogPostRecord | null>(null);
  const [metadata, setMetadata] = useState<BlogMetadata>(() => initialBlogMetadata(documentId, title, content));
  const [loaded, setLoaded] = useState(false);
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
      setOpen(true);
      setNotice('上次发布结果尚未确认，请沿用原请求重试。');
    }
  }, [flow]);
  const operation = useRef(false);

  useEffect(() => {
    if (flow.pending) return;
    flow.invalidate();
    setPreview(null);
  }, [content, title, metadata, flow]);
  const attachments: { id: string; filename: string }[] = [];
  const collect = (node: EditorBlock) => {
    if (node.type === 'attachment' && typeof node.attrs?.assetId === 'string')
      attachments.push({ id: node.attrs.assetId, filename: String(node.attrs.filename) });
    for (const child of node.content ?? []) collect(child);
  };
  collect(content);
  const run = async (action: () => Promise<void>) => {
    if (operation.current) return;
    operation.current = true;
    setBusy(true);
    setNotice('');
    try {
      await action();
    } catch (error) {
      if (error instanceof BlogApiError && [400, 401, 404, 409, 422].includes(error.status)) {
        flow.rejected();
        setPreview(null);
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
            ? suggestion.tags.map(
                tag =>
                  baseline.tags.find(
                    existing =>
                      existing.name.normalize('NFKC').toLowerCase() === tag.name.normalize('NFKC').toLowerCase(),
                  ) ?? tag,
              )
            : current.tags,
        slug:
          !fixedAddress && current.slug === baseline.slug
            ? automaticPostSlug(suggestion.slug || suggestion.title, documentId)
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
    stopAssistant();
    setLoaded(false);
    setAiNotice('');
    void run(async () => {
      const source = await api.source(documentId);
      const value = source.post?.metadata ?? initialBlogMetadata(documentId, title, content);
      setOrigin(source.origin);
      setPost(source.post);
      setSourceRevision(source.sourceRevision);
      setMetadata(value);
      setLoaded(true);
      if (!source.post) void generateMetadata(value, source.sourceRevision, false);
    });
  };
  const prepare = () => {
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
      setPreview(value);
    });
  };
  const confirm = () =>
    void run(async () => {
      setUnknown(true);
      const receipt = await flow.confirm();
      setUnknown(false);
      setPreview(null);
      setResultUrl(receipt.url);
      setNotice('已发布。后续修改需要再次预览并确认更新。');
      const source = await api.source(documentId);
      setPost(source.post);
      if (source.post) setMetadata(source.post.metadata);
      setOrigin(source.origin);
      setSourceRevision(source.sourceRevision);
      setLoaded(true);
    });
  return (
    <>
      {unknown && <PendingPublicationGuard />}
      <Button variant="ghost" onClick={start} title={disabledReason} disabled={Boolean(disabledReason)}>
        发布为博客
      </Button>
      <Dialog
        open={open}
        onOpenChange={value => {
          if (!busy && !unknown) {
            if (!value) stopAssistant();
            setOpen(value);
          }
        }}
        className="w-[min(48rem,calc(100vw-2rem))] p-5 sm:p-6"
        aria-labelledby="publish-title"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="publish-title" className="m-0 text-xl font-semibold tracking-tight">
              {post?.status === 'published' ? '更新博客文章' : '发布为博客'}
            </h2>
            <p className="mt-2 mb-0 text-sm leading-7 text-muted">先检查发布信息，再预览并确认公开。</p>
          </div>
          <Button
            variant="ghost"
            size="icon"
            aria-label="关闭"
            disabled={busy || unknown}
            onClick={() => {
              stopAssistant();
              setOpen(false);
            }}
          >
            <XIcon size={20} aria-hidden="true" />
          </Button>
        </div>
        {notice && (
          <p
            role="status"
            data-blog-notice
            className="my-4 rounded-lg border border-subtle bg-panel px-4 py-3 text-sm leading-7"
          >
            {notice}
          </p>
        )}
        {resultUrl && (
          <a
            href={resultUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="my-4 inline-block text-sm text-accent underline"
          >
            查看博客文章 ↗
          </a>
        )}
        {!loaded ? (
          busy ? (
            <LoadingPlaceholder list label="正在读取发布信息…" />
          ) : (
            !unknown && (
              <Button className="mt-4" onClick={start}>
                重新读取发布信息
              </Button>
            )
          )
        ) : (
          <>
            <section className="my-5 rounded-xl border border-subtle bg-panel p-4" aria-label="AI 发布信息">
              <div className="flex flex-wrap items-center justify-between gap-3">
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
                {aiNotice || '根据当前文章生成标题、摘要和标签，使用已配置的 AI 模型。'}
              </p>
            </section>
            {!origin && (
              <p className="my-4 text-sm leading-7 text-muted">博客地址尚未配置，请到设置 → 博客中完成站点设置。</p>
            )}
            <fieldset disabled={busy || unknown} aria-busy={busy} className="m-0 grid min-w-0 gap-5 border-0 p-0">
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
                    rows={3}
                    maxLength={1000}
                    onChange={e => setMetadata({ ...metadata, summary: e.target.value })}
                  />
                )}
              </Field>
              <Field label="标签" description="填写名称即可，标签网址会自动生成。">
                {props => (
                  <PublishTags {...props} tags={metadata.tags} onChange={tags => setMetadata({ ...metadata, tags })} />
                )}
              </Field>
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
                            });
                        }}
                      />
                      <Button onClick={() => coverInput.current?.click()} aria-describedby={props['aria-describedby']}>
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
                              setMetadata({ ...metadata, slug: automaticPostSlug(metadata.title, documentId) })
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
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-subtle pt-4">
                <p className="m-0 text-xs leading-6 text-muted">本次操作先保存并预览文章，确认后才会公开。</p>
                <Button variant="primary" busy={busy} onClick={prepare}>
                  保存文章并预览
                </Button>
              </div>
            </fieldset>
          </>
        )}
        {preview && origin && (
          <section className="mt-6 grid gap-4">
            <h3 className="m-0 text-base font-semibold">即将发布的版本</h3>
            {preview.warnings.map((warning, index) => (
              <p key={`${warning.blockId}-${index}`} className="text-sm text-muted">
                {warning.message}
              </p>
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
            <Button variant="primary" busy={busy} disabled={!unknown && !previewReady} onClick={confirm}>
              {unknown ? '重试并确认发布结果' : '确认发布这个版本'}
            </Button>
          </section>
        )}
        {unknown && !preview && (
          <Button variant="primary" busy={busy} disabled={!unknown && !previewReady} onClick={confirm}>
            重试并确认发布结果
          </Button>
        )}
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
  onChange,
  ...props
}: {
  tags: BlogMetadata['tags'];
  onChange: (tags: BlogMetadata['tags']) => void;
  id: string;
  'aria-invalid': boolean;
  'aria-describedby': string | undefined;
}) {
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const add = () => {
    const tag = tagFromName(name);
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
        <Button aria-label="添加标签" disabled={!name.trim() || tags.length >= 20} onClick={add}>
          <PlusIcon size={18} aria-hidden="true" />
        </Button>
      </div>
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
