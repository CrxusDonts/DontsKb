import { Star } from '@phosphor-icons/react';
import { useDocumentNavigation } from './use-document-navigation';
import './navigation.css';

export function FavoritePages({ onOpenDocument, currentDocumentId, workspaceId }: { workspaceId: string; onOpenDocument?: ((id: string) => void | Promise<void>) | undefined; currentDocumentId?: string | undefined }) {
  const navigation = useDocumentNavigation(workspaceId);
  return <section className="favorite-pages" aria-label="收藏页面">
    <h2><Star size={14} aria-hidden="true" />收藏</h2>
    {navigation.error ? <p role="alert">收藏暂时无法加载。<button type="button" onClick={navigation.retry}>重试</button></p> : null}
    {!navigation.error && navigation.favorites.length === 0 ? <p>{navigation.isLoading ? '正在加载…' : '点击页面顶部的星标，收藏常用页面。'}</p> : null}
    <ul>{navigation.favorites.map(item => <li key={item.documentId}><button type="button" aria-current={currentDocumentId === item.documentId ? 'page' : undefined}
      onClick={() => void onOpenDocument?.(item.documentId)} title={item.title}>{item.title}</button></li>)}</ul>
  </section>;
}
export function FavoriteButton({ documentId, workspaceId }: { documentId: string; workspaceId: string }) {
  const navigation = useDocumentNavigation(workspaceId);
  const favorite = navigation.favorites.some(item => item.documentId === documentId);
  return <div className="favorite-action">
    <button className="icon-button" type="button" aria-label={favorite ? '取消收藏页面' : '收藏页面'} aria-pressed={favorite}
      title={favorite ? '取消收藏' : '收藏页面'} disabled={navigation.isLoading || navigation.error !== null || navigation.favoritePending}
      onClick={() => navigation.favorite({ documentId, favorite: !favorite })}>
      <Star size={18} weight={favorite ? 'fill' : 'regular'} aria-hidden="true" />
    </button>
    {navigation.favoriteError ? <span role="alert">收藏未能更新，请重试。</span> : null}
  </div>;
}
