import { Tabs, TabsContent, TabsList, TabsTrigger } from '@dontskb/ui/kit/tabs';
import { useId } from 'react';
import type { TabsBlockData } from '@dontskb/editor/rich-blocks';

export function TabsBlock({ data }: { data: TabsBlockData }) {
  const titleId = useId();
  const defaultValue = 'tab-0';

  return (
    <section aria-labelledby={data.title ? titleId : undefined} className="grid gap-3">
      {data.title && (
        <h3 id={titleId} className="m-0 text-[15px] font-semibold leading-snug text-kb-fg">
          {data.title}
        </h3>
      )}

      <Tabs defaultValue={defaultValue} className="gap-3">
        <TabsList variant="pill" className="max-w-full flex-wrap">
          {data.tabs.map((tab, idx) => (
            <TabsTrigger key={`${tab.label}-${idx}`} value={`tab-${idx}`}>
              {tab.label}
            </TabsTrigger>
          ))}
        </TabsList>

        {data.tabs.map((tab, idx) => (
          <TabsContent
            key={`${tab.label}-panel-${idx}`}
            value={`tab-${idx}`}
            className="rounded-kb-control border border-kb-line bg-kb-sidebar/45 p-3.5"
          >
            <div className="grid gap-2.5">
              {tab.summary && (
                <p className="m-0 rounded-kb-menu-item bg-kb-surface px-3 py-2 text-[13px] font-medium leading-relaxed text-kb-fg shadow-kb-card">
                  {tab.summary}
                </p>
              )}

              {tab.body && <p className="m-0 whitespace-pre-wrap text-[13.5px] leading-7 text-kb-fg">{tab.body}</p>}

              {tab.items && tab.items.length > 0 && (
                <ul className="m-0 grid list-none gap-1.5 p-0">
                  {tab.items.map((item, itemIdx) => (
                    <li
                      key={`${item}-${itemIdx}`}
                      className="flex items-start gap-2 text-[13.5px] leading-6 text-kb-fg"
                    >
                      <span aria-hidden="true" className="mt-2.5 size-1.5 shrink-0 rounded-full bg-kb-accent" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </TabsContent>
        ))}
      </Tabs>
    </section>
  );
}
