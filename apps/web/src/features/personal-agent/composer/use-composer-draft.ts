import { useCallback, useEffect, useRef, useState } from 'react';
import { type AgentDraft, readAgentDraft, writeAgentDraft } from './agent-draft-storage';

function parseScopeParts(scope: string): { prefix: string; conversationKey: string } {
  try {
    const parsed: unknown = JSON.parse(scope);
    if (Array.isArray(parsed) && parsed.length >= 2 && parsed.every(item => typeof item === 'string')) {
      return {
        prefix: JSON.stringify(parsed.slice(0, -1)),
        conversationKey: parsed[parsed.length - 1] as string,
      };
    }
  } catch {
    /* Non-JSON scope string. */
  }
  const colonIndex = scope.lastIndexOf(':');
  if (colonIndex !== -1) {
    return {
      prefix: scope.slice(0, colonIndex),
      conversationKey: scope.slice(colonIndex + 1),
    };
  }
  return { prefix: '', conversationKey: scope };
}

function isNewScopeTransition(fromScope: string, toScope: string): boolean {
  if (fromScope === toScope) return false;
  const from = parseScopeParts(fromScope);
  const to = parseScopeParts(toScope);
  return from.prefix === to.prefix && from.conversationKey === '__new__' && to.conversationKey !== '__new__';
}

export function useComposerDraft({
  scope,
  draftSyncSeq,
  onPersist,
  onScopeReset,
  onNewScopeTransition,
}: {
  scope: string;
  draftSyncSeq?: number | undefined;
  onPersist?: (() => void) | undefined;
  onScopeReset: (restoredText: string) => void;
  onNewScopeTransition: (previousScope: string, nextScope: string, nextText?: string) => void;
}) {
  const [draft, setDraft] = useState<AgentDraft>(() => readAgentDraft(scope));
  const scopeRef = useRef(scope);
  scopeRef.current = scope;
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const [storageError, setStorageError] = useState(false);

  const callbacksRef = useRef({ onPersist, onScopeReset, onNewScopeTransition });
  callbacksRef.current = { onPersist, onScopeReset, onNewScopeTransition };

  const persist = useCallback((nextOrUpdater: AgentDraft | ((prev: AgentDraft) => AgentDraft)): boolean => {
    const next = typeof nextOrUpdater === 'function' ? nextOrUpdater(draftRef.current) : nextOrUpdater;
    draftRef.current = next;
    callbacksRef.current.onPersist?.();
    setDraft(next);
    try {
      writeAgentDraft(scopeRef.current, next);
      setStorageError(false);
      return true;
    } catch {
      setStorageError(true);
      return false;
    }
  }, []);

  const prevScope = useRef(scope);
  const prevSyncSeq = useRef(draftSyncSeq);
  useEffect(() => {
    const scopeChanged = prevScope.current !== scope;
    const syncSeqChanged = prevSyncSeq.current !== draftSyncSeq;
    if (!scopeChanged && !syncSeqChanged) return;
    const previousScope = prevScope.current;
    prevScope.current = scope;
    prevSyncSeq.current = draftSyncSeq;
    const restored = readAgentDraft(scope);
    const prevDraft = draftRef.current;
    const draftChanged = JSON.stringify(restored) !== JSON.stringify(prevDraft);
    if (scopeChanged) {
      const newToCreated = isNewScopeTransition(previousScope, scope);
      if (!newToCreated) {
        setStorageError(false);
        callbacksRef.current.onScopeReset(restored.text);
      } else {
        callbacksRef.current.onNewScopeTransition(
          previousScope,
          scope,
          restored.text !== prevDraft.text ? restored.text : undefined,
        );
      }
    }
    if (draftChanged) {
      draftRef.current = restored;
      setDraft(restored);
    }
  }, [draftSyncSeq, scope]);

  return {
    draft,
    setDraft,
    draftRef,
    scopeRef,
    storageError,
    persist,
  };
}
