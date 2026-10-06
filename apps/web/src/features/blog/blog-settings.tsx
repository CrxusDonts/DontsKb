import {
  ArrowSquareOutIcon,
  ArticleIcon,
  ArrowsClockwiseIcon,
  LinkIcon,
  PlusIcon,
  TrashIcon,
  UploadSimpleIcon,
  UserCircleIcon,
} from '@phosphor-icons/react';
import { type EditorDocument, extractPlainText } from '@dontskb/editor';
import { useBlocker } from '@tanstack/react-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useApiClient } from '../../app/providers';
import { Button, buttonClassName } from '../../ui/button';
import { confirmAction } from '../../ui/confirm-action';
import { EmptyState } from '../../ui/empty-state';
import { Field } from '../../ui/field';
import { LoadingPlaceholder } from '../../ui/loading-placeholder';
import { Input } from '../../ui/input';
import { Textarea } from '../../ui/textarea';
import { useProtectedImage } from '../assets/asset-content';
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
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const avatarInput = useRef<HTMLInputElement>(null);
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
    shouldBlockFn: async () => unknown || (dirty && !(await confirmAction('站点草稿尚未保存，离开后将丢失这些更改。'))),
  });
  const load = async () => {
    setLoading(true);
    try {
      const [config, records] = await Promise.all([api.site(), api.posts()]);
      setOrigin(config.origin);
      setPosts(records);
      const value = config.site?.draft ?? emptyDraft;
      setDraft(value);
      setRevision(config.site?.revision ?? 0);
      setAbout(extractPlainText(value.about as unknown as EditorDocument));
      setDirty(false);
      setLoaded(true);
    } finally {
      setLoading(false);
    }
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
    const result = await api.saveSite(state.current.revision, {
      ...state.current.draft,
      links: state.current.draft.links.map(link => ({ label: link.label.trim(), url: link.url.trim() })),
    });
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
      if (
        !withdrawal.current &&
        !(await confirmAction(`撤回「${post.metadata.title}」后，读者将无法访问文章和其中的媒体。`, {
          title: '撤回文章？',
          confirmLabel: '撤回文章',
          cancelLabel: '保留文章',
        }))
      )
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
    });
  return (
    <div className="min-w-0 max-w-3xl">
      <div className="flex flex-wrap items-start justify-between gap-3 pt-2">
        <p className="m-0 max-w-xl text-sm leading-7 text-muted">
          管理独立博客的公开资料。保存为草稿，预览并确认后更新网站。
        </p>
        {origin && (
          <a
            href={origin}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonClassName({ variant: 'ghost', size: 'sm', className: 'shrink-0' })}
          >
            访问博客 <ArrowSquareOutIcon size={16} aria-hidden="true" />
          </a>
        )}
      </div>
      {loaded && !origin && (
        <p className="mt-4 rounded-lg border border-subtle bg-panel px-4 py-3 text-sm leading-7 text-muted">
          博客地址尚未配置，配置独立域名后即可预览和发布。
        </p>
      )}
      {notice && (
        <p
          role="status"
          className="my-4 rounded-lg border border-subtle bg-panel px-4 py-3 text-sm leading-7 text-muted"
        >
          {notice}
        </p>
      )}
      {unknown && !preview && flow.pending && (
        <Button variant="primary" busy={busy} onClick={confirm}>
          重试并确认站点发布结果
        </Button>
      )}
      {loading ? (
        <LoadingPlaceholder list label="正在读取博客设置…" />
      ) : !loaded ? (
        <Button onClick={reload} disabled={busy}>
          <ArrowsClockwiseIcon size={16} aria-hidden="true" />
          重新读取
        </Button>
      ) : (
        <>
          <fieldset
            disabled={busy || unknown}
            aria-busy={busy}
            className="m-0 min-w-0 border-0 p-0 disabled:opacity-80"
          >
            <section className="border-b border-subtle py-6" aria-labelledby="blog-profile-heading">
              <h3 id="blog-profile-heading" className="mt-0 mb-2 text-base font-semibold tracking-tight">
                站点资料
              </h3>
              <p className="mt-0 mb-1 text-sm leading-7 text-muted">名称、头像和介绍会显示在博客首页。</p>
              <Field label="头像" layout="row" description="支持 JPG、PNG、WebP、GIF 和 AVIF 图片。">
                {props => (
                  <div className="flex flex-wrap items-center gap-4">
                    <div className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-full border border-control bg-panel text-subtle">
                      {draft.avatarAssetId ? (
                        <BlogAvatar assetId={draft.avatarAssetId} />
                      ) : (
                        <UserCircleIcon size={32} aria-hidden="true" />
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        {...props}
                        ref={avatarInput}
                        type="file"
                        hidden
                        accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
                        onChange={e => {
                          const file = e.currentTarget.files?.[0];
                          e.currentTarget.value = '';
                          if (file)
                            void run(async () => {
                              const result = await assets.upload(file);
                              change({ ...state.current.draft, avatarAssetId: result.id });
                            });
                        }}
                      />
                      <Button onClick={() => avatarInput.current?.click()} aria-describedby={props['aria-describedby']}>
                        <UploadSimpleIcon size={16} aria-hidden="true" />
                        {draft.avatarAssetId ? '更换头像' : '上传头像'}
                      </Button>
                      {draft.avatarAssetId && (
                        <Button variant="ghost" onClick={() => change({ ...draft, avatarAssetId: null })}>
                          移除头像
                        </Button>
                      )}
                    </div>
                  </div>
                )}
              </Field>
              <Field label="站点名称" layout="row">
                {props => (
                  <Input
                    {...props}
                    value={draft.name}
                    maxLength={100}
                    placeholder="你的名字或博客名称"
                    onChange={e => change({ ...draft, name: e.target.value })}
                  />
                )}
              </Field>
              <Field label="一句话介绍" layout="row">
                {props => (
                  <Input
                    {...props}
                    value={draft.tagline}
                    maxLength={200}
                    placeholder="用一句话介绍这个博客"
                    onChange={e => change({ ...draft, tagline: e.target.value })}
                  />
                )}
              </Field>
              <Field label="身份 / 角色" layout="row">
                {props => (
                  <Input
                    {...props}
                    value={draft.role}
                    maxLength={100}
                    placeholder="例如：开发者 / 写作者"
                    onChange={e => change({ ...draft, role: e.target.value })}
                  />
                )}
              </Field>
              <Field label="首页 About 简介" layout="row" description="显示在首页的 About 区域。">
                {props => (
                  <Textarea
                    {...props}
                    value={draft.introduction}
                    rows={3}
                    maxLength={1000}
                    placeholder="简单介绍你自己，以及你关注的事情"
                    onChange={e => change({ ...draft, introduction: e.target.value })}
                  />
                )}
              </Field>
            </section>
            <section className="border-b border-subtle py-6" aria-labelledby="blog-about-heading">
              <h3 id="blog-about-heading" className="mt-0 mb-2 text-base font-semibold tracking-tight">
                关于页
              </h3>
              <p className="mt-0 mb-1 text-sm leading-7 text-muted">给愿意继续了解你的读者，多写一些。</p>
              <Field label="关于页正文" layout="row">
                {props => (
                  <Textarea
                    {...props}
                    value={about}
                    rows={6}
                    placeholder="介绍你的经历、兴趣，或这个博客的由来"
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
                )}
              </Field>
            </section>
            <section className="border-b border-subtle py-6" aria-labelledby="blog-links-heading">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 id="blog-links-heading" className="mt-0 mb-2 text-base font-semibold tracking-tight">
                    外部链接
                  </h3>
                  <p className="m-0 text-sm leading-7 text-muted">在首页展示你的社交账号、项目或其他站点。</p>
                </div>
                <Button
                  disabled={draft.links.length >= 10}
                  onClick={() => change({ ...draft, links: [...draft.links, { label: '', url: '' }] })}
                >
                  <PlusIcon size={16} aria-hidden="true" />
                  添加链接
                </Button>
              </div>
              {draft.links.length ? (
                <div className="mt-4">
                  {draft.links.map((link, index) => (
                    <div
                      key={index}
                      className="grid min-w-0 items-end gap-3 border-b border-subtle py-4 last:border-b-0 sm:grid-cols-[minmax(0,0.7fr)_minmax(0,1fr)_auto]"
                    >
                      <Field label={`链接 ${index + 1} 名称`}>
                        {props => (
                          <Input
                            {...props}
                            maxLength={50}
                            value={link.label}
                            placeholder="例如：GitHub"
                            onChange={e =>
                              change({
                                ...draft,
                                links: draft.links.map((item, position) =>
                                  position === index ? { ...item, label: e.target.value } : item,
                                ),
                              })
                            }
                          />
                        )}
                      </Field>
                      <Field label={`链接 ${index + 1} 网址`}>
                        {props => (
                          <Input
                            {...props}
                            type="url"
                            autoComplete="url"
                            value={link.url}
                            placeholder="https://"
                            onChange={e =>
                              change({
                                ...draft,
                                links: draft.links.map((item, position) =>
                                  position === index ? { ...item, url: e.target.value } : item,
                                ),
                              })
                            }
                          />
                        )}
                      </Field>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="justify-self-end"
                        aria-label={`移除链接 ${index + 1}`}
                        title="移除链接"
                        onClick={() =>
                          change({ ...draft, links: draft.links.filter((_, position) => position !== index) })
                        }
                      >
                        <TrashIcon size={18} aria-hidden="true" />
                      </Button>
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState icon={<LinkIcon size={24} />}>尚未添加链接。</EmptyState>
              )}
            </section>
            <div className="flex flex-wrap items-center gap-2 py-5">
              <Button variant="primary" disabled={!origin || !draft.name.trim()} onClick={prepare}>
                预览站点资料
              </Button>
              <Button
                disabled={!dirty || !draft.name.trim()}
                onClick={() =>
                  void run(async () => {
                    await save();
                    setNotice('草稿已保存，博客尚未更新。');
                  })
                }
              >
                保存草稿
              </Button>
              <Button variant="ghost" onClick={reload}>
                <ArrowsClockwiseIcon size={16} aria-hidden="true" />
                重新读取
              </Button>
              <span className="text-xs leading-6 text-muted">
                {dirty ? '有未保存的更改' : revision > 0 ? '资料已保存为草稿' : '填写资料后可保存草稿'}
              </span>
            </div>
          </fieldset>
          {preview && origin && (
            <section className="border-t border-subtle py-6" aria-labelledby="blog-preview-heading">
              <h3 id="blog-preview-heading" className="mt-0 mb-2 text-base font-semibold">
                发布预览
              </h3>
              <p className="mt-0 mb-4 text-sm leading-7 text-muted">检查公开页面后，确认发布站点资料。</p>
              <PreviewFrame key={preview.id} origin={origin} preview={preview} onReady={setPreviewReady} />
              <div className="mt-4 flex flex-wrap gap-2">
                <Button variant="primary" busy={busy} disabled={!unknown && !previewReady} onClick={confirm}>
                  {unknown ? '重试并确认发布结果' : '确认发布站点资料'}
                </Button>
              </div>
            </section>
          )}
          <section className="border-t border-subtle py-6" aria-labelledby="blog-posts-heading">
            <h3 id="blog-posts-heading" className="mt-0 mb-2 text-base font-semibold tracking-tight">
              博客文章
            </h3>
            <p className="mt-0 mb-4 text-sm leading-7 text-muted">管理已发布的文章，或返回来源继续编辑。</p>
            {posts.length ? (
              <ul className="m-0 list-none p-0" aria-label="博客文章">
                {posts.map(post => (
                  <li
                    key={post.id}
                    className="flex min-w-0 flex-wrap items-center justify-between gap-3 border-b border-subtle py-4 last:border-b-0"
                  >
                    <div className="min-w-0 flex-1">
                      <h4 className="m-0 break-words text-sm font-medium">{post.metadata.title}</h4>
                      <p className="mt-1 mb-0 text-xs leading-6 text-muted">
                        <span
                          className={`mr-2 rounded-md px-2 py-1 ${post.status === 'published' ? 'bg-selected text-accent' : 'bg-panel text-muted'}`}
                        >
                          {post.status === 'published' ? '已发布' : post.status === 'withdrawn' ? '已撤回' : '草稿'}
                        </span>
                        版本 {post.currentVersion}
                        {!post.sourceDocumentId && ' · 来源已删除'}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-1">
                      {post.status === 'published' && origin && (
                        <a
                          className={buttonClassName({ variant: 'ghost', size: 'sm' })}
                          target="_blank"
                          rel="noopener noreferrer"
                          href={`${origin}/blog/${post.slug}`}
                        >
                          阅读 <ArrowSquareOutIcon size={14} aria-hidden="true" />
                        </a>
                      )}
                      {post.sourceDocumentId && (
                        <a
                          href={`/documents/${post.sourceDocumentId}`}
                          className={buttonClassName({ variant: 'ghost', size: 'sm' })}
                        >
                          打开来源
                        </a>
                      )}
                      {post.status === 'published' && (
                        <Button
                          variant="danger"
                          size="sm"
                          disabled={busy || (unknown && withdrawal.current?.id !== post.id)}
                          onClick={() => withdraw(post)}
                        >
                          {withdrawal.current?.id === post.id ? '重试撤回' : '撤回'}
                        </Button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState icon={<ArticleIcon size={24} />}>从文章右上角的页面操作中选择“发布为博客”。</EmptyState>
            )}
          </section>
        </>
      )}
    </div>
  );
}

function BlogAvatar({ assetId }: { assetId: string }) {
  const image = useProtectedImage(assetId);
  return image.url ? (
    <img
      src={image.url}
      alt="当前头像"
      className="size-full object-cover"
      onError={() => image.onError(image.version)}
    />
  ) : (
    <UserCircleIcon size={32} aria-label={image.error ? '头像暂时无法加载' : '正在加载头像'} />
  );
}
