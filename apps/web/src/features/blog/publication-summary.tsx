import { ArrowUpRightIcon, CheckIcon, GlobeIcon, ImageIcon } from '@phosphor-icons/react';
import { useProtectedImage } from '../assets/asset-content';
import type { BlogMetadata } from './blog-api';

/** Form illustration only; the actual public rendering comes from PreviewFrame. */
export function PublicationSummary({
  metadata,
  siteKey,
  origin,
  attachments,
  confirmation = false,
}: {
  metadata: BlogMetadata;
  siteKey: string | null;
  origin: string | null;
  attachments: number;
  confirmation?: boolean;
}) {
  const url = origin && siteKey ? `${origin}/blog/${siteKey}/${metadata.slug}` : '尚未配置博客地址';
  return (
    <aside className="publish-summary" aria-label={confirmation ? '公开信息与许可' : '文章卡片示意'}>
      <div className="publish-section-heading">
        <h3>{confirmation ? '将公开的版本' : '文章卡片'}</h3>
        <span>{confirmation ? '确认后生效' : '信息呈现示意'}</span>
      </div>
      <article className="publish-article-card">
        {!confirmation && metadata.coverAssetId && (
          <PublicationCover assetId={metadata.coverAssetId} label="文章卡片封面" />
        )}
        <div className="publish-article-content">
          <h4>{metadata.title || '尚未填写公开标题'}</h4>
          {!confirmation && <p>{metadata.summary || '未填写摘要'}</p>}
          {!confirmation && metadata.tags.length > 0 && (
            <div className="publish-context-tags">
              {metadata.tags.map(tag => (
                <span key={tag.slug}>#{tag.name}</span>
              ))}
            </div>
          )}
        </div>
        <div className="publish-destination">
          <span>
            <GlobeIcon size={14} aria-hidden="true" />
            发布到博客
          </span>
          <span title={origin ?? undefined}>
            {origin ? origin.replace(/^https?:\/\//, '').replace(/\/$/, '') : '未配置'}
            <ArrowUpRightIcon size={12} aria-hidden="true" />
          </span>
        </div>
      </article>
      {confirmation && (
        <p className="publish-url" title={url}>
          {url}
        </p>
      )}
      <section className="publish-scope-summary" aria-label="发布范围核对">
        <h4>公开范围</h4>
        <dl>
          <div>
            <dt>
              <CheckIcon size={14} aria-hidden="true" />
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
            <dd>
              {metadata.downloadAssetIds.length} / {attachments} 项
            </dd>
          </div>
        </dl>
      </section>
      <p className="publish-snapshot-note">
        {confirmation ? '只公开本次预览的版本。' : '保存后可检查真实博客页面。'}
        知识库中的后续修改，需要再次预览并确认才会更新博客。
      </p>
    </aside>
  );
}

export function PublicationCover({ assetId, label = '当前封面' }: { assetId: string; label?: string }) {
  const image = useProtectedImage(assetId);
  return image.url ? (
    <img src={image.url} alt={label} className="publish-cover-image" onError={() => image.onError(image.version)} />
  ) : (
    <div role="img" aria-label="封面正在加载" className="publish-cover-placeholder">
      <ImageIcon size={26} aria-hidden="true" />
    </div>
  );
}
