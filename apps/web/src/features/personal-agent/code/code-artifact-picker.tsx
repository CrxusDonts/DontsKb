import { Button } from '@dontskb/ui/kit/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@dontskb/ui/kit/dialog';
import { Input } from '@dontskb/ui/kit/input';
import { useEffect, useRef, useState } from 'react';
import type { CodeArtifact, CodeArtifactApi } from './code-artifact-api';

export function CodeArtifactPicker({
  api,
  onSelect,
  onNew,
  onClose,
  onRestoreFocus,
  allowCreate = true,
}: {
  api: CodeArtifactApi;
  onSelect: (artifact: CodeArtifact) => void;
  onNew: () => void;
  onClose: () => void;
  onRestoreFocus?: (() => void) | undefined;
  allowCreate?: boolean;
}) {
  const [query, setQuery] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [items, setItems] = useState<CodeArtifact[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [history, setHistory] = useState<CodeArtifact[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [historyCursor, setHistoryCursor] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState(false);
  const generation = useRef(0);
  const controller = useRef<AbortController | undefined>(undefined);
  useEffect(() => {
    const request = new AbortController();
    controller.current = request;
    const current = ++generation.current;
    setBusy(true);
    setError(false);
    setSelected(null);
    setHistory([]);
    const timer = setTimeout(
      () => {
        void api
          .list(query, undefined, request.signal)
          .then(page => {
            if (request.signal.aborted || current !== generation.current) return;
            setItems(page.items);
            setCursor(page.nextCursor);
          })
          .catch(() => {
            if (!request.signal.aborted) setError(true);
          })
          .finally(() => {
            if (!request.signal.aborted) setBusy(false);
          });
      },
      query ? 200 : 0,
    );
    return () => {
      clearTimeout(timer);
      request.abort();
    };
  }, [api, query, refresh]);
  async function load(id?: string, next?: string) {
    if (busy) return;
    const current = generation.current;
    setBusy(true);
    setError(false);
    try {
      const page = id
        ? await api.versions(id, next, controller.current?.signal)
        : await api.list(query, next, controller.current?.signal);
      if (current !== generation.current || controller.current?.signal.aborted) return;
      if (id) {
        setSelected(id);
        setHistory(previous => (next ? [...previous, ...page.items] : page.items));
        setHistoryCursor(page.nextCursor);
      } else {
        setItems(previous => [...previous, ...page.items]);
        setCursor(page.nextCursor);
      }
    } catch {
      if (current === generation.current && !controller.current?.signal.aborted) setError(true);
    } finally {
      if (current === generation.current) setBusy(false);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        size="lg"
        className="max-h-[85dvh] overflow-y-auto"
        onCloseAutoFocus={event => {
          if (onRestoreFocus) {
            event.preventDefault();
            onRestoreFocus();
          }
        }}
      >
        <DialogTitle>选择代码作品</DialogTitle>
        <DialogDescription>选择一个保存的版本用于新任务。后续新版本不会替换本次选择。</DialogDescription>
        <Input
          aria-label="搜索代码作品"
          value={query}
          onChange={event => setQuery(event.target.value)}
          placeholder="按名称查找"
        />
        {busy && (
          <p role="status" className="text-sm text-kb-fg-muted">
            正在加载…
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm text-kb-danger">
            未能加载代码作品，请刷新重试。
          </p>
        )}
        {!busy && !error && !items.length && (
          <div className="space-y-3 rounded-kb-card border border-kb-line p-5 text-center">
            <p className="text-sm text-kb-fg-muted">{query ? '没有找到匹配的代码作品' : '还没有保存的代码作品'}</p>
            {allowCreate && (
              <Button size="sm" onClick={onNew}>
                编写新的代码
              </Button>
            )}
          </div>
        )}
        <ul className="m-0 list-none space-y-2 p-0">
          {items.map(item => (
            <li key={item.artifactId} className="rounded-kb-control border border-kb-line p-3">
              <p className="m-0 break-words text-sm font-medium">{item.title}</p>
              <p className="mt-1 break-all text-xs text-kb-fg-muted">
                {item.entrypoint} · v{item.version} · {item.runtime}
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                <Button size="sm" disabled={busy} onClick={() => onSelect(item)}>
                  使用 v{item.version}
                </Button>
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => void load(item.artifactId)}>
                  历史版本
                </Button>
              </div>
              {selected === item.artifactId && (
                <div className="mt-3 flex flex-wrap gap-2 border-t border-kb-line pt-3" aria-label="历史版本">
                  {history.map(value => (
                    <Button key={value.version} size="sm" variant="secondary" onClick={() => onSelect(value)}>
                      选择 v{value.version}
                    </Button>
                  ))}
                  {historyCursor && (
                    <Button size="sm" disabled={busy} onClick={() => void load(item.artifactId, historyCursor)}>
                      更多版本
                    </Button>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-2">
          {cursor && (
            <Button size="sm" disabled={busy} onClick={() => void load(undefined, cursor)}>
              加载更多作品
            </Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            aria-label="刷新作品列表"
            disabled={busy}
            onClick={() => setRefresh(value => value + 1)}
          >
            刷新
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
