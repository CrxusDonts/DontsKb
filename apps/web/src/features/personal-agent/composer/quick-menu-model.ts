import { useEffect, useMemo, useRef, useState } from 'react';
import type { AgentSkillSummary } from '../skills/agent-skills-api';
import type { SearchAttachments } from './attachment-picker';
import {
  AGENT_SLASH_COMMANDS,
  type AgentSlashCommandId,
  type AgentSlashCommandKind,
  scoreSlashCommandMatch,
} from './slash-commands';

export interface QuickMenuTrigger {
  mode: 'mention' | 'skill';
  start: number;
  end: number;
  query: string;
}

export interface QuickMenuCommandAvailability {
  compactDisabled: boolean;
  compactDisabledReason: string | null;
}

export type QuickMenuItem =
  | {
      kind: 'page';
      id: string;
      title: string;
      snippet?: string | undefined;
      attached: boolean;
    }
  | {
      kind: 'capture';
      id: string;
      title: string;
      snippet?: string | undefined;
      attached: boolean;
    }
  | {
      kind: 'command';
      id: AgentSlashCommandId;
      commandKind: AgentSlashCommandKind;
      name: string;
      insertText: string;
      argumentHint: string;
      description: string;
      disabled: boolean;
      disabledReason: string | null;
    }
  | {
      kind: 'skill';
      id: string;
      name: string;
      description: string;
      builtin?: boolean | undefined;
      enabled: boolean;
      attached: boolean;
    };

const MENTION_PATTERN = /(^|[^A-Za-z0-9._-])@([^@\r\n\t]{0,60})$/;
const SKILL_PATTERN = /(^|[^A-Za-z0-9._/:-])\/([^\s/\n]{0,60})$/;

export function detectQuickMenuTrigger(
  text: string,
  caret: number,
  capabilities: { mention: boolean; skill?: boolean | undefined; slash?: boolean | undefined },
): QuickMenuTrigger | null {
  const safeCaret = Math.max(0, Math.min(caret, text.length));
  const beforeCaret = text.slice(0, safeCaret);
  const slashEnabled = capabilities.slash ?? capabilities.skill ?? false;

  if (slashEnabled) {
    const slashMatch = SKILL_PATTERN.exec(beforeCaret);
    if (slashMatch) {
      const start = slashMatch.index + (slashMatch[1]?.length ?? 0);
      return {
        mode: 'skill',
        start,
        end: safeCaret,
        query: slashMatch[2] ?? '',
      };
    }
  }

  if (capabilities.mention) {
    const atMatch = MENTION_PATTERN.exec(beforeCaret);
    if (atMatch) {
      const start = atMatch.index + (atMatch[1]?.length ?? 0);
      return {
        mode: 'mention',
        start,
        end: safeCaret,
        query: atMatch[2] ?? '',
      };
    }
  }

  return null;
}

export function removeQuickMenuToken(text: string, trigger: QuickMenuTrigger): { text: string; caret: number } {
  const before = text.slice(0, trigger.start);
  const after = text.slice(trigger.end);
  const nextText = before.endsWith(' ') && after.startsWith(' ') ? before + after.slice(1) : before + after;
  return { text: nextText, caret: before.length };
}

export function replaceQuickMenuToken(
  text: string,
  trigger: QuickMenuTrigger,
  replacement: string,
): { text: string; caret: number } {
  const before = text.slice(0, trigger.start);
  const after = text.slice(trigger.end);
  const trimmedAfter = replacement.endsWith(' ') && after.startsWith(' ') ? after.slice(1) : after;
  const nextText = before + replacement + trimmedAfter;
  return { text: nextText, caret: before.length + replacement.length };
}

export function scoreSkillMatch(skill: Pick<AgentSkillSummary, 'name' | 'description'>, query: string): number {
  const q = query.trim().toLowerCase();
  if (!q) return 1;
  const name = skill.name.toLowerCase();
  if (name.startsWith(q)) return 100;
  if (name.includes(q)) return 80;
  let qi = 0;
  for (let i = 0; i < name.length && qi < q.length; i++) {
    if (name[i] === q[qi]) qi++;
  }
  if (qi === q.length) return 60;
  if (skill.description.toLowerCase().includes(q)) return 40;
  return 0;
}

