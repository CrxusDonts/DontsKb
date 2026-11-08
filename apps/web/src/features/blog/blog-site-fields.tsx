import { Globe, Link, Plus, Trash2, Upload, CircleUser } from 'lucide-react';
import { type RefObject, useRef } from 'react';
import { Button } from '@dontskb/ui/kit/button';
import { EmptyState } from '../../ui/empty-state';
import { Field } from '../../ui/field';
import { Input } from '@dontskb/ui/kit/input';
import { Textarea } from '@dontskb/ui/kit/textarea';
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
    <fieldset
      disabled={disabled}
      aria-busy={busy}
      className="grid gap-3.5 m-0 min-w-0 border-0 p-0 disabled:opacity-80"
    >
      <section
        hidden={step !== 'basic'}
        className="[&[hidden]]:hidden grid gap-3 rounded-[14px] border border-solid border-kb-line p-3.5"
        aria-label="站点标识"
      >
        <h3 className="m-0 flex items-center gap-2 text-[13px] font-medium">
          <Globe size={20} aria-hidden="true" />
          站点标识与介绍
        </h3>
        <p className="m-0 text-[12px] leading-5 text-kb-fg-muted">名称和介绍用于博客首页与公开资料。</p>{' '}
        <div className="grid gap-3">
          <Field label="博客地址标识" className="[&>label]:text-[12px] [&>label]:text-kb-fg">
            {props => (
              <Input
                {...props}
                value={draft.siteKey}
                readOnly={siteKeyFixed}
                maxLength={100}
                placeholder="alice-notes"
                onChange={event => onChange({ ...draft, siteKey: event.target.value })}
              />
            )}
          </Field>
          <p className="m-0 text-[11.5px] leading-5 text-kb-fg-muted">
            地址为 /blog/{draft.siteKey || '你的标识'}；仅使用小写英文、数字和短横线，首次保存后固定。
          </p>
          <Field label="站点名称" className="[&>label]:text-[12px] [&>label]:text-kb-fg">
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
          <Field label="一句话介绍" className="[&>label]:text-[12px] [&>label]:text-kb-fg">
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
        className="[&[hidden]]:hidden grid gap-3 rounded-[14px] border border-solid border-kb-line p-3.5"
        aria-labelledby="blog-profile-heading"
      >
        <h3
          ref={step === 'basic' ? headingRef : undefined}
          tabIndex={-1}
          id="blog-profile-heading"
          className="m-0 text-[13px] font-medium"
        >
          站长资料
        </h3>
        <p className="m-0 text-[12px] leading-5 text-kb-fg-muted">名称、头像和介绍会显示在博客首页。</p>
        <Field
          label="头像"
          className="[&>label]:text-[12px] [&>label]:text-kb-fg"
          description="支持 JPG、PNG、WebP、GIF 和 AVIF 图片。"
        >
          {props => (
            <div className="flex flex-wrap items-center gap-4">
              <div className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-full border border-kb-control bg-kb-subtle text-kb-fg-faint">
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
                <Button onClick={() => avatarInput.current?.click()} aria-describedby={props['aria-describedby']}>
                  <Upload size={16} aria-hidden="true" />
                  {draft.avatarAssetId ? '更换头像' : '上传头像'}
                </Button>
                {draft.avatarAssetId && (
                  <Button variant="ghost" onClick={() => onChange({ ...draft, avatarAssetId: null })}>
                    移除头像
                  </Button>
                )}
              </div>
            </div>
          )}
        </Field>
        <Field label="身份 / 角色" className="[&>label]:text-[12px] [&>label]:text-kb-fg">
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
          className="[&>label]:text-[12px] [&>label]:text-kb-fg"
          description="显示在首页的 About 区域。"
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
        className="[&[hidden]]:hidden grid gap-3 rounded-[14px] border border-solid border-kb-line p-3.5"
        aria-labelledby="blog-about-heading"
      >
        <h3
          ref={step === 'about' ? headingRef : undefined}
          tabIndex={-1}
          id="blog-about-heading"
          className="m-0 text-[13px] font-medium"
        >
          关于页
        </h3>
        <p className="m-0 text-[12px] leading-5 text-kb-fg-muted">给愿意继续了解你的读者，多写一些。</p>
        <Field label="关于页正文">
          {props => (
            <Textarea
              {...props}
              value={about}
              rows={6}
              placeholder="介绍你的经历、兴趣，或这个博客的由来"
              onChange={e => onAboutChange(e.target.value)}
            />
          )}
        </Field>
      </section>
      <section
        hidden={step !== 'about'}
        className="[&[hidden]]:hidden grid gap-3 rounded-[14px] border border-solid border-kb-line p-3.5"
        aria-labelledby="blog-links-heading"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 id="blog-links-heading" className="m-0 text-[13px] font-medium">
              外部链接
            </h3>
            <p className="m-0 text-[12px] leading-5 text-kb-fg-muted">在首页展示你的社交账号、项目或其他站点。</p>
          </div>
          <Button
            disabled={draft.links.length >= 10}
            onClick={() => onChange({ ...draft, links: [...draft.links, { label: '', url: '' }] })}
          >
            <Plus size={16} aria-hidden="true" />
            添加链接
          </Button>
        </div>
        {draft.links.length ? (
          <div className="mt-4">
            {draft.links.map((link, index) => (
              <div
                key={index}
                className="grid min-w-0 items-end gap-3 border-b border-kb-line py-4 last:border-b-0 sm:grid-cols-[minmax(0,0.7fr)_minmax(0,1fr)_auto]"
              >
                <Field label={`链接 ${index + 1} 名称`}>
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
                <Field label={`链接 ${index + 1} 网址`}>
                  {props => (
                    <Input
                      {...props}
                      type="url"
                      autoComplete="url"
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
                <Button
                  variant="ghost"
                  size="sm"
                  className="justify-self-end"
                  aria-label={`移除链接 ${index + 1}`}
                  title="移除链接"
                  onClick={() => onChange({ ...draft, links: draft.links.filter((_, position) => position !== index) })}
                >
                  <Trash2 size={18} aria-hidden="true" />
                </Button>
              </div>
            ))}
          </div>
        ) : (
          <EmptyState icon={<Link size={24} />}>尚未添加链接。</EmptyState>
        )}
      </section>
    </fieldset>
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
    <CircleUser size={32} aria-label={image.error ? '头像暂时无法加载' : '正在加载头像'} />
  );
}
