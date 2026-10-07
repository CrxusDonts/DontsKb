import type { EditorDocument } from '@dontskb/editor';
import { ListBulletsIcon } from '@phosphor-icons/react';
import { type RefObject, useMemo } from 'react';
import { Button } from '../../ui/button';
import { EmptyState } from '../../ui/empty-state';
import { deriveDocumentOutline } from '../documents/document-outline';
import { useActiveHeading } from './use-active-heading';
import { useWorkspaceLiveContent } from './workspace-live-content';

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
  return (
    <nav
      aria-label="本文目录"
      className="min-h-0 [@media(max-height:600px)]:min-h-32 flex-1 overflow-y-auto overscroll-contain py-1 text-sm"
    >
      {entries.length ? (
        <ol className="m-0 grid list-none gap-1 p-0">
          {entries.map(entry => (
            <li key={entry.blockId}>
              <Button
                variant="ghost"
                size="sm"
                type="button"
                aria-current={active === entry.blockId ? 'location' : undefined}
                className="min-h-8 w-full justify-start cursor-pointer break-words rounded-md border-0 bg-transparent py-1.5 pr-2 text-left text-[13px] leading-5 font-normal text-muted hover:bg-hover hover:text-foreground aria-[current=location]:bg-selected aria-[current=location]:text-accent [@media(pointer:coarse)]:min-h-11"
                style={{ paddingLeft: `${8 + (entry.level - 1) * 8}px` }}
                onClick={() => {
                  if (documentId) void onOpen?.(documentId, entry.blockId);
                }}
              >
                {entry.title}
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
      className="outline-reveal icon-button"
      type="button"
      aria-label={expanded ? '收起本文目录' : '展开本文目录'}
      aria-expanded={expanded}
      onClick={onToggle}
    >
      <ListBulletsIcon size={18} />
    </Button>
  ) : null;
}
