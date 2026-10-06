import { type EditorDocument, extractPlainText } from '@dontskb/editor';
import { useBlocker } from '@tanstack/react-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useApiClient } from '../../app/providers';
import { Button } from '../../ui/button';
import { Input } from '../../ui/input';
import { Textarea } from '../../ui/textarea';
import { createAssetApi } from '../assets/asset-api';
import { BlogApiError, type BlogPostRecord, type BlogPreview, type BlogSiteDraft, createBlogApi } from './blog-api';
import { PreviewFrame } from './preview-frame';
import { publicationStorage } from './publication-storage';
import { PublishFlow } from './publish-flow';

const emptyDraft: BlogSiteDraft = {
  name: '',
  tagline: '',
  role: '',
  introduction: '',
  about: { type: 'doc', content: [{ type: 'paragraph', attrs: { blockId: 'about-empty' }, content: [] }] },
  avatarAssetId: null,
  links: [],
};
export function BlogSettings() {
  const client = useApiClient();
  const api = useMemo(() => createBlogApi(client), [client]);
  const assets = useMemo(() => createAssetApi(client), [client]);
  const [draft, setDraft] = useState<BlogSiteDraft>(emptyDraft);
  const [revision, setRevision] = useState(0);
  const [origin, setOrigin] = useState<string | null>(null);
  const [posts, setPosts] = useState<BlogPostRecord[]>([]);
  const [about, setAbout] = useState('');
  const [linkText, setLinkText] = useState('');
  const [previewReady, setPreviewReady] = useState(false);
  const [preview, setPreview] = useState<BlogPreview | null>(null);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [unknown, setUnknown] = useState(false);
  const state = useRef({ draft, revision });
  state.current = { draft, revision };
  const active = useRef(false);
  const withdrawal = useRef<{ id: string; baseRevision: number; operationId: string } | null>(null);
  const flow = useMemo(
    () => new PublishFlow(async value => api.prepareSite(value), api.publish, publicationStorage('site')),
    [api],
  );
  useEffect(() => {
    if (flow.pending) {
      setUnknown(true);
      setNotice('上次站点发布结果尚未确认，请重试。');
    }
  }, [flow]);
  useBlocker({
    disabled: !dirty && !unknown,
    enableBeforeUnload: dirty || unknown,
    shouldBlockFn: () => unknown || (dirty && !window.confirm('站点草稿尚未保存，确定离开？')),
  });
  const load = async () => {
    const [config, records] = await Promise.all([api.site(), api.posts()]);
    setOrigin(config.origin);
    setPosts(records);
    const value = config.site?.draft ?? emptyDraft;
    setDraft(value);
    setRevision(config.site?.revision ?? 0);
    setAbout(extractPlainText(value.about as unknown as EditorDocument));
    setLinkText(value.links.map(link => `${link.label} | ${link.url}`).join('\n'));
    setDirty(false);
  };
  useEffect(() => {
    let mounted = true;
    void load().catch(() => {
      if (mounted) setNotice('无法读取博客配置，请重试。');
    });
    return () => {
      mounted = false;
    };
  }, [api]);
  const change = (value: BlogSiteDraft) => {
    flow.invalidate();
    setPreview(null);
    setDraft(value);
    setDirty(true);
  };
  const run = async (action: () => Promise<void>) => {
    if (active.current) return;
    active.current = true;
    setBusy(true);
    setNotice('');
    try {
      await action();
    } catch (error) {
      if (error instanceof BlogApiError && [400, 401, 404, 409, 422].includes(error.status)) {
        flow.rejected();
        withdrawal.current = null;
        setUnknown(false);
        setPreview(null);
      }
      setUnknown(Boolean(flow.pending || withdrawal.current));
      setNotice(error instanceof Error ? error.message : '操作失败，请重试。');
    } finally {
      active.current = false;
      setBusy(false);
    }
  };
  const save = async () => {
    const result = await api.saveSite(state.current.revision, state.current.draft);
    setRevision(result.revision);
    setDirty(false);
    return result.revision;
  };
  const prepare = () =>
    void run(async () => {
      const result = await flow.prepare(save);
      setPreview(result);
    });
  const confirm = () =>
    void run(async () => {
      setUnknown(true);
      const result = await flow.confirm();
      setUnknown(false);
      setRevision(result.revision);
      setPreview(null);
      setNotice('站点资料已发布。');
    });
  const withdraw = (post: BlogPostRecord) =>
    void run(async () => {
      if (!withdrawal.current && !window.confirm(`撤回「${post.metadata.title}」？博客读者将无法继续访问文章和媒体。`))
        return;
      withdrawal.current ??= { id: post.id, baseRevision: post.revision, operationId: crypto.randomUUID() };
      setUnknown(true);
      const request = withdrawal.current;
      await api.withdraw(request.id, { baseRevision: request.baseRevision, operationId: request.operationId });
      withdrawal.current = null;
      setUnknown(false);
      setPosts(await api.posts());
      setNotice('文章已撤回。');
    });
  return (
    <section className="max-w-4xl">
      <h3 className="text-lg font-semibold">个人博客</h3>
      <p className="text-sm text-muted">独立站点的公开资料。保存草稿不会更新网站；预览并确认后才发布。</p>
      {origin ? (
        <a href={origin} target="_blank" rel="noopener noreferrer" className="text-accent underline">
          {origin} ↗
        </a>
      ) : (
        <p className="text-sm text-muted">服务器尚未配置 BLOG_ORIGIN，配置独立域名后可预览与发布。</p>
      )}
      <fieldset disabled={busy || unknown} className="mt-5 grid min-w-0 gap-4 border-0 p-0">
        {(['name', 'tagline', 'role', 'introduction'] as const).map((key, index) => (
          <label key={key}>
            {['站点名称', '一句话介绍', '身份 / 角色', '首页 About 简介'][index]}
            <Input
              value={draft[key]}
              maxLength={key === 'introduction' ? 1000 : key === 'tagline' ? 200 : 100}
              onChange={e => change({ ...draft, [key]: e.target.value })}
            />
          </label>
        ))}
        <label>
          关于页正文
          <Textarea
            value={about}
            rows={8}
            onChange={e => {
              setAbout(e.target.value);
              change({
                ...draft,
                about: {
                  type: 'doc',
                  content: e.target.value.split('\n').map(text => ({
                    type: 'paragraph',
                    attrs: { blockId: crypto.randomUUID() },
                    content: text ? [{ type: 'text', text }] : [],
                  })),
                },
              });
            }}
          />
        </label>
        <label>
          外部链接（每行：名称 | 完整网址）
          <Textarea
            value={linkText}
            onChange={e => {
              setLinkText(e.target.value);
              change({
                ...draft,
                links: e.target.value
                  .split('\n')
                  .filter(Boolean)
                  .map(line => {
                    const [label = '', url = ''] = line.split('|');
                    return { label: label.trim(), url: url.trim() };
                  }),
              });
            }}
          />
        </label>
        <label>
          头像
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
            className="block py-2"
            onChange={e => {
              const file = e.target.files?.[0];
              if (file)
                void run(async () => {
                  const result = await assets.upload(file);
                  change({ ...state.current.draft, avatarAssetId: result.id });
                });
            }}
          />
        </label>
        {draft.avatarAssetId && (
          <Button variant="ghost" onClick={() => change({ ...draft, avatarAssetId: null })}>
            移除头像
          </Button>
        )}
        <div className="flex flex-wrap gap-3">
          <Button
            onClick={() =>
              void run(async () => {
                await save();
                setNotice('草稿已保存，博客尚未更新。');
              })
            }
          >
            保存草稿
          </Button>
          <Button disabled={!origin || !draft.name.trim()} onClick={prepare}>
            预览站点资料
          </Button>
          <Button variant="ghost" onClick={() => void run(load)}>
            重新读取
          </Button>
        </div>
      </fieldset>
      {notice && (
        <p role="status" className="my-4 text-sm">
          {notice}
        </p>
      )}
      {preview && origin && (
        <section className="mt-6 grid gap-4">
          <PreviewFrame key={preview.id} origin={origin} preview={preview} onReady={setPreviewReady} />
          <Button disabled={busy || (!unknown && !previewReady)} onClick={confirm}>
            {unknown ? '重试并确认发布结果' : '确认发布站点资料'}
          </Button>
        </section>
      )}
      {unknown && !preview && flow.pending && (
        <Button disabled={busy || (!unknown && !previewReady)} onClick={confirm}>
          重试并确认站点发布结果
        </Button>
      )}
      <h3 className="mt-10 text-lg font-semibold">博客文章</h3>
      <div className="grid gap-3">
        {posts.map(post => (
          <div
            key={post.id}
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-subtle p-4"
          >
            <div>
              <strong className="text-sm">{post.metadata.title}</strong>
              <p className="m-0 text-xs text-muted">
                {post.status === 'published' ? '已发布' : post.status === 'withdrawn' ? '已撤回' : '草稿'} · 版本{' '}
                {post.currentVersion}
                {!post.sourceDocumentId && ' · 来源已删除'}
              </p>
            </div>
            <div className="flex gap-2">
              {post.status === 'published' && origin && (
                <a
                  className="text-sm text-accent"
                  target="_blank"
                  rel="noopener noreferrer"
                  href={`${origin}/blog/${post.slug}`}
                >
                  阅读 ↗
                </a>
              )}
              {post.sourceDocumentId && (
                <a href={`/documents/${post.sourceDocumentId}`} className="text-sm text-accent">
                  打开来源
                </a>
              )}
              {post.status === 'published' && (
                <Button
                  variant="ghost"
                  disabled={busy || (unknown && withdrawal.current?.id !== post.id)}
                  onClick={() => withdraw(post)}
                >
                  {withdrawal.current?.id === post.id ? '重试撤回' : '撤回'}
                </Button>
              )}
            </div>
          </div>
        ))}
        {!posts.length && <p className="text-sm text-muted">从文章右上角的页面操作中选择“发布为博客”。</p>}
      </div>
    </section>
  );
}
