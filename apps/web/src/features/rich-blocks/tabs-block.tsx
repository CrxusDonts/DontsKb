import type { TabsBlockData } from '@dontskb/editor/rich-blocks';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@dontskb/ui/kit/tabs';
import { useId } from 'react';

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
            className="min-w-0 rounded-kb-tile border-[0.5px] border-kb-hairline bg-kb-well/45 p-4"
          >
            <div className="grid min-w-0 gap-2.5">
              {tab.summary && (
                <p className="m-0 min-w-0 rounded-kb-ribbon bg-kb-reading-surface-solid px-3.5 py-2.5 text-[13px] font-medium leading-relaxed text-kb-ink break-words">
                  {tab.summary}
                </p>
              )}

              {tab.body && (
                <p className="m-0 min-w-0 whitespace-pre-wrap text-[13.5px] leading-7 text-kb-fg break-words">
                  {tab.body}
                </p>
              )}

              {tab.items && tab.items.length > 0 && (
                <ul className="m-0 grid min-w-0 list-none gap-1.5 p-0">
                  {tab.items.map((item, itemIdx) => (
                    <li
                      key={`${item}-${itemIdx}`}
                      className="flex min-w-0 items-start gap-2 text-[13.5px] leading-6 text-kb-fg"
                    >
                      <span aria-hidden="true" className="mt-2.5 size-1.5 shrink-0 rounded-full bg-kb-accent" />
                      <span className="min-w-0 break-words">{item}</span>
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
