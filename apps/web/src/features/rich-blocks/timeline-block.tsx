import { useId } from 'react';
import type { TimelineBlockData, TimelineStatus } from '@dontskb/editor/rich-blocks';

function statusDotClass(status: TimelineStatus | undefined): string {
  switch (status) {
    case 'active':
      return 'border-2 border-kb-surface bg-kb-accent ring-3 ring-kb-accent-soft';
    case 'done':
      return 'border-2 border-kb-surface bg-kb-success ring-3 ring-kb-success-tint';
    default:
      return 'border-2 border-kb-line-strong bg-kb-surface';
  }
}

export function TimelineBlock({ data }: { data: TimelineBlockData }) {
  const titleId = useId();

  return (
    <section aria-labelledby={data.title ? titleId : undefined} className="grid gap-3">
      {(data.title || data.subtitle) && (
        <div>
          {data.title && (
            <h3 id={titleId} className="m-0 text-[15px] font-semibold leading-snug text-kb-fg">
              {data.title}
            </h3>
          )}
          {data.subtitle && <p className="m-0 mt-0.5 text-xs text-kb-fg-muted">{data.subtitle}</p>}
        </div>
      )}

      <ol className="m-0 grid list-none gap-0 p-0">
        {data.items.map((item, idx) => {
          const isLast = idx === data.items.length - 1;
          const status = item.status ?? 'upcoming';

          return (
            <li
              key={`${item.title}-${idx}`}
              data-status={status}
              className="relative grid grid-cols-[20px_1fr] gap-3 pb-4 last:pb-0"
            >
              <div className="relative flex flex-col items-center">
                <span
                  aria-hidden="true"
                  className={`relative z-10 mt-1.5 size-3 shrink-0 rounded-full ${statusDotClass(status)}`}
                />
                {!isLast && <span aria-hidden="true" className="mt-1 w-px flex-1 bg-kb-line-strong" />}
              </div>

              <div className="min-w-0 pt-0.5">
                {(item.time || item.tag) && (
                  <div className="mb-1 flex flex-wrap items-center gap-2">
                    {item.time && (
                      <time className="font-kb-mono text-[11.5px] text-kb-fg-muted tabular-nums">{item.time}</time>
                    )}
                    {item.tag && (
                      <span
                        className={`inline-flex items-center rounded-kb-menu-item px-1.5 py-0.5 text-[11px] font-medium ${
                          status === 'active'
                            ? 'bg-kb-accent-soft text-kb-accent-fg'
                            : status === 'done'
                              ? 'bg-kb-success-tint text-kb-success'
                              : 'bg-kb-subtle text-kb-fg-muted'
                        }`}
                      >
                        {item.tag}
                      </span>
                    )}
                  </div>
                )}

                <div className="text-sm font-semibold leading-snug text-kb-fg">{item.title}</div>

                {item.summary && (
                  <p className="m-0 mt-1 text-[13px] leading-relaxed text-kb-fg-muted">{item.summary}</p>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
