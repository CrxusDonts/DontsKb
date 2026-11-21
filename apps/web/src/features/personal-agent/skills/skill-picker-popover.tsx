import { Badge } from '@dontskb/ui/kit/badge';
import { Button } from '@dontskb/ui/kit/button';
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@dontskb/ui/kit/command';
import { Check, Sparkles } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { isImeComposing } from '../../../ui/ime';
import type { AgentSkillSummary, AgentSkillsApi } from './agent-skills-api';
import { MAX_SELECTED_SKILLS } from './skill-frontmatter';

export interface SelectedSkill {
  id: string;
  name: string;
  builtin?: boolean | undefined;
}

export function SkillPickerPopover({
  api,
  selected,
  onChange,
  onClose,
  onRestoreFocus,
  maxSkills = MAX_SELECTED_SKILLS,
}: {
  api: AgentSkillsApi;
  selected: readonly SelectedSkill[];
  onChange: (next: SelectedSkill[]) => void;
  onClose: () => void;
  onRestoreFocus?: (() => void) | undefined;
  maxSkills?: number | undefined;
}) {
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<AgentSkillSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [reload, setReload] = useState(0);
  const composing = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setFailed(false);
    void api
      .list(undefined, controller.signal)
      .then(result => {
        if (!controller.signal.aborted) setItems(result);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [api, reload]);

  const selectedIds = useMemo(() => new Set(selected.map(item => item.id)), [selected]);
  const limitReached = selected.length >= maxSkills;

  const filtered = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    if (!keyword) return items;
    return items.filter(
      item => item.name.toLowerCase().includes(keyword) || item.description.toLowerCase().includes(keyword),
    );
  }, [items, query]);

  const builtinItems = useMemo(() => filtered.filter(item => item.builtin), [filtered]);
  const userItems = useMemo(() => filtered.filter(item => !item.builtin), [filtered]);

  function toggleSkill(skill: AgentSkillSummary) {
    if (selectedIds.has(skill.id)) {
      onChange(selected.filter(item => item.id !== skill.id));
      return;
    }
    if (selected.length >= maxSkills) return;
    onChange([...selected, { id: skill.id, name: skill.name, builtin: skill.builtin }]);
  }

  function renderSkillItem(skill: AgentSkillSummary) {
    const checked = selectedIds.has(skill.id);
    const disabled = !checked && limitReached;
    return (
      <CommandItem
        key={skill.id}
        value={skill.id}
        disabled={disabled}
        onSelect={() => toggleSkill(skill)}
        hint={skill.description}
      >
        <span
          aria-hidden="true"
          className={`inline-flex size-4 shrink-0 items-center justify-center rounded-[4px] border ${
            checked
              ? 'border-kb-primary bg-kb-primary text-kb-on-primary'
              : 'border-kb-control bg-kb-surface text-transparent'
          }`}
        >
          <Check className="size-3" />
        </span>
        <Sparkles aria-hidden className="size-3.5 shrink-0 text-kb-primary" />
        <span className="min-w-0 flex-1 truncate font-medium">{skill.name}</span>
        {skill.fileCount > 0 && <span className="shrink-0 text-[11px] text-kb-fg-faint">{skill.fileCount} 个文件</span>}
        {!skill.enabled && <Badge tone="neutral">本次临时启用</Badge>}
      </CommandItem>
    );
  }

  return (
    <CommandDialog
      open
      title="选择本次任务使用的技能"
      onOpenChange={open => {
        if (!open) onClose();
      }}
      commandProps={{
        label: '搜索技能',
        shouldFilter: false,
        onKeyDownCapture: event => {
          if ((event.key === 'Enter' || event.key === 'Escape') && (composing.current || isImeComposing(event))) {
            event.preventDefault();
            event.stopPropagation();
          }
        },
      }}
      onEscapeKeyDown={event => {
        if (composing.current || isImeComposing(event)) event.preventDefault();
      }}
      onCloseAutoFocus={event => {
        if (onRestoreFocus) {
          event.preventDefault();
          onRestoreFocus();
        }
      }}
      footer={
        <>
          <span>
            已选 {selected.length} / {maxSkills} 个技能
          </span>
          <a href="/settings?section=agent" className="text-kb-primary hover:underline">
            管理技能
          </a>
          <Button size="sm" variant="primary" className="ml-auto h-6 px-2.5 text-xs" onClick={onClose}>
            完成
          </Button>
        </>
      }
    >
      <CommandInput
        aria-label="搜索技能"
        placeholder="搜索技能名称或简介…"
        value={query}
        onValueChange={setQuery}
        maxLength={120}
        onCompositionStart={() => {
          composing.current = true;
        }}
        onCompositionEnd={() => {
          composing.current = false;
        }}
      />
      <CommandList label="技能列表">
        {failed ? (
          <div role="alert" className="flex items-center justify-between gap-2 p-4 text-xs text-kb-danger">
            <span>未能读取技能列表，请重试。</span>
            <Button size="sm" variant="secondary" onClick={() => setReload(v => v + 1)}>
              重试
            </Button>
          </div>
        ) : loading ? (
          <p role="status" className="p-4 text-xs text-kb-fg-muted">
            正在读取技能…
          </p>
        ) : filtered.length === 0 ? (
          <CommandEmpty>{query.trim() ? '没有找到匹配的技能' : '暂无可用技能'}</CommandEmpty>
        ) : (
          <>
            {builtinItems.length > 0 && (
              <CommandGroup heading="内置技能">{builtinItems.map(renderSkillItem)}</CommandGroup>
            )}
            {userItems.length > 0 && <CommandGroup heading="我的技能">{userItems.map(renderSkillItem)}</CommandGroup>}
          </>
        )}
      </CommandList>
    </CommandDialog>
  );
}
