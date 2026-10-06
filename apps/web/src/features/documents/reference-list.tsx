import { ArrowSquareOutIcon, CaretDownIcon } from '@phosphor-icons/react';
import { useId, useState } from 'react';
import { Button } from '../../ui/button';
import type { ReferencePage } from './document-references';

type OpenDocument = ((documentId: string, blockId?: string) => void | Promise<void>) | undefined;

function ReferenceCard({ page, onOpenDocument }: { page: ReferencePage; onOpenDocument: OpenDocument }) {
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  const locations = expanded ? page.locations : page.locations.slice(0, 1);
  return (
    <li className="min-w-0 border-b border-subtle py-3 last:border-b-0">
      <Button
        variant="ghost"
        type="button"
        aria-label={page.title}
        onClick={() => onOpenDocument?.(page.documentId)}
        className="min-h-11 w-full justify-between gap-3 px-2 text-left text-sm font-medium"
      >
        <span className="min-w-0 break-words whitespace-normal">{page.title}</span>
        <ArrowSquareOutIcon aria-hidden="true" size={15} className="shrink-0 text-muted" />
      </Button>
      {page.locations.length > 1 && (
        <Button
          variant="ghost"
          type="button"
          className="min-h-11 gap-2 px-2 text-xs text-muted"
          aria-label={`${expanded ? '收起' : '展开'} ${page.locations.length} 处引用`}
          aria-expanded={expanded}
          aria-controls={id}
          onClick={() => setExpanded(value => !value)}
        >
          <span>{page.locations.length} 处引用</span>
          <CaretDownIcon aria-hidden="true" size={12} className={expanded ? 'rotate-180' : ''} />
        </Button>
      )}
      <div id={id} className="grid gap-2 px-2">
        {locations.map((location, index) => (
          <div key={`${location.blockId}:${location.targetBlockId ?? ''}`} className="border-l-2 border-subtle pl-3">
            <p className="m-0 line-clamp-3 break-words text-xs leading-6 text-muted">{location.excerpt}</p>
            <Button
              variant="ghost"
              type="button"
              aria-label={`定位引用 ${index + 1}`}
              onClick={() => onOpenDocument?.(location.documentId, location.blockId)}
              className="min-h-11 px-0 text-xs text-accent"
            >
              定位原文
            </Button>
          </div>
        ))}
      </div>
    </li>
  );
}

export function ReferenceList({
  pages,
  label,
  onOpenDocument,
}: {
  pages: readonly ReferencePage[];
  label: string;
  onOpenDocument?: OpenDocument;
}) {
  return (
    <div>
      <p className="my-2 text-xs text-muted">
        {label === '引用' ? '本页引用了' : '这些页面引用了本页'} {pages.length} 个页面
      </p>
      <ul aria-label={label} className="m-0 list-none p-0">
        {pages.map(page => (
          <ReferenceCard key={page.documentId} page={page} onOpenDocument={onOpenDocument} />
        ))}
      </ul>
    </div>
  );
}
