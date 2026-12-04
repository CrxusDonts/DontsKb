import { BackendApiError, type BackendComponents } from '@dontskb/api-client';
import { type QueryClient, useQuery } from '@tanstack/react-query';
import { type MutableRefObject, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { queryKeys } from '../../../app/query-keys';
import { readAllModelCatalog } from '../../settings/model-catalog-snapshot';
import { clearModelIntent, listModelIntents, writeModelIntent } from '../../settings/model-intent-storage';
import type { ModelProfilesApi } from '../../settings/model-profiles-api';
import type { PersonalAgentApi } from '../personal-agent-api';
import { definitelyRejected } from './operation-outcome';

export type SelectionMutation = BackendComponents['schemas']['AgentConversationModelMutation'];

export interface ModelFlightState {
  generation: number;
  input: SelectionMutation;
  done: Promise<boolean>;
}

export interface ConversationModelOptions {
  api: PersonalAgentApi;
  profileApi: ModelProfilesApi;
  cache: QueryClient;
  origin: string;
  owner: string | undefined;
  conversationId: string | null;
  scopeKey: string;
  scopeGeneration: number;
  currentScope: MutableRefObject<{ key: string; generation: number; action: number }>;
  inOrder: <T>(key: string, action: () => Promise<T>) => Promise<T>;
}

export function useConversationModel({
  api,
  profileApi,
  cache,
  origin,
  owner,
  conversationId,
  scopeKey,
  scopeGeneration,
  currentScope,
  inOrder,
}: ConversationModelOptions) {
  const catalog = useQuery({
    queryKey: queryKeys.personalAgent.modelCatalog(origin, owner),
    queryFn: ({ signal }) => readAllModelCatalog(profileApi, signal),
    staleTime: 30_000,
    enabled: !!owner,
  });

  const modelQueryKey = queryKeys.personalAgent.conversationModel(origin, owner, conversationId);
  const conversationModel = useQuery({
    queryKey: modelQueryKey,
    queryFn: async ({ signal }) => {
      const fresh = await api.conversationModel(conversationId!, signal);
      const known = cache.getQueryData?.<BackendComponents['schemas']['AgentConversationModel'] | null>(modelQueryKey);
      return known && (!fresh || known.revision > fresh.revision) ? known : fresh;
    },
    enabled: !!owner && !!conversationId,
    staleTime: 30_000,
    refetchOnWindowFocus: true,
    refetchInterval: false,
    refetchIntervalInBackground: false,
  });

  const [modelBusy, setModelBusy] = useState(false);
  const [modelError, setModelError] = useState<string | null>(null);
  const modelFlight = useRef<ModelFlightState | null>(null);
  // Only an accepted write pinned to an unbound conversation can authorize a queued 0 → 1 update.
  const defaultBinding = useRef<{ scope: string; generation: number } | null>(null);
  const [intentRevision, updateIntents] = useState(0);
  const lastModelRecovery = useRef<string | null>(null);

  const modelIntentKey = JSON.stringify(['dontskb:conversation-model-intent:v1', origin, owner, conversationId]);
  const pendingModel = useMemo(
    () =>
      listModelIntents(modelIntentKey).find(
        (item): item is { body: SelectionMutation } =>
          !!item &&
          typeof item === 'object' &&
          'body' in item &&
          !!item.body &&
          typeof item.body === 'object' &&
          'operationId' in item.body &&
          'selection' in item.body,
      )?.body,
    [modelIntentKey, intentRevision],
  );

  const resetModelState = useCallback(() => {
    setModelBusy(false);
    setModelError(null);
  }, []);

  const chooseModel = useCallback(
    async (id: string) => {
      if (!owner || !conversationId || !catalog.data || conversationModel.data === undefined) return false;
      const previous = modelFlight.current?.generation === scopeGeneration ? modelFlight.current : null;
      if (previous && (id === '__retry' || id === previous.input.selection?.profileId)) return false;
      const retry = id === '__retry';
      if (retry && !pendingModel) return false;
      if (!retry && !previous && pendingModel) {
        setModelError('未能完成切换，请重试。');
        return false;
      }
      const profile = catalog.data.items.find(item => item.id === id && item.enabled && !item.archived);
      if (!retry && !profile) return false;
      const cached = cache.getQueryData?.<typeof conversationModel.data>(modelQueryKey);
      const current =
        cached && cached.revision > (conversationModel.data?.revision ?? 0) ? cached : conversationModel.data;
      if (
        !previous &&
        profile &&
        current?.selection?.profileId === id &&
        current.selection.expectedRevision === profile.revision &&
        current.selection.expectedModelVersion === profile.configurationVersionId
      )
        return true;
      const input: SelectionMutation = retry
        ? pendingModel!
        : {
            operationId: crypto.randomUUID(),
            baseSelectionRevision: previous ? previous.input.baseSelectionRevision + 1 : (current?.revision ?? 0),
            selection: {
              source: 'personal',
              profileId: profile!.id,
              expectedRevision: profile!.revision,
              expectedModelVersion: profile!.configurationVersionId,
              catalogRevision: catalog.data.revision,
            },
          };
      const currentGeneration = scopeGeneration;
      setModelBusy(true);
      setModelError(null);
      const currentView = () => currentScope.current.generation === currentGeneration;
      const persist = async () => {
        if (previous && !(await previous.done)) return false;
        if (!currentView()) return false;
        try {
          writeModelIntent(modelIntentKey, input.operationId, { body: input });
          updateIntents(n => n + 1);
          lastModelRecovery.current = `${currentGeneration}:${modelIntentKey}:${input.operationId}`;
          const request = async () => {
            const result = await api.selectConversationModel(conversationId, input);
            if (
              !result ||
              result.revision !== input.baseSelectionRevision + 1 ||
              result.selection?.profileId !== input.selection?.profileId
            )
              throw new Error('Missing selection receipt');
            return result;
          };
          let result;
          try {
            result = await request();
          } catch (failure) {
            if (
              !currentView() ||
              definitelyRejected(failure) ||
              (failure instanceof BackendApiError && failure.status < 500 && ![408, 429].includes(failure.status))
            )
              throw failure;
            result = await request();
          }
          clearModelIntent(modelIntentKey, input.operationId);
          updateIntents(n => n + 1);
          if (currentView())
            cache.setQueryData?.(modelQueryKey, (old: typeof result | null | undefined) =>
              !old || old.revision <= result.revision ? result : old,
            );
          return true;
        } catch (failure) {
          if (!currentView()) return false;
          if (
            definitelyRejected(failure) &&
            !(failure instanceof BackendApiError && failure.code === 'operation_conflict')
          ) {
            clearModelIntent(modelIntentKey, input.operationId);
            updateIntents(n => n + 1);
            setModelError('未能切换，请重新选择模型。');
            void catalog.refetch();
            void conversationModel.refetch();
          } else setModelError('未能完成切换，请重试。');
          return false;
        }
      };
      const flight = { generation: currentGeneration, input, done: inOrder(scopeKey, persist) };
      modelFlight.current = flight;
      updateIntents(n => n + 1);
      try {
        return await flight.done;
      } finally {
        if (modelFlight.current === flight) {
          modelFlight.current = null;
          if (currentView()) setModelBusy(false);
        }
      }
    },
    [
      owner,
      conversationId,
      catalog,
      conversationModel,
      scopeGeneration,
      pendingModel,
      cache,
      modelQueryKey,
      currentScope,
      modelIntentKey,
      api,
      inOrder,
      scopeKey,
    ],
  );

  const retryModel = useCallback(() => chooseModel('__retry'), [chooseModel]);

  useEffect(() => {
    if (
      !pendingModel ||
      modelBusy ||
      !owner ||
      !conversationId ||
      !catalog.data ||
      conversationModel.data === undefined
    )
      return;
    if (lastModelRecovery.current === `${scopeGeneration}:${modelIntentKey}:${pendingModel.operationId}`) return;
    void chooseModel('__retry');
  }, [
    modelIntentKey,
    scopeGeneration,
    pendingModel?.operationId,
    modelBusy,
    owner,
    conversationId,
    !!catalog.data,
    conversationModel.data !== undefined,
    chooseModel,
  ]);

  return {
    catalog,
    conversationModel,
    chooseModel,
    retryModel,
    modelBusy,
    modelError,
    pendingModel,
    modelFlight,
    defaultBinding,
    resetModelState,
  };
}
