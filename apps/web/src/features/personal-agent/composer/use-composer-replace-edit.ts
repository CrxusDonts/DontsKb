import {
  type Dispatch,
  type MutableRefObject,
  type RefObject,
  type SetStateAction,
  useCallback,
  useEffect,
  useRef,
} from 'react';
import { notify } from '../../../ui/notifications';
import type { AgentDraft, ReplaceTaskTarget } from './agent-draft-storage';

export interface ReplaceEditRequest {
  id: string;
  draft: AgentDraft;
}

function cloneDraft(draft: AgentDraft): AgentDraft {
  return JSON.parse(JSON.stringify(draft)) as AgentDraft;
}

export function useComposerReplaceEdit({
  scope,
  scopeRef,
  draft,
  draftRef,
  persist,
  frozenInput,
  storageError,
  inputRef,
  setCaret,
  setDismissedTrigger,
  replaceEditRequest,
  onReplaceEditConsumed,
  canStillReplaceTask,
}: {
  scope: string;
  scopeRef: MutableRefObject<string>;
  draft: AgentDraft;
  draftRef: MutableRefObject<AgentDraft>;
  persist: (nextOrUpdater: AgentDraft | ((prev: AgentDraft) => AgentDraft)) => boolean;
  frozenInput: boolean;
  storageError: boolean;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  setCaret: Dispatch<SetStateAction<number>>;
  setDismissedTrigger: Dispatch<SetStateAction<string | null>>;
  replaceEditRequest?: ReplaceEditRequest | undefined;
  onReplaceEditConsumed?: (() => void) | undefined;
  canStillReplaceTask?: ((target: ReplaceTaskTarget) => boolean) | undefined;
}) {
  const backupRef = useRef<{ scope: string; draft: AgentDraft } | null>(null);
  const consumedIdRef = useRef<string | undefined>(undefined);

  const clearReplaceBackup = useCallback(() => {
    backupRef.current = null;
  }, []);

  useEffect(() => {
    if (!replaceEditRequest || consumedIdRef.current === replaceEditRequest.id || frozenInput || storageError) return;
    const current = draftRef.current;
    if (!current.options?.replaceTask) {
      backupRef.current = { scope: scopeRef.current, draft: cloneDraft(current) };
    }
    if (!persist(replaceEditRequest.draft)) return;
    consumedIdRef.current = replaceEditRequest.id;
    const end = replaceEditRequest.draft.text.length;
    setCaret(end);
    setDismissedTrigger(null);
    inputRef.current?.focus({ preventScroll: true });
    inputRef.current?.setSelectionRange(end, end);
    requestAnimationFrame(() => {
      inputRef.current?.focus({ preventScroll: true });
      inputRef.current?.setSelectionRange(end, end);
    });
    onReplaceEditConsumed?.();
  }, [
    replaceEditRequest,
    frozenInput,
    storageError,
    draftRef,
    scopeRef,
    persist,
    setCaret,
    setDismissedTrigger,
    inputRef,
    onReplaceEditConsumed,
  ]);

  const replaceTask = draft.options?.replaceTask;
  useEffect(() => {
    if (!replaceTask || frozenInput || !canStillReplaceTask) return;
    if (canStillReplaceTask(replaceTask)) return;
    backupRef.current = null;
    persist(prev => {
      if (!prev.options?.replaceTask) return prev;
      const { replaceTask: _cleared, ...restOptions } = prev.options;
      return {
        ...prev,
        options: Object.values(restOptions).some(value => value !== undefined) ? restOptions : undefined,
      };
    });
    notify({
      topic: 'agent-replace-task-stale',
      tone: 'info',
      message: '上一条消息状态已变化，已退出修改模式并保留当前输入',
    });
  }, [replaceTask, frozenInput, canStillReplaceTask, persist, scope]);

  const cancelReplaceTask = useCallback(() => {
    if (frozenInput) return;
    const backup = backupRef.current;
    backupRef.current = null;
    if (backup && backup.scope === scopeRef.current) {
      persist(backup.draft);
      setCaret(backup.draft.text.length);
    } else {
      persist({ text: '', inputAssets: [], selectedSkills: [], options: { contexts: [], captures: [] } });
      setCaret(0);
    }
    setDismissedTrigger(null);
    inputRef.current?.focus({ preventScroll: true });
  }, [frozenInput, scopeRef, persist, setCaret, setDismissedTrigger, inputRef]);

  return {
    replaceTask,
    cancelReplaceTask,
    clearReplaceBackup,
  };
}
