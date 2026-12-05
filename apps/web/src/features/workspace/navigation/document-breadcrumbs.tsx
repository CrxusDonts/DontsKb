import { Button } from '@dontskb/ui/kit/button';
import { useMediaQuery } from '../../../ui/use-media-query';
import { collectDocumentAncestors } from '../../documents/document-contract';
import type { DocumentApi } from '../../documents/use-document';
import { useDocumentDisplayTitle } from '../../navigation/document-display-title';
import type { DocumentTreeItem } from '../tree/document-tree';
import { useDocumentTree } from '../tree/use-document-tree';

type Props = {
  currentId?: string | undefined;
  workspaceId?: string | undefined;
  accountScope?: string | undefined;
  onOpen?: ((id: string) => void | Promise<void>) | undefined;
};
function Path({ ancestors, onOpen }: Pick<Props, 'onOpen'> & { ancestors: readonly DocumentTreeItem[] }) {
  const compact = useMediaQuery('(max-width: 639px)', false);
  if (!ancestors.length) return null;
  const collapsed = compact ? ancestors.length > 1 : ancestors.length > 2;
  const visibleAncestors = collapsed ? ancestors.slice(-1) : ancestors;
  return (
    <nav
      className="min-w-0 max-w-[45%] shrink-0 text-kb-ink-2 sm:max-w-[60%] [&_li]:inline-flex [&_li]:min-w-0 [&_li]:items-center [&_ol]:m-0 [&_ol]:flex [&_ol]:list-none [&_ol]:items-center [&_ol]:p-0 [&_button]:px-1.5 [&_button]:font-normal [&_button]:text-kb-ink-2"
      aria-label="当前位置"
    >
      <ol>
        {collapsed && (
          <li className="shrink-0">
            <details
              className="breadcrumb-ancestors relative [&_summary]:cursor-pointer [&_summary]:list-none [&_summary]:rounded-full [&_summary]:px-1.5 [&_summary]:py-1 [&_summary::-webkit-details-marker]:hidden"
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
              <ol className="kb-glass-chrome [--kb-elevation:var(--kb-shadow-overlay)] absolute top-full left-0 z-40 mt-1.5 block! max-h-[50vh] w-[min(18rem,65vw)] overflow-auto rounded-kb-panel p-1.5! font-kb-ui text-kb-ink motion-safe:animate-[kb-overlay-in_var(--kb-dur-overlay)_var(--kb-ease-out)] [&_li]:block! [&_button]:w-full [&_button]:max-w-full [&_button]:justify-start [&_button]:rounded-kb-ribbon [&_button:hover]:bg-kb-well [&_button:hover]:text-kb-ink">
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
                      <span className="truncate">{item.displayTitle ?? item.title}</span>
                    </Button>
                  </li>
                ))}
              </ol>
            </details>
          </li>
        )}
        {visibleAncestors.map(item => (
          <li key={item.id}>
            <Button
              variant="ghost"
              size="sm"
              type="button"
              className="max-w-[96px] justify-start sm:max-w-[180px]"
              title={item.displayTitle ?? item.title}
              disabled={!onOpen}
              onClick={() => void onOpen?.(item.id)}
            >
              <span className="truncate">{item.displayTitle ?? item.title}</span>
            </Button>
            <span aria-hidden="true" className="shrink-0 px-0.5 text-kb-ink-3 sm:px-1">
              /
            </span>
          </li>
        ))}
      </ol>
    </nav>
  );
}
export function DocumentBreadcrumbs(props: Props & { api?: DocumentApi | undefined }) {
  return props.api ? <ConnectedPath {...props} api={props.api} /> : <Path onOpen={props.onOpen} ancestors={[]} />;
}
function ConnectedPath({ api, ...props }: Props & { api: DocumentApi }) {
  const displayTitle = useDocumentDisplayTitle();
  const scope = props.accountScope ?? props.workspaceId;
  const tree = useDocumentTree(api, scope);
  return (
    <Path
      onOpen={props.onOpen}
      ancestors={collectDocumentAncestors(tree.items, props.currentId).map(item => ({
        ...item,
        displayTitle: displayTitle(item.id, item.title, item.previewText ?? '', item.ownerId),
      }))}
    />
  );
}
