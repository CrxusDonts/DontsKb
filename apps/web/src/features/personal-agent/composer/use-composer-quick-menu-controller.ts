import { QueryClient, QueryClientContext, skipToken, useQuery } from '@tanstack/react-query';
import { type RefObject, useContext, useEffect, useId, useMemo, useState } from 'react';
import { type AgentSkillsApi, agentSkillsQueryKey } from '../skills/agent-skills-api';
import { MAX_SELECTED_SKILLS } from '../skills/skill-frontmatter';
import type { AgentDraft, SendOptions } from './agent-draft-storage';
import type { SearchAttachments } from './attachment-picker';
import {
  detectQuickMenuTrigger,
  type QuickMenuItem,
  removeQuickMenuToken,
  useComposerQuickMenu,
} from './composer-quick-menu';

export function useComposerQuickMenuController({
  draft,
  frozenInput,
  isComposingState,
  full,
  skillsApi,
  skillsScope,
  onSearch,
  onSearchCaptures,
  persist,
  setAttachmentError,
  inputRef,
}: {
  draft: AgentDraft;
  frozenInput: boolean;
  isComposingState: boolean;
  full: boolean;
  skillsApi?: AgentSkillsApi | undefined;
  skillsScope: string;
  onSearch?: SearchAttachments | undefined;
  onSearchCaptures?: SearchAttachments | undefined;
  persist: (nextOrUpdater: AgentDraft | ((prev: AgentDraft) => AgentDraft)) => boolean;
  setAttachmentError: (message: string | null) => void;
  inputRef: RefObject<HTMLTextAreaElement | null>;
}) {
  const quickMenuId = useId();
  const [caret, setCaret] = useState(() => draft.text.length);
  const [dismissedTrigger, setDismissedTrigger] = useState<string | null>(null);

  const contexts = draft.options?.contexts ?? [];
  const captures = draft.options?.captures ?? [];
  const selectedSkills = draft.selectedSkills ?? [];
  const workflow = draft.options?.workflow;

  const attachedPageIds = useMemo(() => new Set(contexts.map(item => item.id)), [contexts]);
  const attachedCaptureIds = useMemo(() => new Set(captures.map(item => item.id)), [captures]);
  const attachedSkillIds = useMemo(() => new Set(selectedSkills.map(item => item.id)), [selectedSkills]);

  const rawQuickTrigger =
    frozenInput || !!workflow || isComposingState
      ? null
      : detectQuickMenuTrigger(draft.text, caret, {
          mention: Boolean(onSearch || onSearchCaptures),
          skill: Boolean(skillsApi),
        });
  const rawTriggerKey = rawQuickTrigger ? `${rawQuickTrigger.mode}:${rawQuickTrigger.start}` : null;
  const quickTrigger = rawTriggerKey && rawTriggerKey === dismissedTrigger ? null : rawQuickTrigger;

  useEffect(() => {
    if (dismissedTrigger && rawTriggerKey !== dismissedTrigger) {
      setDismissedTrigger(null);
    }
  }, [dismissedTrigger, rawTriggerKey]);

  const appQueryClient = useContext(QueryClientContext);
  const [queryClient] = useState(() => appQueryClient ?? new QueryClient());
  const skillCatalog = useQuery(
    {
      queryKey: [...agentSkillsQueryKey, skillsScope],
      queryFn: skillsApi ? ({ signal }) => skillsApi.list(undefined, signal) : skipToken,
      staleTime: 60_000,
      retry: false,
    },
    queryClient,
  );

  const quickMenu = useComposerQuickMenu({
    trigger: quickTrigger,
    onSearch,
    onSearchCaptures,
    skills: skillCatalog.data,
    skillsLoading: skillCatalog.isLoading,
    skillsError: skillCatalog.isError && !skillCatalog.data,
    attachedPageIds,
    attachedCaptureIds,
    attachedSkillIds,
  });

  function selectQuickMenuItem(item: QuickMenuItem) {
    if (frozenInput || !quickTrigger) return;
    if ((item.kind === 'page' || item.kind === 'capture') && !item.attached && full) {
      setAttachmentError('最多挂载 5 个页面或收集卡片。');
      setDismissedTrigger(`${quickTrigger.mode}:${quickTrigger.start}`);
      inputRef.current?.focus({ preventScroll: true });
      return;
    }
    if (item.kind === 'skill' && !item.attached && selectedSkills.length >= MAX_SELECTED_SKILLS) {
      setAttachmentError(`最多挂载 ${MAX_SELECTED_SKILLS} 个技能。`);
      setDismissedTrigger(`${quickTrigger.mode}:${quickTrigger.start}`);
      inputRef.current?.focus({ preventScroll: true });
      return;
    }
    let nextCaret = caret;
    persist(prev => {
      const removed = removeQuickMenuToken(prev.text, quickTrigger);
      nextCaret = removed.caret;
      if (item.kind === 'page' || item.kind === 'capture') {
        const field = item.kind === 'page' ? 'contexts' : 'captures';
        const existing = prev.options?.[field] ?? [];
        const total = (prev.options?.contexts?.length ?? 0) + (prev.options?.captures?.length ?? 0);
        if (!item.attached && total >= 5) return { ...prev, text: removed.text };
        const nextList = existing.some(entry => entry.id === item.id)
          ? existing
          : [...existing, { id: item.id, title: item.title }];
        return {
          ...prev,
          text: removed.text,
          options: { ...prev.options, [field]: nextList },
        };
      }
      const prevSkills = prev.selectedSkills ?? [];
      if (!item.attached && prevSkills.length >= MAX_SELECTED_SKILLS) return { ...prev, text: removed.text };
      const nextSkills = prevSkills.some(entry => entry.id === item.id)
        ? prevSkills
        : [...prevSkills, { id: item.id, name: item.name, builtin: item.builtin }].slice(0, MAX_SELECTED_SKILLS);
      const nextSkillIds = nextSkills.map(entry => entry.id);
      const nextOptions: SendOptions = { ...prev.options };
      if (nextSkillIds.length) nextOptions.skillIds = nextSkillIds;
      else delete nextOptions.skillIds;
      return {
        ...prev,
        text: removed.text,
        selectedSkills: nextSkills,
        options: nextOptions,
      };
    });
    setCaret(nextCaret);
    setDismissedTrigger(null);
    requestAnimationFrame(() => {
      inputRef.current?.focus({ preventScroll: true });
      inputRef.current?.setSelectionRange(nextCaret, nextCaret);
    });
  }

  return {
    quickMenuId,
    caret,
    setCaret,
    setDismissedTrigger,
    quickTrigger,
    quickMenu,
    selectQuickMenuItem,
  };
}
