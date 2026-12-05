'use client';

import { ArrowUpRightIcon, ChevronDownIcon, FileTextIcon, GlobeIcon, InboxIcon, PlugIcon } from 'lucide-react';
import * as React from 'react';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from './collapsible';
import { enterChildren, motionScale } from './motion';
import { cn } from './utils';

type SourceKind = 'document' | 'capture' | 'web_page' | 'web_search' | 'mcp' | 'text';
type Source = { id: string; kind: SourceKind; title: string; detail?: string | undefined; label: string };

const sourceIcons = {
  document: FileTextIcon,
  capture: InboxIcon,
  web_page: GlobeIcon,
  web_search: GlobeIcon,
  mcp: PlugIcon,
  text: FileTextIcon,
};

function SourceTile({ kind }: { kind: SourceKind }) {
  const Icon = sourceIcons[kind];
  return (
    <span
      aria-hidden="true"
      className="grid size-5 shrink-0 place-items-center rounded-full bg-kb-well text-kb-ink-2 ring-2 ring-kb-canvas"
    >
      <Icon className="size-3" />
    </span>
  );
}

/** "Used 5 sources", with their tiles stacked; expands into the list of links, staggered in. */
function Sources({
  sources,
  onSelect,
  className,
  ...props
}: Omit<React.ComponentProps<typeof Collapsible>, 'children' | 'onSelect'> & {
  sources: Source[];
  onSelect: (id: string) => void;
}) {
  const list = React.useRef<HTMLUListElement>(null);
  return (
    <Collapsible
      data-slot="sources"
      className={cn('grid min-w-0 grid-cols-1 gap-2', className)}
      onOpenChange={o =>
        o &&
        requestAnimationFrame(
          () =>
            list.current &&
            motionScale(list.current) &&
            enterChildren(list.current.children, { opacity: 0, y: 4 }, { stagger: 0.03, duration: 0.25 }),
        )
      }
      {...props}
    >
      <CollapsibleTrigger
        data-slot="sources-trigger"
        className="group/sources kb-glass-chrome flex w-fit max-w-full cursor-pointer items-center gap-2 rounded-full py-1 ps-1.5 pe-3 text-xs font-medium text-kb-ink outline-none hover:bg-kb-surface/90 focus-visible:ring-[3px] focus-visible:ring-kb-ring"
      >
        <span className="flex -space-x-1.5">
          {sources.slice(0, 4).map((s, idx) => (
            <span
              key={s.id}
              data-part="tile"
              style={{ '--tile-offset': `${idx * 4}px` } as React.CSSProperties}
              className="grid transition-transform duration-300 ease-cue group-hover/sources:translate-x-[var(--tile-offset)] motion-reduce:translate-x-0"
            >
              <SourceTile kind={s.kind} />
            </span>
          ))}
        </span>
        本回答引用了 {sources.length} 份来源
        <ChevronDownIcon className="size-3.5 text-muted-foreground transition-transform duration-200 ease-cue group-data-[state=open]/sources:rotate-180" />
      </CollapsibleTrigger>
      <CollapsibleContent role="region" aria-label="来源" className="min-w-0">
        <ul ref={list} className="m-0 grid min-w-0 grid-cols-1 list-none gap-1 p-0 sm:grid-cols-2">
          {sources.map((s, i) => (
            <li key={s.id} className="min-w-0">
              <button
                type="button"
                aria-label={`来源 ${i + 1}：${s.label}`}
                onClick={event => {
                  event.currentTarget.focus({ preventScroll: true });
                  onSelect(s.id);
                }}
                className="group/src kb-glass-panel flex w-full min-w-0 cursor-pointer items-center text-left gap-2.5 rounded-kb-tile p-2.5 text-sm outline-none transition-colors hover:bg-kb-surface/90 focus-visible:ring-[3px] focus-visible:ring-kb-ring"
              >
                <span className="font-mono text-[0.6875rem] text-muted-foreground tabular-nums">{i + 1}</span>
                <SourceTile kind={s.kind} />
                <span className="grid min-w-0 grid-cols-1 flex-1">
                  <span className="min-w-0 truncate font-medium">{s.title}</span>
                  {s.detail && (
                    <span className="min-w-0 truncate font-mono text-[0.6875rem] text-muted-foreground">
                      {s.detail}
                    </span>
                  )}
                </span>
                <ArrowUpRightIcon className="size-3.5 shrink-0 text-muted-foreground transition-transform group-hover/src:translate-x-0.5 group-hover/src:-translate-y-0.5" />
              </button>
            </li>
          ))}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  );
}

export type { Source, SourceKind };
export { Sources, SourceTile };
