import { Button } from '@dontskb/ui/button';
import { Dialog } from '@dontskb/ui/dialog';
import { useEffect, useState } from 'react';
import type { PersonalAgentApi } from './personal-agent-api';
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
      aria-label="任务冻结材料"
      className="personal-agent-screen m-0 flex h-dvh max-h-dvh w-screen max-w-none min-w-0 flex-col rounded-none sm:m-auto sm:h-auto sm:max-h-[90dvh] sm:w-[calc(100%-2rem)] sm:max-w-3xl sm:rounded-xl"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">{page?.material.title ?? '读取材料'}</h2>
          {page ? (
            <p className="text-xs text-muted">
              冻结版本 {page.material.revision} · {page.material.characters} 字符
            </p>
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
        <Button disabled={busy} busy={busy} onClick={() => void more()}>
          {error ? '重试读取材料' : '继续读取材料'}
        </Button>
      ) : null}
      {page ? (
        <details className="mt-3 text-xs text-muted">
          <summary>来源与完整性</summary>
          <p className="break-all">
            文章 {page.material.documentId} · SHA256 {page.material.sha256}
          </p>
        </details>
      ) : null}
    </Dialog>
  );
}
