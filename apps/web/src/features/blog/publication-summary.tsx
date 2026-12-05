import { Button } from '@dontskb/ui/kit/button';
import { ArrowUpRight, Check, Globe, Image } from 'lucide-react';
import { useProtectedImage } from '../assets/asset-content';
import type { BlogMetadata } from './blog-api';

/** Form illustration only; the actual public rendering comes from PreviewFrame. */
export function PublicationSummary({
  metadata,
  articleUrl,
  origin,
  attachments,
  confirmation = false,
}: {
  metadata: BlogMetadata;
  articleUrl: string;
  origin: string | null;
  attachments: number;
  confirmation?: boolean;
}) {
  return (
    <aside className="grid min-w-0 gap-3.5" aria-label={confirmation ? '公开信息与许可' : '文章卡片示意'}>
      <div className="flex items-center justify-between gap-2 [&_h3]:m-0 [&_h3]:text-sm [&_h3]:font-semibold [&_h4]:m-0 [&_h4]:text-sm [&_h4]:font-semibold [&>span]:text-[11px] [&>span]:text-kb-fg-muted">
        <h3>{confirmation ? '将公开的版本' : '文章卡片'}</h3>
        <span>{confirmation ? '确认后生成页面' : '信息呈现示意'}</span>
      </div>
      <article className="kb-reading-sheet overflow-hidden rounded-kb-panel [&>img]:h-30 [&>img]:w-full [&>img]:rounded-none [&>[role=img]]:h-30 [&>[role=img]]:w-full [&>[role=img]]:rounded-none">
        {!confirmation && metadata.coverAssetId && (
          <PublicationCover assetId={metadata.coverAssetId} label="文章卡片封面" />
        )}
        <div className="p-5 [&_h4]:m-0 [&_h4]:mb-3 [&_h4]:line-clamp-3 [&_h4]:break-words [&_h4]:font-kb-ui [&_h4]:text-xl [&_h4]:font-semibold [&_h4]:text-kb-ink [&_p]:m-0 [&_p]:line-clamp-4 [&_p]:break-words [&_p]:text-[13px] [&_p]:leading-relaxed [&_p]:text-kb-ink-2">
          <h4>{metadata.title || '尚未填写公开标题'}</h4>
          {!confirmation && <p>{metadata.summary || '未填写摘要'}</p>}
          {!confirmation && metadata.tags.length > 0 && (
            <div className="mt-4 flex flex-wrap gap-1.5 [&>span]:rounded-full [&>span]:border-0 [&>span]:bg-kb-well [&>span]:px-2.5 [&>span]:py-0.5 [&>span]:text-[11px] [&>span]:text-kb-ink-2 [&>span]:break-words">
              {metadata.tags.map(tag => (
                <span key={tag.slug}>#{tag.name}</span>
              ))}
            </div>
          )}
        </div>
        <div className="flex items-center justify-between gap-3 border-t-[0.5px] border-kb-hairline px-4 py-3 text-[11px] text-kb-ink-2 [&>span]:flex [&>span]:min-w-0 [&>span]:items-center [&>span]:gap-1 [&>span]:break-all [&>span:last-child]:text-kb-amber">
          <span>
            <Globe size={14} aria-hidden="true" />
            发布到博客
          </span>
          <span title={origin ?? undefined}>
            {origin ? origin.replace(/^https?:\/\//, '').replace(/\/$/, '') : '未配置'}
            <ArrowUpRight size={12} aria-hidden="true" />
          </span>
        </div>
      </article>
      {confirmation && (
        <p className="m-0 break-all text-xs leading-relaxed text-kb-ink-2" title={articleUrl}>
          {articleUrl}
        </p>
      )}
      <section
        className="rounded-kb-tile border-0 bg-kb-well/50 p-4 [&_h4]:m-0 [&_h4]:mb-3 [&_h4]:text-xs [&_h4]:font-semibold [&_h4]:text-kb-ink-2 [&_dl]:m-0 [&_dl]:grid [&_dl]:gap-2.5 [&_dl]:text-xs [&_dl>div]:flex [&_dl>div]:justify-between [&_dl>div]:gap-2 [&_dt]:flex [&_dt]:items-center [&_dt]:gap-1 [&_dt]:text-kb-ink-2 [&_dd]:m-0 [&_dd]:whitespace-nowrap [&_dd]:text-kb-ink"
        aria-label="发布范围核对"
      >
        <h4>公开范围</h4>
        <dl>
          <div>
            <dt>
              <Check size={14} aria-hidden="true" />
              正文及图片、图表
            </dt>
            <dd>公开</dd>
          </div>
          <div>
            <dt>文章封面</dt>
            <dd>{metadata.coverAssetId ? '已设置' : '未设置'}</dd>
          </div>
          <div>
            <dt>可下载附件</dt>
            <dd className="kb-tabular">
              {metadata.downloadAssetIds.length} / {attachments} 项
            </dd>
          </div>
        </dl>
      </section>
      <p className="m-0 rounded-kb-tile border-0 bg-kb-well/40 p-3.5 text-xs leading-relaxed text-kb-ink-2">
        {confirmation ? '只公开本次预览的版本。' : '保存后可检查真实博客页面。'}
        知识库中的后续修改，需要再次预览并确认才会更新博客。
      </p>
    </aside>
  );
}

export function PublicationCover({ assetId, label = '当前封面' }: { assetId: string; label?: string }) {
  const image = useProtectedImage(assetId);
  if (image.error)
    return (
      <div className="grid gap-1 text-xs text-kb-fg-muted">
        <span role="alert">封面加载失败</span>
        <Button size="sm" variant="ghost" onClick={image.retry}>
          重试加载封面
        </Button>
      </div>
    );
  return image.url ? (
    <img
      src={image.url}
      alt={label}
      className="h-14 w-24 shrink-0 rounded-kb-ribbon object-cover"
      onError={() => image.onError(image.version)}
    />
  ) : (
    <div
      role="img"
      aria-label="封面正在加载"
      className="grid h-14 w-24 shrink-0 place-items-center rounded-kb-ribbon bg-kb-well text-kb-ink-2"
    >
      <Image size={26} aria-hidden="true" />
    </div>
  );
}