export function useComposerQuickMenu({
  trigger,
  atStartOfInput = false,
  commandAvailability,
  onSearch,
  onSearchCaptures,
  skills,
  skillsLoading,
  skillsError,
  attachedPageIds,
  attachedCaptureIds,
  attachedSkillIds,
}: {
  trigger: QuickMenuTrigger | null;
  atStartOfInput?: boolean | undefined;
  commandAvailability?: QuickMenuCommandAvailability | undefined;
  onSearch?: SearchAttachments | undefined;
  onSearchCaptures?: SearchAttachments | undefined;
  skills: AgentSkillSummary[] | undefined;
  skillsLoading: boolean;
  skillsError: boolean;
  attachedPageIds: ReadonlySet<string>;
  attachedCaptureIds: ReadonlySet<string>;
  attachedSkillIds: ReadonlySet<string>;
}) {
  const [mentionResult, setMentionResult] = useState<{
    query: string;
    pages: { id: string; title: string; snippet: string }[];
    captures: { id: string; title: string; snippet: string }[];
  } | null>(null);
  const [mentionLoading, setMentionLoading] = useState(false);
  const [mentionError, setMentionError] = useState(false);

  const [activeIndex, setActiveIndex] = useState(0);
  const prevOpenMode = useRef<QuickMenuTrigger['mode'] | null>(null);

  const mode = trigger?.mode ?? null;
  const query = trigger?.query ?? '';

  useEffect(() => {
    if (mode !== 'mention') {
      setMentionLoading(false);
      setMentionError(false);
      return;
    }
    let cancelled = false;
    setMentionError(false);
    setMentionLoading(true);
    const delay = prevOpenMode.current === 'mention' ? 100 : 0;
    const timer = setTimeout(() => {
      const pagePromise = onSearch ? onSearch(query) : Promise.resolve([]);
      const capturePromise = onSearchCaptures ? onSearchCaptures(query) : Promise.resolve([]);
      void Promise.allSettled([pagePromise, capturePromise]).then(([pageRes, captureRes]) => {
        if (cancelled) return;
        const pageFailed = Boolean(onSearch) && pageRes.status === 'rejected';
        const captureFailed = Boolean(onSearchCaptures) && captureRes.status === 'rejected';
        const allFailed =
          (Boolean(onSearch) || Boolean(onSearchCaptures)) &&
          (!onSearch || pageFailed) &&
          (!onSearchCaptures || captureFailed);
        setMentionError(allFailed);
        setMentionResult({
          query,
          pages: pageRes.status === 'fulfilled' ? pageRes.value.slice(0, 6) : [],
          captures: captureRes.status === 'fulfilled' ? captureRes.value.slice(0, 4) : [],
        });
        setMentionLoading(false);
      });
    }, delay);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [mode, query, onSearch, onSearchCaptures]);

  useEffect(() => {
    prevOpenMode.current = mode;
  }, [mode]);

  const items: QuickMenuItem[] = useMemo(() => {
    if (mode === 'mention') {
      if (!mentionResult) return [];
      return [
        ...mentionResult.pages.map(page => ({
          kind: 'page' as const,
          id: page.id,
          title: page.title,
          snippet: page.snippet,
          attached: attachedPageIds.has(page.id),
        })),
        ...mentionResult.captures.map(capture => ({
          kind: 'capture' as const,
          id: capture.id,
          title: capture.title,
          snippet: capture.snippet,
          attached: attachedCaptureIds.has(capture.id),
        })),
      ];
    }
    if (mode === 'skill') {
      const commands: QuickMenuItem[] = atStartOfInput
        ? AGENT_SLASH_COMMANDS.map((command, index) => ({
            command,
            score: scoreSlashCommandMatch(command, query),
            index,
          }))
            .filter(entry => entry.score > 0)
            .sort((a, b) => b.score - a.score || a.index - b.index)
            .map(({ command }) => ({
              kind: 'command' as const,
              id: command.id,
              commandKind: command.kind,
              name: command.name,
              insertText: command.insertText,
              argumentHint: command.argumentHint,
              description: command.description,
              disabled: command.kind === 'compact' ? (commandAvailability?.compactDisabled ?? false) : false,
              disabledReason:
                command.kind === 'compact' ? (commandAvailability?.compactDisabledReason ?? null) : null,
            }))
        : [];
      const matchedSkills: QuickMenuItem[] = (skills ?? [])
        .map((skill, index) => ({ skill, score: scoreSkillMatch(skill, query), index }))
        .filter(entry => entry.score > 0)
        .sort((a, b) => b.score - a.score || a.index - b.index)
        .map(({ skill }) => ({
          kind: 'skill' as const,
          id: skill.id,
          name: skill.name,
          description: skill.description,
          builtin: skill.builtin,
          enabled: skill.enabled,
          attached: attachedSkillIds.has(skill.id),
        }));
      return [...commands, ...matchedSkills];
    }
    return [];
  }, [
    mode,
    atStartOfInput,
    commandAvailability?.compactDisabled,
    commandAvailability?.compactDisabledReason,
    mentionResult,
    skills,
    query,
    attachedPageIds,
    attachedCaptureIds,
    attachedSkillIds,
  ]);

  useEffect(() => {
    const firstEnabled = items.findIndex(item => item.kind !== 'command' || !item.disabled);
    setActiveIndex(firstEnabled >= 0 ? firstEnabled : 0);
  }, [mode, query, items.length, commandAvailability?.compactDisabled]);

  const clampedIndex = items.length > 0 ? Math.min(activeIndex, items.length - 1) : 0;
  const moveActive = (delta: number) => {
    if (!items.length) return;
    setActiveIndex(current => (((current + delta) % items.length) + items.length) % items.length);
  };

  return {
    items,
    loading: mode === 'mention' ? mentionLoading : mode === 'skill' ? skillsLoading : false,
    error: mode === 'mention' ? mentionError : mode === 'skill' ? skillsError : false,
    activeIndex: clampedIndex,
    setActiveIndex,
    moveActive,
    activeItem: items[clampedIndex] ?? null,
  };
}
