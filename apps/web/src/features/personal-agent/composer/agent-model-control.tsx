import { cn } from '@dontskb/ui/kit/cn';
import { Button } from '@dontskb/ui/kit/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@dontskb/ui/kit/dropdown-menu';
import { Skeleton } from '@dontskb/ui/kit/skeleton';
import { Check, ChevronDown, LoaderCircle, RotateCw } from 'lucide-react';
import { useId } from 'react';
import type { AgentModelProvider, ModelProfile } from '../../settings/model-profiles-api';

interface ModelGroup {
  id: string;
  name: string;
  models: { id: string; name: string; detail?: string | undefined }[];
}

const compareNames = new Intl.Collator('zh-CN', { numeric: true }).compare;

export function groupModelChoices(profiles: ModelProfile[], providers: AgentModelProvider[]): ModelGroup[] {
  const byProvider = new Map<string, ModelProfile[]>();
  for (const profile of profiles) {
    if (!profile.enabled || profile.archived) continue;
    const members = byProvider.get(profile.providerId);
    if (members) members.push(profile);
    else byProvider.set(profile.providerId, [profile]);
  }
  const groups: ModelGroup[] = [];
  for (const [id, members] of byProvider) {
    const provider = providers.find(p => p.id === id);
    let name = provider?.name ?? '未知服务商';
    if (provider && providers.some(p => p.id !== id && byProvider.has(p.id) && p.name === name)) {
      const sameAddress = providers.some(
        p => p.id !== id && byProvider.has(p.id) && p.name === name && p.baseUrl === provider.baseUrl,
      );
      name += ' · ' + (sameAddress ? id.slice(0, 8) : provider.baseUrl.replace(/^https?:\/\//, ''));
    }
    const models = members.map(model => {
      const others = members.filter(other => other.id !== model.id && other.name === model.name);
      let detail: string | undefined;
      if (others.length) {
        detail = others.some(other => other.modelName === model.modelName) ? model.id.slice(0, 8) : model.modelName;
      }
      return { id: model.id, name: model.name, detail };
    });
    models.sort(
      (a, b) =>
        compareNames(a.name, b.name) || compareNames(a.detail ?? '', b.detail ?? '') || a.id.localeCompare(b.id),
    );
    groups.push({ id, name, models });
  }
  return groups.sort((a, b) => compareNames(a.name, b.name) || a.id.localeCompare(b.id));
}

export interface AgentModelChoice {
  label: string;
  groups: ModelGroup[];
  selectedId?: string | undefined;
  onChoose: (id: string) => Promise<unknown>;
  pending: boolean;
  loading?: boolean | undefined;
  error?: string | null | undefined;
  unresolved?: boolean | undefined;
  onRetry?: (() => Promise<unknown>) | undefined;
}

export function AgentModelControl({
  choice,
  disabled,
  align = 'end',
  compact = false,
}: {
  choice: AgentModelChoice;
  disabled: boolean;
  align?: 'start' | 'end';
  compact?: boolean;
}) {
  const labelId = useId();
  const errorId = useId();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          aria-label="选择会话模型"
          title={choice.label}
          aria-busy={choice.pending || undefined}
          aria-describedby={choice.error && !choice.pending ? `${labelId} ${errorId}` : labelId}
          disabled={choice.loading || disabled}
          className="h-7 min-w-0 max-w-full shrink gap-1.5 rounded-full border-0 bg-kb-subtle/80 px-2.5 text-xs font-normal text-kb-fg-muted hover:bg-kb-subtle hover:text-kb-fg"
        >
          {choice.loading ? (
            <>
              <Skeleton className="h-3.5 w-16 rounded-full" />
              <span id={labelId} className="sr-only">
                {choice.label}
              </span>
            </>
          ) : (
            <>
              {choice.pending && (
                <LoaderCircle aria-hidden className="size-3.5 animate-spin motion-reduce:animate-none" />
              )}
              <span
                id={labelId}
                className={cn('max-w-[min(36vw,10.5rem)] truncate', compact && '@max-[420px]:max-w-14')}
              >
                {choice.label}
              </span>
            </>
          )}
          {!!choice.error && !choice.pending && (
            <span id={errorId} role="alert" className="shrink-0 text-xs text-kb-warning">
              切换失败
            </span>
          )}
          {!choice.pending && !choice.loading && <ChevronDown aria-hidden className="size-3 shrink-0 opacity-70" />}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align={align}
        className="w-64 max-w-[calc(100vw-1.5rem)]"
        onFocusCapture={event => {
          if (event.target !== event.currentTarget) return;
          const selected = event.currentTarget.querySelector<HTMLElement>('[aria-current="true"]:not([data-disabled])');
          if (selected) {
            event.preventDefault();
            selected.focus();
          }
        }}
      >
        {choice.error && (
          <DropdownMenuLabel className="max-w-64 whitespace-normal text-xs font-normal text-kb-fg-muted">
            {choice.error}
          </DropdownMenuLabel>
        )}
        {choice.unresolved && choice.onRetry && (
          <>
            <DropdownMenuItem onSelect={() => void choice.onRetry?.()}>
              <RotateCw aria-hidden />
              重试切换
            </DropdownMenuItem>
            <DropdownMenuSeparator />
          </>
        )}
        {choice.groups.map((group, index) => (
          <div key={group.id} role="group" aria-label={group.name}>
            {index > 0 && <DropdownMenuSeparator />}
            <DropdownMenuLabel className="truncate" title={group.name}>
              {group.name}
            </DropdownMenuLabel>
            {group.models.map(model => (
              <DropdownMenuItem
                key={model.id}
                aria-current={model.id === choice.selectedId ? true : undefined}
                textValue={model.name}
                disabled={choice.unresolved}
                onSelect={() => void choice.onChoose(model.id)}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate" title={model.name}>
                    {model.name}
                  </span>
                  {model.detail && (
                    <span className="block truncate text-xs text-kb-fg-muted" title={model.detail}>
                      {model.detail}
                    </span>
                  )}
                </span>
                {model.id === choice.selectedId && <Check aria-label="当前模型" />}
              </DropdownMenuItem>
            ))}
          </div>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
