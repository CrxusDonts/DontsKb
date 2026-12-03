import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from '../cuelark/command';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '../cuelark/dialog';
import { Skeleton } from '@dontskb/ui/kit/skeleton';
import { FileText, Inbox } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { isImeComposing } from '@dontskb/editor/browser/ime';

export interface Attachment {
  id: string;
  title: string;
  revision?: number | undefined;
}
export type SearchAttachments = (query: string) => Promise<(Attachment & { snippet: string })[]>;

export function AttachmentPicker({
  kind,
  search,
  loadSelection,
  onAdd,
  onClose,
  onRestoreFocus,
}: {
  kind: 'page' | 'capture' | 'article-target';
  search: SearchAttachments;
  loadSelection?: ((id: string, signal: AbortSignal) => Promise<Attachment>) | undefined;
  onAdd: (item: Attachment) => void;
  onClose: () => void;
  onRestoreFocus: () => void;
}) {
  const [query, setQuery] = useState('');
  const [result, setResult] = useState<{ query: string; items: (Attachment & { snippet: string })[] }>();
  const [error, setError] = useState(false);
  const [selectionStatus, setSelectionStatus] = useState<'idle' | 'loading' | 'error'>('idle');
  const composing = useRef(false);
  const selectionRequest = useRef<AbortController | null>(null);
  const needsArticleQuery = kind === 'article-target' && !query.trim();
  useEffect(() => {
    if (needsArticleQuery) return;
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
  }, [query, search, needsArticleQuery]);
  useEffect(() => () => selectionRequest.current?.abort(), []);

  async function select(item: Attachment) {
    if (!loadSelection) {
      onAdd({ id: item.id, title: item.title });
      return;
    }
    if (selectionRequest.current) return;
    const request = new AbortController();
    selectionRequest.current = request;
    setSelectionStatus('loading');
    try {
      const selected = await loadSelection(item.id, request.signal);
      if (!request.signal.aborted) {
        onAdd(selected);
        setSelectionStatus('idle');
      }
    } catch {
      if (!request.signal.aborted) setSelectionStatus('error');
    } finally {
      selectionRequest.current = null;
    }
  }

  const name = kind === 'article-target' ? '文章' : kind === 'page' ? '页面' : '收集卡片';
  const Icon = kind === 'capture' ? Inbox : FileText;
  const ready = result?.query === query;
  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open) {
          selectionRequest.current?.abort();
          onClose();
        }
      }}
    >
      <DialogContent
        showClose={false}
        marks={false}
        instant
        className="top-[12vh] mt-0 gap-0 p-0"
        aria-describedby={undefined}
        onEscapeKeyDown={event => {
          if (composing.current || isImeComposing(event)) event.preventDefault();
        }}
        onCloseAutoFocus={event => {
          event.preventDefault();
          onRestoreFocus();
        }}
      >
        <DialogHeader className="sr-only">
          <DialogTitle>{kind === 'article-target' ? '选择要插入的文章' : `添加${name}`}</DialogTitle>
        </DialogHeader>
        <Command
          label={`搜索${name}`}
          shouldFilter={false}
          onKeyDownCapture={event => {
            if ((event.key === 'Enter' || event.key === 'Escape') && (composing.current || isImeComposing(event))) {
              event.preventDefault();
              event.stopPropagation();
            }
          }}
        >
          <CommandInput
            aria-label={`搜索${name}`}
            placeholder={`搜索${name}…`}
            value={query}
            readOnly={selectionStatus === 'loading'}
            onValueChange={value => {
              setQuery(value);
              setSelectionStatus('idle');
            }}
            maxLength={200}
            onCompositionStart={() => {
              composing.current = true;
            }}
            onCompositionEnd={() => {
              composing.current = false;
            }}
          />
          <CommandList>
            {selectionStatus === 'error' && (
              <p role="alert" className="p-4 text-kb-danger">
                无法读取所选文章，请重新选择。
              </p>
            )}
            {selectionStatus === 'loading' ? (
              <div role="status" aria-label="正在读取文章" className="space-y-2 p-4">
                <Skeleton className="h-4 w-3/5" />
                <Skeleton className="h-3.5 w-4/5" />
                <span className="sr-only">正在读取文章…</span>
              </div>
            ) : needsArticleQuery ? (
              <p className="p-4 text-kb-fg-muted">输入关键词搜索文章</p>
            ) : error ? (
              <p role="alert" className="p-4 text-kb-danger">
                搜索未完成，请更改搜索词重试。
              </p>
            ) : !ready ? (
              <div role="status" aria-label="正在搜索" className="space-y-2 p-4">
                <Skeleton className="h-4 w-3/4" />
                <Skeleton className="h-4 w-2/3" />
                <span className="sr-only">正在搜索…</span>
              </div>
            ) : (
              <>
                <CommandEmpty>没有找到{name}</CommandEmpty>
                {result.items.map(item => (
                  <CommandItem key={item.id} value={item.id} onSelect={() => void select(item)}>
                    <Icon aria-hidden />
                    <span className="grid min-w-0">
                      <span>{item.title}</span>
                      {item.snippet && <span className="truncate text-xs text-muted-foreground">{item.snippet}</span>}
                    </span>
                  </CommandItem>
                ))}
              </>
            )}
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
