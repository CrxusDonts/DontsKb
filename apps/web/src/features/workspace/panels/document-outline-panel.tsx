import type { EditorDocument } from '@dontskb/editor';
import { Button } from '@dontskb/ui/kit/button';
import { List as ListBulletsIcon } from 'lucide-react';
import { type RefObject, useLayoutEffect, useMemo, useRef } from 'react';
import { EmptyState } from '../../../ui/empty-state';
import { deriveDocumentOutline } from '../../documents/document-outline';
import { useWorkspaceLiveContent } from '../workspace-live-content';
import { useActiveHeading } from './use-active-heading';

export function DocumentOutlinePanel({
  documentId,
  content,
  editorRoot,
  onOpen,
}: {
  documentId?: string | undefined;
  content?: EditorDocument | undefined;
  editorRoot: RefObject<HTMLElement | null>;
  onOpen?: ((id: string, blockId?: string) => void | Promise<void>) | undefined;
}) {
  const live = useWorkspaceLiveContent(documentId);
  const snapshot = live ? live.documentContent : content;
  const entries = useMemo(() => (snapshot ? deriveDocumentOutline(snapshot) : []), [snapshot]);
  const active = useActiveHeading(editorRoot, documentId);
  const panelRef = useRef<HTMLElement>(null);
  const firstLevel = entries.length ? Math.min(...entries.map(entry => entry.level)) : 1;
  useLayoutEffect(() => {
    const panel = panelRef.current;
    const current = panel?.querySelector<HTMLElement>('[aria-current="location"]');
    if (!panel || !current) return;
    const viewport = panel.getBoundingClientRect();
    const headingHeight = panel.querySelector('.document-outline-heading')?.getBoundingClientRect().height ?? 0;
    const bounds = current.getBoundingClientRect();
    if (bounds.top < viewport.top + headingHeight) panel.scrollTop += bounds.top - viewport.top - headingHeight;
    else if (bounds.bottom > viewport.bottom) panel.scrollTop += bounds.bottom - viewport.bottom;
  }, [active, entries]);
  return (
    <nav
      ref={panelRef}
      aria-label="本文目录"
      className="document-outline-panel relative min-h-0 [@media(max-height:600px)]:min-h-32 flex-1 overflow-y-auto overscroll-contain pb-2 text-[13px] [scrollbar-width:thin]"
    >
      {entries.length ? (
        <ol className="document-outline-list m-0 grid grid-cols-[minmax(0,1fr)] list-none gap-1 p-0">
          {entries.map(entry => (
            <li className="min-w-0" key={entry.blockId} data-outline-level={entry.level - firstLevel}>
              <Button
                variant="ghost"
                size="sm"
                type="button"
                aria-current={active === entry.blockId ? 'location' : undefined}
                className="document-outline-link relative min-h-8 h-auto min-w-0 max-w-full w-full justify-start gap-2 cursor-pointer rounded-[9px] py-1.5 pr-2 text-left text-[13px] leading-5 font-normal text-kb-fg-muted transition-colors duration-(--kb-dur-fast) hover:bg-kb-subtle hover:text-kb-fg aria-[current=location]:bg-kb-tint/65 aria-[current=location]:font-semibold aria-[current=location]:text-kb-primary before:pointer-events-none before:absolute before:left-1 before:top-1.5 before:bottom-1.5 before:w-0.5 before:rounded-full before:bg-kb-primary before:opacity-0 aria-[current=location]:before:opacity-100 before:transition-opacity before:duration-150 forced-colors:aria-[current=location]:outline pointer-coarse:min-h-11"
                title={entry.title}
                style={{ paddingLeft: `${10 + (entry.level - firstLevel) * 12}px` }}
                onClick={() => {
                  if (documentId) void onOpen?.(documentId, entry.blockId);
                }}
              >
                <span className="min-w-0 flex-1 truncate">{entry.title}</span>
              </Button>
            </li>
          ))}
        </ol>
      ) : (
        <EmptyState icon={<ListBulletsIcon size={24} />}>
          {documentId ? '文章目录会在这里呈现章节，方便长文阅读。' : '打开文章即可查看章节目录。'}
        </EmptyState>
      )}
    </nav>
  );
}

export function DocumentOutlineToggle({
  documentId,
  content,
  expanded,
  onToggle,
}: {
  documentId?: string | undefined;
  content?: EditorDocument | undefined;
  expanded: boolean;
  onToggle: () => void;
}) {
  const live = useWorkspaceLiveContent(documentId);
  const snapshot = live ? live.documentContent : content;
  const available = useMemo(() => snapshot && deriveDocumentOutline(snapshot).length > 0, [snapshot]);
  return available ? (
    <Button
      variant="ghost"
      size="sm"
      className="rounded-kb-control px-2"
      type="button"
      aria-label={expanded ? '收起本文目录' : '展开本文目录'}
      aria-expanded={expanded}
      onClick={onToggle}
    >
      <ListBulletsIcon size={18} />
    </Button>
  ) : null;
}
