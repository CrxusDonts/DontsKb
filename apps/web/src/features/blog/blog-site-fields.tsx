import { Badge } from '@dontskb/ui/kit/badge';
import { Button, IconButton } from '@dontskb/ui/kit/button';
import { cn } from '@dontskb/ui/kit/cn';
import { Input } from '@dontskb/ui/kit/input';
import { Textarea } from '@dontskb/ui/kit/textarea';
import { Tooltip, TooltipProvider } from '@dontskb/ui/kit/tooltip';
import { CircleUser, FileText, Globe, Link, Lock, Plus, Trash2, Upload } from 'lucide-react';
import { type RefObject, useRef } from 'react';
import { EmptyState } from '../../ui/empty-state';
import { Field } from '../../ui/field';
import { useProtectedImage } from '../assets/asset-content';
import type { BlogSiteDraft } from './blog-api';

export function BlogSiteFields({
  draft,
  about,
  step,
  disabled,
  busy,
  siteKeyFixed,
  nameRef,
  headingRef,
  onChange,
  onAboutChange,
  onUpload,
}: {
  draft: BlogSiteDraft;
  about: string;
  step: 'basic' | 'about' | 'preview' | 'complete';
  disabled: boolean;
  busy: boolean;
  siteKeyFixed: boolean;
  nameRef: RefObject<HTMLInputElement | null>;
  headingRef: RefObject<HTMLHeadingElement | null>;
  onChange: (draft: BlogSiteDraft) => void;
  onAboutChange: (value: string) => void;
  onUpload: (file: File) => void;
}) {
  const avatarInput = useRef<HTMLInputElement>(null);
  return (
    <TooltipProvider>
      <fieldset
        disabled={disabled}
        aria-busy={busy}
        className="m-0 grid min-w-0 gap-4 border-0 p-0 disabled:opacity-80"
      >
        <section
          hidden={step !== 'basic'}
          className="grid gap-4 rounded-kb-surface border border-solid border-kb-line bg-kb-surface p-5 [&[hidden]]:hidden"
          aria-label="站点标识"
        >
          <div className="border-0 border-b border-solid border-kb-line pb-3">
            <h3 className="m-0 flex items-center gap-2 text-[14px] font-semibold text-kb-fg">
              <span className="inline-flex size-7 items-center justify-center rounded-kb-control bg-kb-tint text-kb-tint-fg">
                <Globe size={15} aria-hidden="true" />
              </span>
              站点标识与介绍
            </h3>
            <p className="mt-1 mb-0 text-[12px] leading-relaxed text-pretty text-kb-fg-muted">
              名称、标识与一句话介绍用于博客首页头部与公开地址。
            </p>
          </div>
          <div className="grid gap-4">
            <Field
              label="博客地址标识"
              description="仅使用小写英文、数字和短横线，首次保存后固定。"
              className="[&>label]:text-[12.5px] [&>label]:font-medium [&>label]:text-kb-fg"
            >
              {props => (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex h-[34px] shrink-0 items-center rounded-kb-control border border-solid border-kb-line bg-kb-sidebar px-2.5 font-kb-mono text-[12px] text-kb-fg-muted">
                    /blog/
                  </span>
                  <div className="min-w-[160px] flex-1">
                    <Input
                      {...props}
                      value={draft.siteKey}
                      readOnly={siteKeyFixed}
                      autoCorrect="off"
                      autoCapitalize="none"
                      spellCheck={false}
                      maxLength={100}
                      placeholder="alice-notes"
                      className={cn(siteKeyFixed && 'bg-kb-subtle/50 text-kb-fg-muted')}
                      onChange={event => onChange({ ...draft, siteKey: event.target.value })}
                    />
                  </div>
                  {siteKeyFixed && (
                    <Badge tone="neutral">
                      <Lock size={11} aria-hidden="true" />
                      已固定
                    </Badge>
                  )}
                </div>
              )}
            </Field>
            <Field label="站点名称" className="[&>label]:text-[12.5px] [&>label]:font-medium [&>label]:text-kb-fg">
              {props => (
                <Input
                  {...props}
                  ref={nameRef}
                  value={draft.name}
                  maxLength={100}
                  placeholder="你的名字或博客名称"
                  onChange={e => onChange({ ...draft, name: e.target.value })}
                />
              )}
            </Field>
            <Field
              label="一句话介绍"
              description="显示在博客主标题下方，简明概括这个站点的主题。"
              className="[&>label]:text-[12.5px] [&>label]:font-medium [&>label]:text-kb-fg"
            >
              {props => (
                <Input
                  {...props}
                  value={draft.tagline}
                  maxLength={200}
                  placeholder="用一句话介绍这个博客"
                  onChange={e => onChange({ ...draft, tagline: e.target.value })}
                />
              )}
            </Field>
          </div>
        </section>
        <section
          hidden={step !== 'basic'}
          className="grid gap-4 rounded-kb-surface border border-solid border-kb-line bg-kb-surface p-5 [&[hidden]]:hidden"
          aria-labelledby="blog-profile-heading"
        >
          <div className="border-0 border-b border-solid border-kb-line pb-3">
            <h3
              ref={step === 'basic' ? headingRef : undefined}
              tabIndex={-1}
              id="blog-profile-heading"
              className="m-0 flex items-center gap-2 text-[14px] font-semibold text-kb-fg outline-none"
            >
              <span className="inline-flex size-7 items-center justify-center rounded-kb-control bg-kb-sidebar text-kb-fg-muted">
                <CircleUser size={15} aria-hidden="true" />
              </span>
              站长资料
            </h3>
            <p className="mt-1 mb-0 text-[12px] leading-relaxed text-pretty text-kb-fg-muted">
              名称、头像和简介会展示在博客首页的作者资料卡中。
            </p>
          </div>
          <Field
            label="头像"
            className="[&>label]:text-[12.5px] [&>label]:font-medium [&>label]:text-kb-fg"
            description="支持 JPG、PNG、WebP、GIF 和 AVIF 图片。"
          >
            {props => (
              <div className="flex flex-wrap items-center gap-4 rounded-kb-card border border-solid border-kb-line bg-kb-panel p-3.5">
                <div className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-full border border-solid border-kb-line bg-kb-surface text-kb-fg-faint">
                  {draft.avatarAssetId ? (
                    <BlogAvatar assetId={draft.avatarAssetId} />
                  ) : (
                    <CircleUser size={32} aria-hidden="true" />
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
                      if (file) onUpload(file);
                    }}
                  />
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => avatarInput.current?.click()}
                    aria-describedby={props['aria-describedby']}
                  >
                    <Upload size={15} aria-hidden="true" />
                    {draft.avatarAssetId ? '更换头像' : '上传头像'}
                  </Button>
                  {draft.avatarAssetId && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => onChange({ ...draft, avatarAssetId: null })}
                    >
                      移除头像
                    </Button>
                  )}
                </div>
              </div>
            )}
          </Field>
          <Field label="身份 / 角色" className="[&>label]:text-[12.5px] [&>label]:font-medium [&>label]:text-kb-fg">
            {props => (
              <Input
                {...props}
                value={draft.role}
                maxLength={100}
                placeholder="例如：开发者 / 写作者"
                onChange={e => onChange({ ...draft, role: e.target.value })}
              />
            )}
          </Field>
          <Field
            label="首页 About 简介"
            className="[&>label]:text-[12.5px] [&>label]:font-medium [&>label]:text-kb-fg"
            description={`显示在首页的 About 区域 · ${draft.introduction.length} / 1000`}
          >
            {props => (
              <Textarea
                {...props}
                value={draft.introduction}
                rows={3}
                maxLength={1000}
                placeholder="简单介绍你自己，以及你关注的事情"
                onChange={e => onChange({ ...draft, introduction: e.target.value })}
              />
            )}
          </Field>
        </section>
        <section
          hidden={step !== 'about'}
          className="grid gap-4 rounded-kb-surface border border-solid border-kb-line bg-kb-surface p-5 [&[hidden]]:hidden"
          aria-labelledby="blog-about-heading"
        >
          <div className="flex flex-wrap items-start justify-between gap-2 border-0 border-b border-solid border-kb-line pb-3">
            <div>
              <h3
                ref={step === 'about' ? headingRef : undefined}
                tabIndex={-1}
                id="blog-about-heading"
                className="m-0 flex items-center gap-2 text-[14px] font-semibold text-kb-fg outline-none"
              >
                <span className="inline-flex size-7 items-center justify-center rounded-kb-control bg-kb-tint text-kb-tint-fg">
                  <FileText size={15} aria-hidden="true" />
                </span>
                关于页
              </h3>
              <p className="mt-1 mb-0 text-[12px] leading-relaxed text-pretty text-kb-fg-muted">
                给愿意继续了解你的读者，多写一些背景与近况。
              </p>
            </div>
            <Badge tone="neutral">{about.length} 字</Badge>
          </div>
          <Field label="关于页正文" className="[&>label]:text-[12.5px] [&>label]:font-medium [&>label]:text-kb-fg">
            {props => (
              <Textarea
                {...props}
                value={about}
                rows={7}
                placeholder="介绍你的经历、兴趣，或这个博客的由来"
                onChange={e => onAboutChange(e.target.value)}
              />
            )}
          </Field>
        </section>
        <section
          hidden={step !== 'about'}
          className="grid gap-4 rounded-kb-surface border border-solid border-kb-line bg-kb-surface p-5 [&[hidden]]:hidden"
          aria-labelledby="blog-links-heading"
        >
          <div className="flex flex-wrap items-start justify-between gap-3 border-0 border-b border-solid border-kb-line pb-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3
                  id="blog-links-heading"
                  className="m-0 flex items-center gap-2 text-[14px] font-semibold text-kb-fg"
                >
                  <span className="inline-flex size-7 items-center justify-center rounded-kb-control bg-kb-sidebar text-kb-fg-muted">
                    <Link size={15} aria-hidden="true" />
                  </span>
                  外部链接
                </h3>
                <Badge tone="neutral">{draft.links.length} / 10</Badge>
              </div>
              <p className="mt-1 mb-0 text-[12px] leading-relaxed text-pretty text-kb-fg-muted">
                在首页展示你的社交账号、项目主页或其他站点。
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              disabled={draft.links.length >= 10}
              onClick={() => onChange({ ...draft, links: [...draft.links, { label: '', url: '' }] })}
            >
              <Plus size={15} aria-hidden="true" />
              添加链接
            </Button>
          </div>
          {draft.links.length ? (
            <div className="grid gap-2.5">
              {draft.links.map((link, index) => (
                <div
                  key={index}
                  className="grid min-w-0 items-end gap-3 rounded-kb-card border border-solid border-kb-line bg-kb-panel p-3.5 sm:grid-cols-[minmax(0,0.72fr)_minmax(0,1fr)_auto]"
                >
                  <Field
                    label={`链接 ${index + 1} 名称`}
                    className="[&>label]:text-[12px] [&>label]:font-medium [&>label]:text-kb-fg"
                  >
                    {props => (
                      <Input
                        {...props}
                        maxLength={50}
                        value={link.label}
                        placeholder="例如：GitHub"
                        onChange={e =>
                          onChange({
                            ...draft,
                            links: draft.links.map((item, position) =>
                              position === index ? { ...item, label: e.target.value } : item,
                            ),
                          })
                        }
                      />
                    )}
                  </Field>
                  <Field
                    label={`链接 ${index + 1} 网址`}
                    className="[&>label]:text-[12px] [&>label]:font-medium [&>label]:text-kb-fg"
                  >
                    {props => (
                      <Input
                        {...props}
                        type="url"
                        autoComplete="url"
                        autoCorrect="off"
                        autoCapitalize="none"
                        spellCheck={false}
                        value={link.url}
                        placeholder="https://"
                        onChange={e =>
                          onChange({
                            ...draft,
                            links: draft.links.map((item, position) =>
                              position === index ? { ...item, url: e.target.value } : item,
                            ),
                          })
                        }
                      />
                    )}
                  </Field>
                  <Tooltip content="移除链接">
                    <IconButton
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="justify-self-end text-kb-fg-muted hover:bg-kb-danger-tint hover:text-kb-danger"
                      label={`移除链接 ${index + 1}`}
                      icon={<Trash2 size={16} aria-hidden="true" />}
                      onClick={() =>
                        onChange({ ...draft, links: draft.links.filter((_, position) => position !== index) })
                      }
                    />
                  </Tooltip>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState icon={<Link size={24} />}>尚未添加外部链接，可展示社交主页或作品集。</EmptyState>
          )}
        </section>
      </fieldset>
    </TooltipProvider>
  );
}

export function BlogAvatar({
  assetId,
  className,
  iconSize = 32,
}: {
  assetId: string;
  className?: string | undefined;
  iconSize?: number | undefined;
}) {
  const image = useProtectedImage(assetId);
  return image.url ? (
    <img
      src={image.url}
      alt="当前头像"
      className={cn('size-full object-cover', className)}
      onError={() => image.onError(image.version)}
    />
  ) : (
    <CircleUser size={iconSize} aria-label={image.error ? '头像暂时无法加载' : '正在加载头像'} />
  );
}
