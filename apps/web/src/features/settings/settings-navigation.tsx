import { isImeComposing } from '../../ui/ime';
import { Button } from '@dontskb/ui/kit/button';
import { cn } from '@dontskb/ui/kit/cn';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dontskb/ui/kit/select';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { settingsCategories, type SettingsSection } from './settings-categories';

export type { SettingsSection } from './settings-categories';
const navigationCategories = settingsCategories.filter(category => category.slug !== 'trash');
export const settingsSections = navigationCategories.map(category => category.label);

export function SettingsNavigation({
  value,
  onChange,
}: {
  value: SettingsSection;
  onChange: (value: SettingsSection) => void;
}) {
  const [query] = useState(() => globalThis.matchMedia?.('(max-width: 840px)'));
  const [compact, setCompact] = useState(query?.matches ?? false);
  const composing = useRef(false);
  useEffect(() => {
    const update = () => setCompact(query?.matches ?? false);
    query?.addEventListener('change', update);
    return () => query?.removeEventListener('change', update);
  }, [query]);
  const categories = navigationCategories;
  const guardCompositionKey = (event: KeyboardEvent) => {
    if ((composing.current || isImeComposing(event)) && (event.key === 'Escape' || event.key === 'Enter')) {
      event.preventDefault();
      event.stopPropagation();
    }
  };
  if (compact)
    return (
      <div className="px-5 pt-4 pb-0">
        <Select
          value={value}
          onValueChange={next => {
            const category = categories.find(category => category.label === next);
            if (category) onChange(category.label);
          }}
        >
          <SelectTrigger
            aria-label="设置分类"
            className="w-full"
            onCompositionStart={() => {
              composing.current = true;
            }}
            onCompositionEnd={() => {
              composing.current = false;
            }}
            onKeyDownCapture={guardCompositionKey}
          >
            <SelectValue>{value}</SelectValue>
          </SelectTrigger>
          <SelectContent
            onCompositionStart={() => {
              composing.current = true;
            }}
            onCompositionEnd={() => {
              composing.current = false;
            }}
            onKeyDownCapture={guardCompositionKey}
            onEscapeKeyDown={event => {
              if (composing.current || isImeComposing(event)) event.preventDefault();
            }}
          >
            {categories.map(({ slug, label, icon: Icon }) => (
              <SelectItem key={slug} value={label}>
                <Icon size={16} aria-hidden="true" />
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    );
  return (
    <nav
      aria-label="设置分类"
      className="box-border flex w-[190px] shrink-0 flex-col gap-0.5 overflow-y-auto border-0 border-r border-solid border-kb-line px-2.5 py-4.5"
    >
      {categories.map(({ slug, label, icon: Icon }) => (
        <Button
          key={slug}
          variant="ghost"
          aria-current={value === label ? 'page' : undefined}
          className={cn(
            'h-8 w-full justify-start gap-2 rounded-[9px] px-2.5 font-normal text-kb-fg-muted',
            value === label && 'bg-kb-tint font-medium text-kb-tint-fg hover:bg-kb-tint',
          )}
          onClick={() => onChange(label)}
        >
          <Icon size={16} aria-hidden="true" />
          {label}
        </Button>
      ))}
    </nav>
  );
}
