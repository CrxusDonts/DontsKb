import { CommandDialog, CommandEmpty, CommandInput, CommandItem, CommandList } from '@dontskb/ui/kit/command';
import { FileText, Inbox } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

export interface Attachment {
  id: string;
  title: string;
}
export type SearchAttachments = (query: string) => Promise<(Attachment & { snippet: string })[]>;

export function AttachmentPicker({
  kind,
  search,
  onAdd,
  onClose,
  onRestoreFocus,
}: {
  kind: 'page' | 'capture';
  search: SearchAttachments;
  onAdd: (item: Attachment) => void;
  onClose: () => void;
  onRestoreFocus: () => void;
}) {
  const [query, setQuery] = useState('');
  const [result, setResult] = useState<{ query: string; items: (Attachment & { snippet: string })[] }>();
  const [error, setError] = useState(false);
  const composing = useRef(false);
  useEffect(() => {
    let cancelled = false;
    setError(false);
    const timer = setTimeout(() => {
      void search(query)
        .then(items => {
          if (!cancelled) setResult({ query, items });
        })
        .catch(() => {
          if (!cancelled) setError(true);
        });
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, search]);
  const name = kind === 'page' ? '页面' : '收集卡片';
  const Icon = kind === 'page' ? FileText : Inbox;
  const ready = result?.query === query;
  return (
    <CommandDialog
      open
      title={`添加${name}`}
      onOpenChange={open => {
        if (!open) onClose();
      }}
      commandProps={{
        label: `搜索${name}`,
        shouldFilter: false,
        onKeyDownCapture: event => {
          if (
            (event.key === 'Enter' || event.key === 'Escape') &&
            (composing.current || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229)
          ) {
            event.preventDefault();
            event.stopPropagation();
          }
        },
      }}
      onEscapeKeyDown={event => {
        if (composing.current || event.isComposing || event.keyCode === 229) event.preventDefault();
      }}
      onCloseAutoFocus={event => {
        event.preventDefault();
        onRestoreFocus();
      }}
    >
      <CommandInput
        aria-label={`搜索${name}`}
        placeholder={`搜索${name}…`}
        value={query}
        onValueChange={setQuery}
        maxLength={200}
        onCompositionStart={() => {
          composing.current = true;
        }}
        onCompositionEnd={() => {
          composing.current = false;
        }}
      />
      <CommandList>
        {error ? (
          <p role="alert" className="p-4 text-kb-danger">
            搜索未完成，请更改搜索词重试。
          </p>
        ) : !ready ? (
          <p role="status" className="p-4 text-kb-fg-muted">
            正在搜索…
          </p>
        ) : (
          <>
            <CommandEmpty>没有找到{name}</CommandEmpty>
            {result.items.map(item => (
              <CommandItem
                key={item.id}
                value={item.id}
                onSelect={() => {
                  onAdd({ id: item.id, title: item.title });
                }}
                hint={item.snippet}
              >
                <Icon aria-hidden />
                {item.title}
              </CommandItem>
            ))}
          </>
        )}
      </CommandList>
    </CommandDialog>
  );
}
