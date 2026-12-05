import { Button } from '@dontskb/ui/kit/button';
import { Input } from '@dontskb/ui/kit/input';
import { Switch } from '@dontskb/ui/kit/switch';
import { Textarea } from '@dontskb/ui/kit/textarea';
import { Clock as ClockIcon, File as FileIcon, Sparkles } from 'lucide-react';
import type { Dispatch, RefObject, SetStateAction } from 'react';
import { Field } from '../../ui/field';
import { InlineNotice } from '../../ui/inline-notice';
import type { createAssetApi } from '../assets/asset-api';
import type { BlogMetadata, BlogPostRecord, BlogPreview, createBlogApi } from './blog-api';
import { BlogCoverField } from './blog-cover-field';
import { automaticPostSlug } from './blog-metadata';
import { PreviewFrame } from './preview-frame';
import { PublishTags } from './publish-tags-input';

export function PublishPendingSection({
  busy,
  headingRef,
}: {
  busy: boolean;
  headingRef: RefObject<HTMLHeadingElement | null>;
}) {
  return (
    <section
      className="flex flex-col items-center gap-4.5 text-center [&_h3]:m-0 [&_h3]:text-[22px] [&_h3]:font-semibold [&_h3]:outline-none [&>p]:m-0 [&>p]:max-w-[360px] [&>p]:text-[13px] [&>p]:leading-relaxed [&>p]:text-kb-ink-2"
      aria-label="发布结果待确认"
    >
      <span className="grid size-13 place-items-center rounded-full border border-transparent bg-kb-accent-soft text-kb-amber forced-colors:border-current">
        <ClockIcon size={26} aria-hidden="true" />
      </span>
      <h3 ref={headingRef} tabIndex={-1}>
        {busy ? '正在确认发布…' : '发布结果待确认'}
      </h3>
      <p role="status">
        {busy
          ? '正在核实这个版本是否已公开，请稍候。'
          : '请求已发出，但尚未收到确定结果。重试会确认同一次发布，不会重复创建文章。'}
      </p>
    </section>
  );
}

export function PublishInformationStep({
  hidden,
  disabled,
  metadata,
  setMetadata,
  post,
  knownTags,
  api,
  titleInput,
  suggestionGenerating,
  suggestionNotice,
  onGenerateSuggestion,
}: {
  hidden: boolean;
  disabled: boolean;
  metadata: BlogMetadata;
  setMetadata: Dispatch<SetStateAction<BlogMetadata>>;
  post: BlogPostRecord | null;
  knownTags: BlogMetadata['tags'];
  api: ReturnType<typeof createBlogApi>;
  titleInput: RefObject<HTMLInputElement | null>;
  suggestionGenerating: boolean;
  suggestionNotice: string;
  onGenerateSuggestion: () => void;
}) {
  return (
    <section hidden={hidden} className="min-w-0 rounded-kb-tile border-0 bg-kb-well/45 p-5">
      <fieldset disabled={disabled} className="m-0 grid min-w-0 gap-3 border-0 p-0">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <Button
            size="sm"
            variant="ghost"
            className="gap-1.5"
            busy={suggestionGenerating}
            onClick={onGenerateSuggestion}
          >
            <Sparkles size={15} aria-hidden="true" /> AI 整理发布信息
          </Button>
          <span role="status" className="text-xs leading-relaxed text-kb-fg-muted">
            {suggestionNotice}
          </span>
        </div>
        <Field label="公开标题" className="gap-1.5 [&>label]:text-[13px] [&>label]:text-kb-fg [&_p]:text-kb-fg-muted">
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
        <Field label="标签" className="gap-1.5 [&>label]:text-[13px] [&>label]:text-kb-fg [&_p]:text-kb-fg-muted">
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
  );
}

