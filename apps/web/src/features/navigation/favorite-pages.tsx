import { Button } from '../../ui/button';
import { IconButton } from '../../ui/toolbar-button';
import { StarIcon } from '@phosphor-icons/react';
import { useDocumentDisplayTitle } from './document-display-title';
import { type NavigationApi, useDocumentNavigation } from './use-document-navigation';

export function FavoritePages({
  onOpenDocument,
  currentDocumentId,
  workspaceId,
}: {
  workspaceId: string;
  onOpenDocument?: ((id: string) => void | Promise<void>) | undefined;
  currentDocumentId?: string | undefined;
}) {
  const displayTitle = useDocumentDisplayTitle();
  const navigation = useDocumentNavigation(workspaceId);
  if (!navigation.error && navigation.favorites.length === 0) return null;
  return (
    <section className="favorite-pages min-h-0 max-h-[30%] shrink overflow-auto px-2 py-2" aria-label="收藏页面">
      <h2 className="mt-0 mb-2 flex items-center gap-2 text-xs font-medium text-subtle">
        <StarIcon size={14} aria-hidden="true" />
        收藏
      </h2>
      {navigation.error ? (
        <p className="my-1 text-xs leading-relaxed text-danger" role="alert">
          收藏暂时无法加载。
          <Button
            variant="ghost"
            size="sm"
            className="ml-2 border-0 bg-transparent text-accent underline cursor-pointer"
            type="button"
            onClick={navigation.retry}
          >
            重试
          </Button>
        </p>
      ) : null}
      <ul className="m-0 list-none p-0">
        {navigation.favorites.map(item => (
          <li key={item.documentId}>
            <Button
              variant="ghost"
              size="sm"
              className="min-h-8 w-full truncate rounded-md border-0 bg-transparent px-2 py-1.5 text-left text-[0.8125rem] text-foreground cursor-pointer hover:bg-hover aria-[current=page]:bg-selected aria-[current=page]:font-medium [@media(pointer:coarse)]:min-h-11"
              type="button"
              aria-current={currentDocumentId === item.documentId ? 'page' : undefined}
              onClick={() => void onOpenDocument?.(item.documentId)}
              title={displayTitle(item.documentId, item.title, item.previewText ?? '', workspaceId)}
            >
              {displayTitle(item.documentId, item.title, item.previewText ?? '', workspaceId)}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
export function FavoriteButton({
  documentId,
  workspaceId,
  disabled = false,
  api,
}: {
  api?: NavigationApi | undefined;
  documentId: string;
  workspaceId: string;
  disabled?: boolean;
}) {
  const navigation = useDocumentNavigation(workspaceId, true, api);
  const favorite = navigation.favorites.some(item => item.documentId === documentId);
  return (
    <div className="favorite-action relative flex shrink-0">
      <IconButton
        className="icon-button size-8 p-0 aria-pressed:text-accent max-[600px]:size-11 pointer-coarse:size-11"
        type="button"
        aria-label={favorite ? '取消收藏页面' : '收藏页面'}
        aria-pressed={favorite}
        title={favorite ? '取消收藏' : '收藏页面'}
        disabled={disabled || navigation.isLoading || navigation.error !== null || navigation.favoritePending}
        onClick={() => navigation.favorite({ documentId, favorite: !favorite })}
      >
        <StarIcon className="shrink-0" size={18} weight={favorite ? 'fill' : 'regular'} aria-hidden="true" />
      </IconButton>
      {navigation.favoriteError && navigation.favoriteErrorDocumentId === documentId ? (
        <span
          className="absolute top-full right-0 z-2 w-max max-w-60 rounded-lg border border-solid border-subtle bg-raised p-2 text-xs shadow-lg"
          role="alert"
        >
          收藏未能更新。
          <Button
            variant="ghost"
            size="sm"
            className="ml-2 border-0 bg-transparent text-accent underline cursor-pointer"
            type="button"
            disabled={navigation.favoritePending}
            onClick={navigation.retryFavorite}
          >
            重试
          </Button>
        </span>
      ) : null}
    </div>
  );
}
