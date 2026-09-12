import { useQuery } from '@tanstack/react-query';
import type { DocumentApi } from '../documents/use-document';
import type { DocumentTreeItem } from './document-tree';
import { documentTreeQueryKey } from './use-document-tree';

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
function Path({ title, ancestors, onOpen }: Props & { ancestors: readonly DocumentTreeItem[] }) {
  return (
    <nav className="breadcrumbs" aria-label="当前位置">
      <ol>
        <li>
          <span>工作区</span>
        </li>
        {ancestors.length > 2 && (
          <li>
            <details
              className="breadcrumb-ancestors"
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
                    <button
                      type="button"
                      title={item.title}
                      disabled={!onOpen}
                      onClick={event => {
                        const details = event.currentTarget.closest('details');
                        if (details) details.open = false;
                        void onOpen?.(item.id);
                      }}
                    >
                      {item.title}
                    </button>
                  </li>
                ))}
              </ol>
            </details>
          </li>
        )}
        {(ancestors.length > 2 ? ancestors.slice(-1) : ancestors).map(item => (
          <li key={item.id}>
            <button type="button" title={item.title} disabled={!onOpen} onClick={() => void onOpen?.(item.id)}>
              {item.title}
            </button>
          </li>
        ))}
        <li aria-current="page">
          <span title={title}>{title}</span>
        </li>
      </ol>
    </nav>
  );
}
export function DocumentBreadcrumbs(props: Props & { api?: DocumentApi | undefined }) {
  return props.api ? <ConnectedPath {...props} api={props.api} /> : <Path {...props} ancestors={[]} />;
}
function ConnectedPath({ api, ...props }: Props & { api: DocumentApi }) {
  const tree = useQuery({ queryKey: documentTreeQueryKey, queryFn: () => api.listDocumentTree() });
  const items = (tree.data ?? []).filter(
    item => props.workspaceId === undefined || item.workspaceId === props.workspaceId,
  );
  return <Path {...props} ancestors={documentAncestors(items, props.currentId)} />;
}
