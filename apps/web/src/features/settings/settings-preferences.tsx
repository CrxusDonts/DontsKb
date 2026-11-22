import { Badge } from '@dontskb/ui/kit/badge';
import { Button } from '@dontskb/ui/kit/button';
import { cn } from '@dontskb/ui/kit/cn';
import { Segmented } from '@dontskb/ui/kit/segmented';
import { Check, Monitor, Moon, Sun, Type } from 'lucide-react';
import { type KeyboardEvent, useRef } from 'react';
import { useAccountPreferences } from '../../app/preference-context';
import { type ThemePreference, useThemePreference } from '../../app/theme';
import { getPlatform } from '../../platform/runtime';
import { useReadingFontPreference, useReadingWidthPreference } from '../workspace/reading-preference';
import { MobileUpdate } from './mobile-update';
import { SettingsGroup, SettingsRow } from './settings-layout';

const THEME_OPTIONS: ReadonlyArray<{
  value: ThemePreference;
  label: string;
  caption: string;
  icon: typeof Sun;
}> = [
  { value: 'light', label: '浅色', caption: '温润纸面', icon: Sun },
  { value: 'dark', label: '暗色', caption: '柔和夜读', icon: Moon },
  { value: 'system', label: '跟随系统', caption: '自动切换', icon: Monitor },
];

function ThemeThumbnail({ mode }: { mode: ThemePreference }) {
  if (mode === 'light') {
    return (
      <div
        aria-hidden="true"
        className="relative grid h-[74px] w-full grid-cols-[28%_1fr] overflow-hidden rounded-[9px] border border-solid border-stone-200 bg-[#fbfaf8] p-1.5"
      >
        <div className="flex flex-col gap-1 rounded-[5px] bg-[#f1efe9] p-1.5">
          <div className="h-1.5 w-4/5 rounded-full bg-stone-300" />
          <div className="h-1 w-3/5 rounded-full bg-stone-200" />
          <div className="h-1 w-4/5 rounded-full bg-stone-200" />
        </div>
        <div className="flex flex-col gap-1.5 px-2 py-1.5">
          <div className="h-2 w-1/2 rounded-full bg-stone-700/80" />
          <div className="h-1 w-full rounded-full bg-stone-300" />
          <div className="h-1 w-5/6 rounded-full bg-stone-300" />
          <div className="mt-auto h-1.5 w-1/3 rounded-full bg-emerald-700/60" />
        </div>
      </div>
    );
  }
  if (mode === 'dark') {
    return (
      <div
        aria-hidden="true"
        className="relative grid h-[74px] w-full grid-cols-[28%_1fr] overflow-hidden rounded-[9px] border border-solid border-stone-700 bg-[#232521] p-1.5"
      >
        <div className="flex flex-col gap-1 rounded-[5px] bg-[#2c2f2a] p-1.5">
          <div className="h-1.5 w-4/5 rounded-full bg-stone-500/80" />
          <div className="h-1 w-3/5 rounded-full bg-stone-600/80" />
          <div className="h-1 w-4/5 rounded-full bg-stone-600/80" />
        </div>
        <div className="flex flex-col gap-1.5 px-2 py-1.5">
          <div className="h-2 w-1/2 rounded-full bg-stone-200/85" />
          <div className="h-1 w-full rounded-full bg-stone-600" />
          <div className="h-1 w-5/6 rounded-full bg-stone-600" />
          <div className="mt-auto h-1.5 w-1/3 rounded-full bg-emerald-400/65" />
        </div>
      </div>
    );
  }
  return (
    <div
      aria-hidden="true"
      className="relative grid h-[74px] w-full grid-cols-2 overflow-hidden rounded-[9px] border border-solid border-kb-line"
    >
      <div className="flex flex-col gap-1.5 bg-[#fbfaf8] p-2.5">
        <div className="h-2 w-3/4 rounded-full bg-stone-700/80" />
        <div className="h-1 w-full rounded-full bg-stone-300" />
        <div className="mt-auto h-1.5 w-1/2 rounded-full bg-emerald-700/60" />
      </div>
      <div className="flex flex-col gap-1.5 border-0 border-l border-solid border-stone-400/30 bg-[#232521] p-2.5">
        <div className="h-2 w-3/4 rounded-full bg-stone-200/85" />
        <div className="h-1 w-full rounded-full bg-stone-600" />
        <div className="mt-auto h-1.5 w-1/2 rounded-full bg-emerald-400/65" />
      </div>
    </div>
  );
}

