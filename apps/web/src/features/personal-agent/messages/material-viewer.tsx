import { Button } from '@dontskb/ui/kit/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@dontskb/ui/kit/dialog';
import { LoaderCircle } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { PersonalAgentApi } from '../personal-agent-api';

type Page = Awaited<ReturnType<PersonalAgentApi['material']>>;
type State =
  | { kind: 'loading' | 'initial_error' }
  | { kind: 'ready' | 'empty' | 'loading_more' | 'more_error'; page: Page; text: string };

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
  const request = useRef(0);
  const controller = useRef<AbortController | null>(null);
  const owner = useRef({ taskId, materialId, read });
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const current = ++request.current;
    owner.current = { taskId, materialId, read };
    const abort = new AbortController();
    controller.current = abort;
    setState({ kind: 'loading' });
    void read(taskId, materialId, 0, abort.signal)
      .then(value => {
        if (request.current === current)
          setState({ kind: value.text ? 'ready' : 'empty', page: value, text: value.text });
      })
      .catch(() => {
        if (request.current === current) setState({ kind: 'initial_error' });
      });
    return () => {
      request.current++;
      controller.current?.abort();
    };
  }, [taskId, materialId, read, retry]);

  async function more() {
    if (!('page' in state) || state.page.nextOffset === undefined || state.kind === 'loading_more') return;
    const previous = state;
    const offset = state.page.nextOffset;
    const current = ++request.current;
    const abort = new AbortController();
    controller.current = abort;
    setState({ ...previous, kind: 'loading_more' });
    try {
      const value = await read(taskId, materialId, offset, abort.signal);
      if (request.current !== current) return;
      if (
        value.offset !== offset ||
        value.material.id !== previous.page.material.id ||
        value.material.revision !== previous.page.material.revision ||
        value.material.sha256 !== previous.page.material.sha256
      )
        throw new Error('Material version changed');
      const text = previous.text + value.text;
      setState({ kind: text ? 'ready' : 'empty', page: value, text });
    } catch {
      if (request.current === current) setState({ ...previous, kind: 'more_error' });
    }
  }

  const visible: State =
    owner.current.taskId === taskId && owner.current.materialId === materialId && owner.current.read === read
      ? state
      : { kind: 'loading' };
  const content = 'page' in visible ? visible : null;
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
        <div>
          <DialogTitle>{content?.page.material.title ?? '读取材料'}</DialogTitle>
          <DialogDescription>{content ? '任务开始时的材料版本' : '查看任务使用的材料'}</DialogDescription>
        </div>
        {visible.kind === 'loading' ? (
          <p role="status" className="flex items-center gap-2 text-sm text-kb-fg-muted">
            <LoaderCircle aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" />
            正在读取…
          </p>
        ) : null}
        {visible.kind === 'initial_error' ? (
          <>
            <p role="alert" className="text-sm">
              无法加载这份材料
            </p>
            <Button onClick={() => setRetry(value => value + 1)}>重试</Button>
          </>
        ) : null}
        {content ? (
          <>
            {content.text ? (
              <pre className="min-h-0 overflow-y-auto whitespace-pre-wrap break-words text-sm leading-7">
                {content.text}
              </pre>
            ) : (
              <p className="text-sm text-kb-fg-muted">这份材料暂无可显示内容</p>
            )}
            {visible.kind === 'loading_more' ? (
              <p role="status" className="flex items-center gap-2 text-sm text-kb-fg-muted">
                <LoaderCircle aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" />
                正在读取…
              </p>
            ) : null}
            {visible.kind === 'more_error' ? (
              <p role="alert" className="text-sm">
                剩余内容未能加载
              </p>
            ) : null}
            {content.page.nextOffset !== undefined && visible.kind !== 'loading_more' ? (
              <Button onClick={() => void more()}>{visible.kind === 'more_error' ? '重试' : '继续读取材料'}</Button>
            ) : null}
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