export function PublishScopeStep({
  active,
  disabled,
  documentId,
  origin,
  articleUrl,
  post,
  metadata,
  setMetadata,
  assets,
  uniqueAttachments,
  onCoverBusy,
  stepHeading,
  slugInput,
}: {
  active: boolean;
  disabled: boolean;
  documentId: string;
  origin: string | null;
  articleUrl: string;
  post: BlogPostRecord | null;
  metadata: BlogMetadata;
  setMetadata: Dispatch<SetStateAction<BlogMetadata>>;
  assets: ReturnType<typeof createAssetApi>;
  uniqueAttachments: { id: string; filename: string }[];
  onCoverBusy: (busy: boolean) => void;
  stepHeading: RefObject<HTMLHeadingElement | null>;
  slugInput: RefObject<HTMLInputElement | null>;
}) {
  return (
    <section
      hidden={!active}
      className="min-w-0 [&>fieldset>div]:rounded-kb-tile [&>fieldset>div]:border-0 [&>fieldset>div]:bg-kb-well/45 [&>fieldset>div]:p-4"
    >
      <h3 ref={active ? stepHeading : undefined} tabIndex={-1} className="m-0 mb-1 text-sm font-semibold outline-none">
        发布范围
      </h3>
      <p className="mt-0 mb-3 text-sm leading-5 text-kb-fg-muted">
        检查封面和可下载附件。正文中的图片与图表会公开，附件下载由你选择。
      </p>
      {!origin && <InlineNotice tone="error">博客地址尚未配置，请到设置 → 博客中完成站点设置。</InlineNotice>}
      <fieldset disabled={disabled} className="m-0 grid min-w-0 gap-3 border-0 p-0">
        {active && (
          <BlogCoverField
            key={documentId}
            disabled={disabled}
            assets={assets}
            assetId={metadata.coverAssetId}
            onBusy={onCoverBusy}
            onChange={coverAssetId => setMetadata(current => ({ ...current, coverAssetId }))}
          />
        )}
        {uniqueAttachments.length > 0 && (
          <section
            className="grid gap-2 rounded-kb-tile border-0 bg-kb-well/45 p-4 [&>p]:m-0 [&>p]:text-xs [&>p]:leading-relaxed [&>p]:text-kb-ink-2"
            aria-label="附件下载权限"
          >
            <div className="flex items-center justify-between gap-2 [&_h3]:m-0 [&_h3]:text-sm [&_h3]:font-semibold [&_h4]:m-0 [&_h4]:text-sm [&_h4]:font-semibold [&>span]:text-[11px] [&>span]:text-kb-ink-2">
              <h4>附件下载</h4>
              <span className="kb-tabular">
                已允许 {metadata.downloadAssetIds.length} / {uniqueAttachments.length} 项
              </span>
            </div>
            <p>未勾选的附件不提供公开下载。</p>
            <div className="overflow-hidden rounded-kb-tile border-0 bg-kb-well/60 divide-y divide-kb-hairline">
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
        <details className="rounded-kb-tile border-0 bg-kb-well/45 px-4 py-3">
          <summary className="cursor-pointer text-sm font-medium">更多选项</summary>
          <div className="mt-4 grid gap-4">
            <Field
              label="文章网址"
              description={post?.slug ? '文章已发布，网址保持固定。' : '已自动生成，无需填写。首次发布后保持固定。'}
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
  );
}

export function PublishPreviewStep({
  origin,
  preview,
  previewReady,
  onReady,
  stepHeading,
}: {
  origin: string;
  preview: BlogPreview;
  previewReady: boolean;
  onReady: (ready: boolean) => void;
  stepHeading: RefObject<HTMLHeadingElement | null>;
}) {
  return (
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
      <div className="kb-reading-sheet overflow-hidden rounded-kb-hero-panel [&_iframe]:block [&_iframe]:h-[min(430px,54dvh)] [&_iframe]:w-full [&_iframe]:rounded-none [&_iframe]:border-0 [&>p[role=alert]]:m-0 [&>p[role=alert]]:p-3 [&>p[role=alert]]:text-kb-danger">
        <PreviewFrame key={preview.id} origin={origin} preview={preview} onReady={onReady} />
      </div>
    </section>
  );
}
