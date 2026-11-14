import { Button } from '@dontskb/ui/kit/button';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@dontskb/ui/kit/dialog';
import { useEffect, useRef, useState } from 'react';
import type { PersonalAgentApi } from '../personal-agent-api';
export function MaterialViewer({
  taskId,
  materialId,
  read,
  close,
}: {
  taskId: string;
  materialId: string;
  read: PersonalAgentApi['material'];
  close: () => void;
}) {
  const trigger = useRef(document.activeElement instanceof HTMLElement ? document.activeElement : null);
  const [page, setPage] = useState<Awaited<ReturnType<PersonalAgentApi['material']>> | null>(null);
  const [text, setText] = useState('');
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    void read(taskId, materialId, 0)
      .then(value => {
        if (active) {
          setPage(value);
          setText(value.text);
        }
      })
      .catch(() => {
        if (active) setError(true);
      });
    return () => {
      active = false;
    };
  }, [taskId, materialId, read]);
  async function more() {
    setBusy(true);
    setError(false);
    try {
      const value = await read(taskId, materialId, page?.nextOffset ?? 0);
      setPage(value);
      setText(previous => (page ? previous + value.text : value.text));
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open) close();
      }}
    >
      <DialogContent
        size="lg"
        onCloseAutoFocus={event => {
          event.preventDefault();
          trigger.current?.focus({ preventScroll: true });
        }}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <DialogTitle>{page?.material.title ?? '读取材料'}</DialogTitle>
            {page ? (
              <DialogDescription>
                冻结版本 {page.material.revision} · {page.material.characters} 字符
              </DialogDescription>
            ) : null}
          </div>
          <Button onClick={close}>关闭材料</Button>
        </div>
        <pre className="min-h-0 overflow-y-auto whitespace-pre-wrap break-words text-sm leading-7">
          {text || '正在读取…'}
        </pre>
        {error ? (
          <p role="alert" className="text-sm">
            材料未能读取，已有内容已保留。
          </p>
        ) : null}
        {error || page?.nextOffset !== undefined ? (
          <Button disabled={busy} aria-busy={busy} onClick={() => void more()}>
            {error ? '重试读取材料' : '继续读取材料'}
          </Button>
        ) : null}
        {page ? (
          <details className="mt-3 text-xs text-kb-fg-muted">
            <summary>来源与完整性</summary>
            <p className="break-all">
              {page.material.captureId ? '收集卡片' : page.material.externalSource ? '外部来源' : '文章'}{' '}
              {page.material.captureId ?? page.material.documentId ?? page.material.externalSource} · SHA256{' '}
              {page.material.sha256}
            </p>
          </details>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
