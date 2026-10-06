import type { EditorBlock, EditorDocument } from '@dontskb/editor';
import { useBlocker } from '@tanstack/react-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useApiClient } from '../../app/providers';
import { Button } from '../../ui/button';
import { Checkbox } from '../../ui/checkbox';
import { Dialog } from '../../ui/dialog';
import { Input } from '../../ui/input';
import { Textarea } from '../../ui/textarea';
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
  const [metadata, setMetadata] = useState<BlogMetadata>({
    title,
    slug: '',
    summary: '',
    tags: [],
    pinned: false,
    coverAssetId: null,
    downloadAssetIds: [],
  });
  const [tagText, setTagText] = useState('');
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
  const start = () => {
    setOpen(true);
    setResultUrl(null);
    void run(async () => {
      const source = await api.source(documentId);
      setOrigin(source.origin);
      setPost(source.post);
      setTagText(source.post?.metadata.tags.map(tag => `${tag.name} | ${tag.slug}`).join('\n') ?? '');
      setMetadata(
        source.post?.metadata ?? {
          title,
          slug: '',
          summary: '',
          tags: [],
          pinned: false,
          coverAssetId: null,
          downloadAssetIds: [],
        },
      );
    });
  };
  const prepare = () =>
    void run(async () => {
      const value = await flow.prepare(() => inputs.current.beforePublish());
      setPreview(value);
    });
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
          if (!busy && !unknown) setOpen(value);
        }}
        className="w-[min(74rem,calc(100vw-2rem))]"
        aria-labelledby="publish-title"
      >
        <div className="flex items-center justify-between gap-4">
          <h2 id="publish-title">{post?.status === 'published' ? '更新博客文章' : '发布为博客'}</h2>
          <Button variant="ghost" disabled={busy || unknown} onClick={() => setOpen(false)}>
            关闭
          </Button>
        </div>
        <p className="text-sm text-muted">只发布本次预览中的内容。文章网址首次发布后保持固定；下载附件需要逐项允许。</p>
        {!origin && <p className="text-sm text-muted">请先在服务器配置独立博客域名，并在设置 → 博客中发布站点资料。</p>}
        <fieldset disabled={busy || unknown} className="grid min-w-0 gap-4 border-0 p-0">
          <label>
            公开标题
            <Input
              value={metadata.title}
              maxLength={200}
              onChange={e => setMetadata({ ...metadata, title: e.target.value })}
            />
          </label>
          <label>
            文章网址
            <Input
              value={metadata.slug}
              placeholder="例如 a-quiet-morning"
              maxLength={100}
              readOnly={Boolean(post?.slug)}
              onChange={e => setMetadata({ ...metadata, slug: e.target.value })}
            />
            <small className="text-muted">
              {origin ?? '博客域名'}/blog/{metadata.slug || 'article-slug'}
            </small>
          </label>
          <label>
            封面（可选）
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
              onChange={e => {
                const file = e.target.files?.[0];
                if (file)
                  void run(async () => {
                    const result = await assets.upload(file);
                    setMetadata({ ...inputs.current.metadata, coverAssetId: result.id });
                  });
              }}
            />
          </label>
          {metadata.coverAssetId && (
            <Button variant="ghost" onClick={() => setMetadata({ ...metadata, coverAssetId: null })}>
              移除封面
            </Button>
          )}
          <label>
            摘要
            <Textarea
              value={metadata.summary}
              maxLength={1000}
              onChange={e => setMetadata({ ...metadata, summary: e.target.value })}
            />
          </label>
          <label>
            标签（每行：名称 | 英文网址）
            <Textarea
              value={tagText}
              onChange={e => {
                setTagText(e.target.value);
                setMetadata({
                  ...metadata,
                  tags: e.target.value
                    .split('\n')
                    .filter(Boolean)
                    .map(line => {
                      const [name = '', slug = ''] = line.split('|');
                      return { name: name.trim(), slug: slug.trim() };
                    }),
                });
              }}
            />
          </label>
          <label className="flex items-center gap-2">
            <Checkbox
              checked={metadata.pinned}
              onChange={e => setMetadata({ ...metadata, pinned: e.target.checked })}
            />
            首页置顶
          </label>
          {[...new Map(attachments.map(value => [value.id, value])).values()].map(asset => (
            <label key={asset.id} className="flex items-center gap-2">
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
              允许读者下载：{asset.filename}
            </label>
          ))}
          <Button
            disabled={!origin || !metadata.title.trim() || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(metadata.slug)}
            onClick={prepare}
          >
            保存文章并预览
          </Button>
        </fieldset>
        {notice && (
          <p role="status" className="my-4 text-sm">
            {notice}
          </p>
        )}
        {resultUrl && (
          <a href={resultUrl} target="_blank" rel="noopener noreferrer" className="text-accent underline">
            查看博客文章 ↗
          </a>
        )}
        {preview && origin && (
          <section className="mt-6 grid gap-4">
            <h3>即将发布的版本</h3>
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
            <Button disabled={busy || (!unknown && !previewReady)} onClick={confirm}>
              {unknown ? '重试并确认发布结果' : '确认发布这个版本'}
            </Button>
          </section>
        )}
        {unknown && !preview && (
          <Button disabled={busy || (!unknown && !previewReady)} onClick={confirm}>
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
