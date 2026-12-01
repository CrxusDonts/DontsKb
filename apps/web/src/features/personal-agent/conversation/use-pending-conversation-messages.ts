import { useEffect, useRef, useState } from 'react';
import {
  clearFrozenRequest,
  movePendingMessage,
  type PendingMessage,
  pendingStorageScope,
  readPendingMessages,
  removePendingMessage,
  replacePendingMessage,
  writePendingMessage,
} from '../runtime/pending-messages';
import type { ConversationMessage } from '../runtime/task-stream';

export function usePendingConversationMessages(composerScope: string, messages?: ConversationMessage[]) {
  const [pendingByScope, setPendingByScope] = useState<Record<string, PendingMessage[]>>({});
  const pendingRef = useRef(pendingByScope);
  function pendingFor(scope: string): PendingMessage[] {
    if (!(scope in pendingRef.current)) {
      pendingRef.current = { ...pendingRef.current, [scope]: readPendingMessages(scope) };
    }
    return pendingRef.current[scope]!;
  }
  function changePending(scope: string, update: (entries: PendingMessage[]) => PendingMessage[]) {
    const before = pendingFor(scope);
    const next = update(before);
    for (const item of next) {
      const previous = before.find(value => value.operationId === item.operationId);
      if (!previous || JSON.stringify(previous) !== JSON.stringify(item)) writePendingMessage(scope, item);
    }
    for (const item of before) {
      if (!next.some(value => value.operationId === item.operationId)) removePendingMessage(scope, item.operationId);
    }
    pendingRef.current = { ...pendingRef.current, [scope]: next };
    setPendingByScope(pendingRef.current);
  }
  useEffect(() => {
    const refresh = (event: StorageEvent) => {
      if (event.key === null) {
        pendingRef.current = {};
      } else {
        const changedScope = pendingStorageScope(event.key);
        if (changedScope === null) return;
        const next = { ...pendingRef.current };
        delete next[changedScope];
        pendingRef.current = next;
      }
      setPendingByScope(pendingRef.current);
    };
    window.addEventListener('storage', refresh);
    return () => window.removeEventListener('storage', refresh);
  }, [composerScope]);
  const pendingMessages = pendingFor(composerScope);
  const observedOperations = new Set(
    (messages ?? []).flatMap(message => {
      const operation = 'operationId' in message ? message.operationId : undefined;
      return message.role === 'user' && typeof operation === 'string' ? [operation] : [];
    }),
  );
  const visiblePending = pendingMessages.filter(item => !observedOperations.has(item.operationId));
  useEffect(() => {
    if (!pendingMessages.some(item => observedOperations.has(item.operationId))) return;
    try {
      for (const item of pendingMessages)
        if (observedOperations.has(item.operationId)) clearFrozenRequest(composerScope, item.operationId);
      changePending(composerScope, items => items.filter(item => !observedOperations.has(item.operationId)));
    } catch {
      /* An observed message remains hidden even if storage is unavailable. */
    }
  }, [composerScope, messages, pendingByScope]);
  function setPendingStatus(
    scope: string,
    operationId: string,
    status: PendingMessage['status'],
    expected?: PendingMessage,
  ): PendingMessage | null {
    const items = pendingFor(scope);
    const current = expected ?? items.find(item => item.operationId === operationId);
    if (!current) return null;
    const next = { ...current, status };
    let saved: boolean;
    try {
      saved = replacePendingMessage(scope, current, next);
    } catch {
      if (status !== 'sending') {
        // Stored "sending" records are also restored as unconfirmed after reopening.
        pendingRef.current = {
          ...pendingRef.current,
          [scope]: items.map(item =>
            JSON.stringify(item) === JSON.stringify(current) ? { ...item, status: 'unconfirmed' } : item,
          ),
        };
        setPendingByScope(pendingRef.current);
      }
      return null;
    }
    pendingRef.current = {
      ...pendingRef.current,
      [scope]: saved ? items.map(item => (item.operationId === operationId ? next : item)) : readPendingMessages(scope),
    };
    setPendingByScope(pendingRef.current);
    return saved ? next : null;
  }
  function movePending(from: string, to: string, entry: PendingMessage): boolean {
    if (!movePendingMessage(from, to, entry)) return false;
    pendingRef.current = {
      ...pendingRef.current,
      [from]: pendingFor(from).filter(item => item.operationId !== entry.operationId),
      [to]: [...pendingFor(to).filter(item => item.operationId !== entry.operationId), entry],
    };
    setPendingByScope(pendingRef.current);
    return true;
  }
  return { visiblePending, changePending, movePending, setPendingStatus };
}
