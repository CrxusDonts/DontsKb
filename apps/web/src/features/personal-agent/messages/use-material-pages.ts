import { useEffect, useRef, useState } from 'react';
import type { PersonalAgentApi } from '../personal-agent-api';

type Page = Awaited<ReturnType<PersonalAgentApi['material']>>;
type State =
  | { kind: 'loading' | 'initial_error' }
  | { kind: 'ready' | 'empty' | 'loading_more' | 'more_error'; page: Page; text: string };

export function useMaterialPages(taskId: string, materialId: string, read?: PersonalAgentApi['material']) {
  const request = useRef(0);
  const controller = useRef<AbortController | null>(null);
  const owner = useRef({ taskId, materialId, read });
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const current = ++request.current;
    owner.current = { taskId, materialId, read };
    if (!read) return;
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
    if (!read || !('page' in state) || state.page.nextOffset === undefined || state.kind === 'loading_more') return;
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
    read && owner.current.taskId === taskId && owner.current.materialId === materialId && owner.current.read === read
      ? state
      : { kind: 'loading' };
  const content = 'page' in visible ? visible : null;
  return { visible, content, more, retry: () => setRetry(value => value + 1) };
}
