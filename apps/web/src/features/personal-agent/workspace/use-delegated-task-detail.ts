import { useCallback, useEffect, useRef, useState } from 'react';
import {
  type AgentDelegatedTask,
  type AgentDelegatedTaskDetail,
  type AgentDelegatedTaskMaterial,
  computeAfterStep,
  mergeDelegatedSteps,
} from '../messages/delegated-task-meta';
import type { PersonalAgentApi } from '../personal-agent-api';

interface DelegatedDetailState {
  key: string;
  detail: AgentDelegatedTaskDetail | null;
  loadedTraceVersion: number | null;
  loadedStatus: AgentDelegatedTask['status'] | null;
  error: boolean;
  incrementalError: boolean;
}

function mergeDelegatedMaterials(
  existing: AgentDelegatedTaskMaterial[],
  incoming: AgentDelegatedTaskMaterial[],
): AgentDelegatedTaskMaterial[] {
  if (!incoming.length) return existing;
  const byId = new Map<string, AgentDelegatedTaskMaterial>();
  for (const item of existing) byId.set(item.id, item);
  for (const item of incoming) byId.set(item.id, item);
  return [...byId.values()];
}

export function useDelegatedTaskDetail({
  taskId,
  summary,
  readDetail,
  enabled = true,
}: {
  taskId: string;
  summary: AgentDelegatedTask | null;
  readDetail?: PersonalAgentApi['delegatedTaskDetail'] | undefined;
  enabled?: boolean | undefined;
}) {
  const childId = summary?.id ?? '';
  const targetKey = enabled && summary ? `${taskId}:${childId}` : '';
  const traceVersion = summary?.traceVersion ?? 0;
  const status = summary?.status ?? null;

  const [state, setState] = useState<DelegatedDetailState>({
    key: '',
    detail: null,
    loadedTraceVersion: null,
    loadedStatus: null,
    error: false,
    incrementalError: false,
  });
  const [loading, setLoading] = useState(false);
  const [retrySeq, setRetrySeq] = useState(0);

  const stateRef = useRef(state);
  const handledRetryRef = useRef(0);

  useEffect(() => {
    if (!enabled || !summary || !readDetail || !targetKey) {
      setLoading(false);
      return;
    }

    if (stateRef.current.key !== targetKey) {
      const fresh: DelegatedDetailState = {
        key: targetKey,
        detail: null,
        loadedTraceVersion: null,
        loadedStatus: null,
        error: false,
        incrementalError: false,
      };
      stateRef.current = fresh;
      setState(fresh);
    }

    const current = stateRef.current;
    const isInitial = current.detail === null;
    const versionChanged = current.loadedTraceVersion !== null && traceVersion > current.loadedTraceVersion;
    const statusChanged = current.loadedStatus !== null && status !== current.loadedStatus;
    const isManualRetry = retrySeq > handledRetryRef.current;

    if (!isInitial && !versionChanged && !statusChanged && !isManualRetry) {
      return;
    }

    handledRetryRef.current = retrySeq;
    const computedAfterStep = isInitial ? 0 : computeAfterStep(current.detail?.steps ?? []);
    const afterStep = computedAfterStep > 0 ? computedAfterStep : undefined;

    const controller = new AbortController();
    if (isInitial) setLoading(true);

    void readDetail(taskId, childId, afterStep, controller.signal)
      .then(incoming => {
        if (controller.signal.aborted) return;
        const prev = stateRef.current.key === targetKey ? stateRef.current.detail : null;
        const mergedSteps = mergeDelegatedSteps(prev?.steps ?? [], incoming.steps ?? []);
        const mergedMaterials = mergeDelegatedMaterials(prev?.materials ?? [], incoming.materials ?? []);
        const mergedDetail: AgentDelegatedTaskDetail = {
          task: incoming.task,
          context: incoming.context ?? prev?.context ?? null,
          fullOutput: incoming.fullOutput ?? prev?.fullOutput ?? null,
          outputTruncated: incoming.outputTruncated ?? prev?.outputTruncated ?? false,
          fullResultRef: incoming.fullResultRef ?? prev?.fullResultRef ?? null,
          errorDiagnostic: incoming.errorDiagnostic ?? prev?.errorDiagnostic ?? null,
          steps: mergedSteps,
          materials: mergedMaterials,
        };
        const nextState: DelegatedDetailState = {
          key: targetKey,
          detail: mergedDetail,
          loadedTraceVersion: Math.max(traceVersion, incoming.task.traceVersion ?? 0),
          loadedStatus: incoming.task.status,
          error: false,
          incrementalError: false,
        };
        stateRef.current = nextState;
        setState(nextState);
        setLoading(false);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        const nextState: DelegatedDetailState = {
          ...stateRef.current,
          key: targetKey,
          error: isInitial,
          incrementalError: !isInitial,
        };
        stateRef.current = nextState;
        setState(nextState);
        setLoading(false);
      });

    return () => {
      controller.abort();
    };
  }, [enabled, taskId, childId, targetKey, traceVersion, status, readDetail, retrySeq]);

  const retry = useCallback(() => {
    setRetrySeq(value => value + 1);
  }, []);

  const scoped = state.key === targetKey ? state : null;
  return {
    detail: scoped?.detail ?? null,
    loading: Boolean(enabled && summary && readDetail && (loading || (scoped === null && targetKey !== ''))),
    error: Boolean(scoped?.error),
    incrementalError: Boolean(scoped?.incrementalError),
    retry,
  };
}
