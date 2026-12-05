import { useMemo, useState } from 'react';
import { groupModelChoices } from '../composer/agent-model-control';
import type { usePersonalAgent } from '../runtime/use-personal-agent';

export function useConversationModelChoice(agent: ReturnType<typeof usePersonalAgent>, initialScope: string) {
  const available = agent.catalog?.data?.items.some(model => model.enabled && !model.archived) || false;
  const catalog = agent.catalog?.data;
  const choice = agent.conversationModel?.data;
  const selectedId = choice?.selection?.profileId ?? (choice === null ? catalog?.defaultProfileId : undefined);
  const selectedProfile = catalog?.items.find(item => item.id === selectedId);
  const modelLabel = selectedProfile?.name ?? (choice === undefined ? '正在读取模型…' : '选择模型');
  const changingModel = agent.modelBusy || (!!agent.pendingModel && !agent.modelError);
  const switchingModel = agent.switchingModel ?? agent.pendingModel;
  const pendingProfile = catalog?.items.find(item => item.id === switchingModel?.selection?.profileId);
  const modelGroups = useMemo(() => groupModelChoices(catalog?.items ?? [], catalog?.providers ?? []), [catalog]);

  const [initialChoice, setInitialChoice] = useState({ scope: initialScope, value: '' });
  const initialModel = initialChoice.scope === initialScope ? initialChoice.value : '';
  const setInitialModel = (value: string) => setInitialChoice({ scope: initialScope, value });
  const initialProfile = catalog?.items.find(item => item.id === initialModel && item.enabled && !item.archived);
  const initialSelection =
    catalog && initialProfile
      ? {
          source: 'personal' as const,
          profileId: initialProfile.id,
          expectedRevision: initialProfile.revision,
          expectedModelVersion: initialProfile.configurationVersionId,
          catalogRevision: catalog.revision,
        }
      : undefined;

  const pendingCreateProfileId = agent.pendingCreate?.initialModelSelection?.profileId;
  const pendingCreateProfile = pendingCreateProfileId
    ? catalog?.items.find(item => item.id === pendingCreateProfileId)
    : undefined;
  const selectedInitialProfile =
    pendingCreateProfile ??
    initialProfile ??
    catalog?.items.find(item => item.id === catalog.defaultProfileId && item.enabled && !item.archived);

  const hasReasoningModels = Boolean(
    catalog?.items.some(item => item.enabled && !item.archived && (item.effectiveSupportedEfforts?.length ?? 0) >= 2),
  );
  const activeConversationProfile = changingModel && pendingProfile ? pendingProfile : selectedProfile;
  const activeProfile = agent.conversationId ? activeConversationProfile : selectedInitialProfile;
  const activeEffectiveSupportedEfforts = activeProfile?.effectiveSupportedEfforts ?? [];
  const activeModelDefaultEffort = activeProfile?.options?.reasoningEffort ?? null;
  const sessionEffort = agent.reasoningEffort ?? null;

  const composerModelChoice = catalog
    ? agent.conversationId
      ? {
          label: changingModel && pendingProfile ? pendingProfile.name : modelLabel,
          selectedId: changingModel ? pendingProfile?.id : (selectedId ?? undefined),
          groups: modelGroups,
          onChoose: agent.chooseModel,
          pending: changingModel || agent.conversationModel?.data === undefined,
          error: agent.modelError,
          unresolved: !!agent.pendingModel && !!agent.modelError,
          loading: agent.conversationModel?.data === undefined,
          onRetry: agent.retryModel,
          effectiveSupportedEfforts: activeEffectiveSupportedEfforts,
          modelDefaultEffort: activeModelDefaultEffort,
          sessionEffort,
          onChooseEffort: agent.setReasoningEffort,
          effortPending: Boolean(agent.reasoningEffortBusy),
          effortError: agent.reasoningEffortError ?? null,
          hasReasoningModels,
        }
      : {
          label: selectedInitialProfile?.name ?? '选择模型',
          selectedId: selectedInitialProfile?.id,
          groups: modelGroups,
          onChoose: async (id: string) => {
            setInitialModel(id);
            const nextProfile = catalog.items.find(item => item.id === id && item.enabled && !item.archived);
            const nextSupported = nextProfile?.effectiveSupportedEfforts ?? [];
            if (sessionEffort && !nextSupported.includes(sessionEffort)) {
              await agent.setReasoningEffort?.(null);
            }
          },
          pending: false,
          error: null,
          unresolved: !!agent.pendingCreate,
          loading: !!agent.pendingCreate,
          effectiveSupportedEfforts: activeEffectiveSupportedEfforts,
          modelDefaultEffort: activeModelDefaultEffort,
          sessionEffort,
          onChooseEffort: agent.setReasoningEffort,
          effortPending: false,
          effortError: null,
          hasReasoningModels,
        }
    : undefined;

  const composerAvailable = agent.conversationId
    ? !!available &&
      !!agent.snapshot &&
      !(agent.pendingModel && agent.modelError) &&
      (!agent.conversationModel || agent.conversationModel.data !== undefined)
    : !!available;

  const selectionRevision =
    agent.conversationId && agent.conversationModel?.data !== undefined
      ? changingModel && switchingModel
        ? switchingModel.baseSelectionRevision + 1
        : (choice?.revision ?? 0)
      : undefined;

  return {
    available,
    modelLabel,
    initialSelection,
    composerModelChoice,
    composerAvailable,
    selectionRevision,
  };
}
