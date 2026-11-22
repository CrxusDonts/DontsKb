import { Badge } from '@dontskb/ui/kit/badge';
import { CircleUser, ExternalLink } from 'lucide-react';
import type { BlogSiteDraft } from './blog-api';
import { BlogAvatar } from './blog-site-fields';

export function BlogSitePreviewCard({
  draft,
  origin,
  about,
}: {
  draft: BlogSiteDraft;
  origin: string | null;
  about: string;
}) {
  const sitePath = `/blog/${draft.siteKey.trim() || 'your-site'}`;
  const validLinks = draft.links.filter(item => item.label.trim() || item.url.trim());
  const aboutPreview = about
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean)
    .slice(0, 2)
    .join(' ');
  const hostDisplay = origin ? origin.replace(/^https?:\/\//, '') : 'your-domain';

  return (
    <aside
      aria-label="首页资料示意"
      className="sticky top-5 overflow-hidden rounded-[14px] border border-solid border-kb-line bg-kb-surface shadow-[var(--shadow-sm)]"
    >
      <div className="flex items-center gap-2 border-0 border-b border-solid border-kb-line bg-kb-subtle/60 px-3.5 py-2">
        <span className="flex shrink-0 items-center gap-1" aria-hidden="true">
          <span className="size-2 rounded-full bg-kb-control" />
          <span className="size-2 rounded-full bg-kb-control" />
          <span className="size-2 rounded-full bg-kb-control" />
        </span>
        <span className="min-w-0 flex-1 truncate rounded-md border border-solid border-kb-line bg-kb-surface px-2 py-0.5 font-mono text-[11px] text-kb-fg-muted">
          {hostDisplay}
          {sitePath}
        </span>
      </div>
      <div className="grid gap-3.5 p-4">
        <div className="flex items-start gap-3">
          <div className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-full border border-solid border-kb-line bg-kb-subtle text-kb-fg-faint">
            {draft.avatarAssetId ? (
              <BlogAvatar assetId={draft.avatarAssetId} iconSize={24} />
            ) : (
              <CircleUser size={24} aria-hidden="true" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <p className="m-0 break-words text-[15px] font-semibold text-kb-fg">{draft.name.trim() || '我的博客'}</p>
              {draft.role.trim() && <Badge tone="neutral">{draft.role.trim()}</Badge>}
            </div>
            <p className="mt-1 mb-0 break-words text-[12px] leading-relaxed text-kb-fg-muted">
              {draft.tagline.trim() || '在这里写下一句话站点介绍'}
            </p>
          </div>
        </div>
        {(draft.introduction.trim() || aboutPreview) && (
          <div className="rounded-[10px] border border-solid border-kb-line bg-kb-subtle/35 p-3">
            {draft.introduction.trim() && (
              <p className="m-0 break-words text-[12px] leading-relaxed text-kb-fg">{draft.introduction.trim()}</p>
            )}
            {aboutPreview && (
              <p className="mt-2 mb-0 line-clamp-2 break-words border-0 border-t border-solid border-kb-line/70 pt-2 text-[11.5px] leading-relaxed text-kb-fg-muted">
                {aboutPreview}
              </p>
            )}
          </div>
        )}
        {validLinks.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {validLinks.slice(0, 6).map((item, index) => (
              <span
                key={`${item.label}-${index}`}
                className="inline-flex items-center gap-1 rounded-full border border-solid border-kb-line bg-kb-subtle/45 px-2.5 py-0.5 text-[11px] text-kb-fg-muted"
              >
                <ExternalLink size={10} aria-hidden="true" />
                <span>{item.label.trim() || item.url.trim()}</span>
              </span>
            ))}
          </div>
        )}
      </div>
      <div className="border-0 border-t border-solid border-kb-line bg-kb-subtle/40 px-4 py-2 text-[11px] text-kb-fg-faint">
        首页资料示意 · 公开效果以第 3 步预览为准
      </div>
    </aside>
  );
}
