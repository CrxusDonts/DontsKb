import { Badge } from '@dontskb/ui/kit/badge';
import { Button } from '@dontskb/ui/kit/button';
import { cn } from '@dontskb/ui/kit/cn';
import { Segmented } from '@dontskb/ui/kit/segmented';
import { Spinner } from '@dontskb/ui/kit/spinner';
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
  { value: 'light', label: '浅色', caption: '清透暖白', icon: Sun },
  { value: 'dark', label: '暗色', caption: '静谧深空', icon: Moon },
  { value: 'system', label: '跟随系统', caption: '自动切换', icon: Monitor },
];

function ThemeThumbnail({ mode }: { mode: ThemePreference }) {
  if (mode === 'light') {
    return (
      <div
        aria-hidden="true"
        className="relative grid h-12 w-full grid-cols-[28%_1fr] overflow-hidden rounded-kb-ribbon border-[0.5px] border-solid border-black/10 p-1 sm:h-[74px] sm:p-1.5"
        style={{
          background:
            'radial-gradient(90% 70% at 88% 0%, rgba(242, 201, 122, 0.38) 0%, transparent 65%), linear-gradient(180deg, #dce5eb 0%, #f6f6f4 48%)',
        }}
      >
        <div className="flex flex-col gap-1 rounded-[5px] border-[0.5px] border-white/80 bg-white/75 p-1 sm:p-1.5">
          <div className="h-1.5 w-4/5 rounded-full bg-[#B4791F]/55" />
          <div className="h-1 w-3/5 rounded-full bg-[#D8D7D2]" />
          <div className="h-1 w-4/5 rounded-full bg-[#ECECE9]" />
        </div>
        <div className="flex flex-col gap-1 px-1.5 py-1 sm:gap-1.5 sm:px-2 sm:py-1.5">
          <div className="h-2 w-1/2 rounded-full bg-[#111113]/85" />
          <div className="h-1 w-full rounded-full bg-[#D8D7D2]" />
          <div className="h-1 w-5/6 rounded-full bg-[#ECECE9]" />
          <div className="mt-auto h-1.5 w-1/3 rounded-full bg-[#F2C97A]" />
        </div>
      </div>
    );
  }
  if (mode === 'dark') {
    return (
      <div
        aria-hidden="true"
        className="relative grid h-12 w-full grid-cols-[28%_1fr] overflow-hidden rounded-kb-ribbon border-[0.5px] border-solid border-white/12 p-1 sm:h-[74px] sm:p-1.5"
        style={{
          background:
            'radial-gradient(90% 70% at 88% 0%, rgba(243, 203, 132, 0.22) 0%, transparent 65%), linear-gradient(180deg, #141a20 0%, #0b0b0d 50%)',
        }}
      >
        <div className="flex flex-col gap-1 rounded-[5px] border-[0.5px] border-white/12 bg-[#2C2C30]/75 p-1 sm:p-1.5">
          <div className="h-1.5 w-4/5 rounded-full bg-[#E9B45C]/65" />
          <div className="h-1 w-3/5 rounded-full bg-[#3A3A40]" />
          <div className="h-1 w-4/5 rounded-full bg-[#2A2A2E]" />
        </div>
        <div className="flex flex-col gap-1 px-1.5 py-1 sm:gap-1.5 sm:px-2 sm:py-1.5">
          <div className="h-2 w-1/2 rounded-full bg-[#F5F5F7]/85" />
          <div className="h-1 w-full rounded-full bg-[#3A3A40]" />
          <div className="h-1 w-5/6 rounded-full bg-[#2A2A2E]" />
          <div className="mt-auto h-1.5 w-1/3 rounded-full bg-[#F3CB84]" />
        </div>
      </div>
    );
  }
  return (
    <div
      aria-hidden="true"
      className="relative grid h-12 w-full grid-cols-2 overflow-hidden rounded-kb-ribbon border-[0.5px] border-solid border-kb-hairline sm:h-[74px]"
    >
      <div
        className="flex flex-col gap-1 p-1.5 sm:gap-1.5 sm:p-2.5"
        style={{ background: 'linear-gradient(180deg, #dce5eb 0%, #f6f6f4 55%)' }}
      >
        <div className="h-2 w-3/4 rounded-full bg-[#111113]/85" />
        <div className="h-1 w-full rounded-full bg-[#D8D7D2]" />
        <div className="mt-auto h-1.5 w-1/2 rounded-full bg-[#F2C97A]" />
      </div>
      <div
        className="flex flex-col gap-1 border-0 border-l-[0.5px] border-solid border-white/12 p-1.5 sm:gap-1.5 sm:p-2.5"
        style={{ background: 'linear-gradient(180deg, #141a20 0%, #0b0b0d 55%)' }}
      >
        <div className="h-2 w-3/4 rounded-full bg-[#F5F5F7]/85" />
        <div className="h-1 w-full rounded-full bg-[#3A3A40]" />
        <div className="mt-auto h-1.5 w-1/2 rounded-full bg-[#F3CB84]" />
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
          <div role="radiogroup" aria-label="主题" className="grid grid-cols-3 gap-2 p-3 sm:gap-3 sm:p-4.5">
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
                    'group flex min-h-11 min-w-0 cursor-pointer flex-col gap-1.5 rounded-kb-tile border-0 p-2 text-left transition-all outline-none sm:gap-2.5 sm:p-2.5',
                    'focus-visible:ring-[3px] focus-visible:ring-kb-ring disabled:cursor-not-allowed',
                    selected ? 'bg-kb-well ring-2 ring-kb-amber' : 'bg-kb-well/40 hover:bg-kb-well/70',
                  )}
                >
                  <ThemeThumbnail mode={option.value} />
                  <div className="flex items-center justify-between gap-1 px-0.5 sm:gap-2">
                    <div className="flex min-w-0 items-center gap-1 sm:gap-1.5">
                      <Icon
                        size={13}
                        aria-hidden="true"
                        className={cn('shrink-0', selected ? 'text-kb-amber' : 'text-kb-ink-2')}
                      />
                      <span
                        className={cn(
                          'truncate text-[12px] sm:text-[13px]',
                          selected ? 'font-semibold text-kb-ink' : 'font-medium text-kb-ink',
                        )}
                      >
                        {option.label}
                      </span>
                      <span className="hidden text-[11px] text-kb-ink-3 sm:inline" aria-hidden="true">
                        · {option.caption}
                      </span>
                    </div>
                    <span
                      aria-hidden="true"
                      className={cn(
                        'inline-flex size-3.5 shrink-0 items-center justify-center rounded-full border border-solid transition-colors sm:size-4',
                        selected ? 'border-kb-amber bg-kb-amber text-kb-on-solid' : 'border-kb-hairline bg-transparent',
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
          <div className="border-0 bg-kb-well/35 px-[18px] py-4" aria-label="排版效果预览">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[12px] font-medium text-kb-ink-2">实时阅读预览</span>
              <Badge tone="neutral">
                {font === 'serif' ? '衬线' : '无衬线'} · {width === 'wide' ? '宽栏阅读' : '标准宽度'}
              </Badge>
            </div>
            <div className="kb-reading-sheet rounded-kb-tile p-4">
              <div
                className={cn(
                  'mx-auto transition-[max-width] duration-150',
                  width === 'wide' ? 'max-w-full' : 'max-w-[440px]',
                  font === 'serif' ? 'font-kb-serif' : 'font-kb-ui',
                )}
              >
                <p className="m-0 text-[15px] font-semibold leading-6 text-kb-ink">安静地思考，清晰地记录</p>
                <p className="mt-1.5 mb-0 text-[13.5px] leading-7 text-kb-ink-2 text-pretty">
                  好的写作空间应当让注意力自然落在文字本身。切换上方的字体与栏宽，可以即时观察段落行距、字形对比度与视线扫读节奏的变化。
                </p>
              </div>
            </div>
          </div>
        </SettingsGroup>
      </fieldset>

      {disabled ? (
        <div
          role="status"
          aria-label="账号偏好保存状态"
          className="mb-4 flex items-center gap-2 px-1 text-xs text-kb-fg-faint"
        >
          <Spinner />
          <span>正在读取账号偏好…</span>
        </div>
      ) : account?.error ? (
        <div
          className="mb-4 flex flex-wrap items-center gap-2 rounded-kb-tile border-[0.5px] border-solid border-kb-danger/25 bg-kb-danger-tint px-4 py-2.5 text-[12px] leading-relaxed text-kb-danger"
          role="alert"
          aria-label="账号偏好保存状态"
        >
          <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-kb-danger" />
          <span>保存失败</span>
          <span>· {account.error}</span>
          <Button variant="ghost" size="sm" onClick={account.retry}>
            重试
          </Button>
        </div>
      ) : account?.status === 'saving' ? (
        <div
          role="status"
          aria-label="账号偏好保存状态"
          className="mb-4 flex items-center gap-2 px-1 text-xs text-kb-fg-faint"
        >
          <Spinner />
          <span>保存中…</span>
        </div>
      ) : (
        <div role="status" aria-label="账号偏好保存状态" className="sr-only">
          已保存
        </div>
      )}
      {getPlatform().kind === 'mobile' && <MobileUpdate />}
    </div>
  );
}
