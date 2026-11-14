import { Button } from '@dontskb/ui/kit/button';
import { useQuery } from '@tanstack/react-query';
import type { DocumentApi } from '../../documents/use-document';
import { useDocumentDisplayTitle } from '../../navigation/document-display-title';
import type { DocumentTreeItem } from '../tree/document-tree';
import { documentTreeQueryKey } from '../tree/use-document-tree';

export function documentAncestors(items: readonly DocumentTreeItem[], currentId?: string): DocumentTreeItem[] {
  const byId = new Map(items.map(item => [item.id, item]));
  const visited = new Set([currentId]);
  const ancestors: DocumentTreeItem[] = [];
  let parentId = currentId === undefined ? undefined : byId.get(currentId)?.parentId;
  while (parentId && !visited.has(parentId)) {
    visited.add(parentId);
    const parent = byId.get(parentId);
    if (!parent) break;
    ancestors.unshift(parent);
    parentId = parent.parentId;
  }
  return ancestors;
}

type Props = {
  title: string;
  currentId?: string | undefined;
  workspaceId?: string | undefined;
  onOpen?: ((id: string) => void | Promise<void>) | undefined;
};
function Path({ ancestors, onOpen }: Props & { ancestors: readonly DocumentTreeItem[] }) {
  if (!ancestors.length) return null;
  return (
    <nav
      className="min-w-0 text-kb-fg-muted [&_li]:inline-flex [&_li]:items-center [&_ol]:m-0 [&_ol]:flex [&_ol]:list-none [&_ol]:p-0 [&_button]:px-1 [&_button]:font-normal [&_button]:text-kb-fg-muted"
      aria-label="当前位置"
    >
      <ol>
        {ancestors.length > 2 && (
          <li>
            <details
              className="breadcrumb-ancestors relative [&_summary]:cursor-pointer [&_summary]:list-none [&_summary]:rounded [&_summary]:p-1.5 [&_summary::-webkit-details-marker]:hidden [&_ol]:absolute [&_ol]:top-full [&_ol]:left-0 [&_ol]:block! [&_ol]:w-[min(18rem,65vw)] [&_ol]:max-h-[50vh] [&_ol]:overflow-auto [&_ol]:rounded-lg [&_ol]:border [&_ol]:border-solid [&_ol]:border-kb-line [&_ol]:bg-kb-surface [&_ol]:p-2! [&_ol]:shadow-kb-overlay [&_li]:block! [&_button]:w-full [&_button]:max-w-full [&_button]:justify-start"
              onKeyDown={event => {
                if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  event.currentTarget.open = false;
                  event.currentTarget.querySelector('summary')?.focus();
                }
              }}
            >
              <summary aria-label="查看上级页面路径" title="查看上级页面路径">
                …
              </summary>
              <ol>
                {ancestors.slice(0, -1).map(item => (
                  <li key={item.id}>
                    <Button
                      variant="ghost"
                      size="sm"
                      type="button"
                      title={item.displayTitle ?? item.title}
                      disabled={!onOpen}
                      onClick={event => {
                        const details = event.currentTarget.closest('details');
                        if (details) details.open = false;
                        void onOpen?.(item.id);
                      }}
                    >
                      {item.displayTitle ?? item.title}
                    </Button>
                  </li>
                ))}
              </ol>
            </details>
          </li>
        )}
        {(ancestors.length > 2 ? ancestors.slice(-1) : ancestors).map(item => (
          <li key={item.id}>
            <Button
              variant="ghost"
              size="sm"
              type="button"
              title={item.displayTitle ?? item.title}
              disabled={!onOpen}
              onClick={() => void onOpen?.(item.id)}
            >
              {item.displayTitle ?? item.title}
            </Button>
            <span aria-hidden="true" className="px-1">
              /
            </span>
          </li>
        ))}
      </ol>
    </nav>
  );
}
export function DocumentBreadcrumbs(props: Props & { api?: DocumentApi | undefined }) {
  return props.api ? <ConnectedPath {...props} api={props.api} /> : <Path {...props} ancestors={[]} />;
}
function ConnectedPath({ api, ...props }: Props & { api: DocumentApi }) {
  const displayTitle = useDocumentDisplayTitle();
  const tree = useQuery({ queryKey: documentTreeQueryKey, queryFn: () => api.listDocumentTree() });
  const items = (tree.data ?? []).filter(
    item => props.workspaceId === undefined || item.workspaceId === props.workspaceId,
  );
  return (
    <Path
      {...props}
      ancestors={documentAncestors(items, props.currentId).map(item => ({
        ...item,
        displayTitle: displayTitle(item.id, item.title, item.previewText ?? '', item.workspaceId),
      }))}
    />
  );
}