export function SettingsPreferences() {
  const [theme, setTheme] = useThemePreference();
  const [width, setWidth] = useReadingWidthPreference();
  const [font, setFont] = useReadingFontPreference();
  const account = useAccountPreferences();
  const disabled = account !== null && !account.ready;
  const radioRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const ThemeIcon = theme === 'light' ? Sun : theme === 'dark' ? Moon : Monitor;

  const handleThemeKeyDown = (index: number, event: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      nextIndex = (index + 1) % THEME_OPTIONS.length;
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      nextIndex = (index - 1 + THEME_OPTIONS.length) % THEME_OPTIONS.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = THEME_OPTIONS.length - 1;
    }
    if (nextIndex !== null) {
      event.preventDefault();
      const target = THEME_OPTIONS[nextIndex]!;
      setTheme(target.value);
      radioRefs.current[nextIndex]?.focus();
    }
  };

  return (
    <div>
      <fieldset disabled={disabled} aria-label="外观偏好" className="m-0 min-w-0 border-0 p-0 disabled:opacity-60">
        <SettingsGroup
          title="界面主题"
          icon={<ThemeIcon size={15} />}
          description="跟随系统时将按当前设备的深浅色外观自动切换。"
        >
          <div role="radiogroup" aria-label="主题" className="grid grid-cols-1 gap-3 p-4.5 @sm:grid-cols-3">
            {THEME_OPTIONS.map((option, index) => {
              const selected = theme === option.value;
              const Icon = option.icon;
              return (
                <button
                  key={option.value}
                  ref={element => {
                    radioRefs.current[index] = element;
                  }}
                  type="button"
                  role="radio"
                  aria-label={option.label}
                  aria-checked={selected}
                  tabIndex={selected ? 0 : -1}
                  disabled={disabled}
                  onClick={() => setTheme(option.value)}
                  onKeyDown={event => handleThemeKeyDown(index, event)}
                  className={cn(
                    'group flex min-h-11 cursor-pointer flex-col gap-2.5 rounded-[12px] border border-solid p-2.5 text-left transition-all outline-none',
                    'focus-visible:ring-[3px] focus-visible:ring-kb-ring disabled:cursor-not-allowed',
                    selected
                      ? 'border-kb-primary bg-kb-tint/45 shadow-[var(--shadow-sm)] ring-1 ring-kb-primary/30'
                      : 'border-kb-line bg-kb-surface hover:border-kb-control hover:bg-kb-subtle/50',
                  )}
                >
                  <ThemeThumbnail mode={option.value} />
                  <div className="flex items-center justify-between gap-2 px-0.5">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <Icon
                        size={14}
                        aria-hidden="true"
                        className={selected ? 'text-kb-primary' : 'text-kb-fg-muted'}
                      />
                      <span
                        className={cn('text-[13px]', selected ? 'font-semibold text-kb-fg' : 'font-medium text-kb-fg')}
                      >
                        {option.label}
                      </span>
                      <span className="text-[11px] text-kb-fg-faint" aria-hidden="true">
                        · {option.caption}
                      </span>
                    </div>
                    <span
                      aria-hidden="true"
                      className={cn(
                        'inline-flex size-4 shrink-0 items-center justify-center rounded-full border border-solid transition-colors',
                        selected
                          ? 'border-kb-primary bg-kb-primary text-kb-on-primary'
                          : 'border-kb-control bg-transparent',
                      )}
                    >
                      {selected && <Check size={10} strokeWidth={2.75} />}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </SettingsGroup>

        <SettingsGroup
          title="阅读与写作排版"
          icon={<Type size={15} />}
          description="定制文档编辑区与阅读视图中的字形质感与行宽比例。"
        >
          <SettingsRow
            label="正文字体"
            description="无衬线清晰利落；衬线适合长文沉浸阅读"
            control={
              <Segmented
                aria-label="正文字体"
                size="sm"
                value={font}
                onValueChange={setFont}
                options={[
                  { value: 'sans', label: '无衬线' },
                  { value: 'serif', label: '衬线' },
                ]}
              />
            }
          />
          <SettingsRow
            label="正文宽度"
            description="标准行宽控制每行字数；宽栏适合代码、表格与并排对比"
            control={
              <Segmented
                aria-label="正文宽度"
                size="sm"
                value={width}
                onValueChange={setWidth}
                options={[
                  { value: 'standard', label: '标准' },
                  { value: 'wide', label: '宽' },
                ]}
              />
            }
          />
          <div className="border-0 bg-kb-subtle/40 px-4.5 py-4" aria-label="排版效果预览">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11.5px] font-medium text-kb-fg-muted">实时阅读预览</span>
              <Badge tone="neutral">
                {font === 'serif' ? '衬线' : '无衬线'} · {width === 'wide' ? '宽栏阅读' : '标准宽度'}
              </Badge>
            </div>
            <div className="rounded-[12px] border border-solid border-kb-line bg-kb-surface p-4 shadow-[var(--shadow-sm)]">
              <div
                className={cn(
                  'mx-auto transition-[max-width] duration-150',
                  width === 'wide' ? 'max-w-full' : 'max-w-[440px]',
                  font === 'serif' ? 'font-[var(--font-reading-serif)]' : 'font-kb-ui',
                )}
              >
                <p className="m-0 text-[15px] font-semibold leading-6 text-kb-fg">安静地思考，清晰地记录</p>
                <p className="mt-1.5 mb-0 text-[13.5px] leading-7 text-kb-fg-muted text-pretty">
                  好的写作空间应当让注意力自然落在文字本身。切换上方的字体与栏宽，可以即时观察段落行距、字形对比度与视线扫读节奏的变化。
                </p>
              </div>
            </div>
          </div>
        </SettingsGroup>
      </fieldset>

      <div
        className={cn(
          'mb-4 flex flex-wrap items-center gap-2 rounded-[10px] border border-solid px-3.5 py-2 text-[12px] leading-relaxed',
          account?.error
            ? 'border-kb-danger/35 bg-kb-danger-tint/40 text-kb-danger'
            : 'border-kb-line bg-kb-surface text-kb-fg-muted',
        )}
        role={account?.error ? 'alert' : 'status'}
        aria-label="账号偏好保存状态"
      >
        <span
          aria-hidden="true"
          className={cn(
            'size-2 shrink-0 rounded-full',
            disabled
              ? 'bg-kb-fg-faint'
              : account?.error
                ? 'bg-kb-danger'
                : account?.status === 'saving'
                  ? 'animate-pulse bg-kb-warning'
                  : 'bg-kb-success',
          )}
        />
        <span>
          {disabled
            ? '正在读取账号偏好…'
            : account?.error
              ? '保存失败'
              : account?.status === 'saving'
                ? '保存中…'
                : '已保存'}
        </span>
        {account?.error && (
          <>
            <span>· {account.error}</span>
            <Button variant="ghost" size="sm" onClick={account.retry}>
              重试
            </Button>
          </>
        )}
      </div>
      {getPlatform().kind === 'mobile' && <MobileUpdate />}
    </div>
  );
}
