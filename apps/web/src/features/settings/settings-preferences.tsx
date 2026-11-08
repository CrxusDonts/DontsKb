import { Button } from '@dontskb/ui/kit/button';
import { Segmented } from '@dontskb/ui/kit/segmented';
import { Monitor, Moon, Sun } from 'lucide-react';
import { useAccountPreferences } from '../../app/preference-context';
import { useThemePreference } from '../../app/theme';
import { getPlatform } from '../../platform/runtime';
import { useReadingFontPreference, useReadingWidthPreference } from '../workspace/reading-preference';
import { MobileUpdate } from './mobile-update';
import { SettingsGroup, SettingsRow } from './settings-layout';

export function SettingsPreferences() {
  const [theme, setTheme] = useThemePreference();
  const [width, setWidth] = useReadingWidthPreference();
  const [font, setFont] = useReadingFontPreference();
  const account = useAccountPreferences();
  const disabled = account !== null && !account.ready;
  const ThemeIcon = theme === 'light' ? Sun : theme === 'dark' ? Moon : Monitor;
  return (
    <div>
      <fieldset disabled={disabled} aria-label="外观偏好" className="m-0 min-w-0 border-0 p-0 disabled:opacity-60">
        <SettingsGroup>
          <SettingsRow
            label="主题"
            description="跟随系统时按当前设备明暗"
            control={
              <div className="flex items-center gap-1.5">
                <ThemeIcon size={16} className="shrink-0 text-kb-fg-muted" aria-hidden="true" />
                <Segmented
                  aria-label="主题"
                  size="sm"
                  value={theme}
                  onValueChange={setTheme}
                  options={[
                    { value: 'light', label: '浅色' },
                    { value: 'dark', label: '暗色' },
                    { value: 'system', label: '跟随系统' },
                  ]}
                />
              </div>
            }
          />
          <SettingsRow
            label="正文字体"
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
        </SettingsGroup>
      </fieldset>
      <div
        className="mb-3.5 flex flex-wrap items-center gap-1 text-[12px] leading-relaxed text-kb-fg-muted"
        role={account?.error ? 'alert' : 'status'}
        aria-label="账号偏好保存状态"
      >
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
