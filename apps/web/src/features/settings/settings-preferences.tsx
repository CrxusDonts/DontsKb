import { ArrowsOutLineHorizontalIcon, CheckIcon, MonitorIcon, MoonIcon, SunIcon } from '@phosphor-icons/react';
import { useAccountPreferences } from '../../app/preference-context';
import { useThemePreference } from '../../app/theme';
import { getPlatform } from '../../platform/runtime';
import { Button } from '../../ui/button';
import { useReadingFontPreference, useReadingWidthPreference } from '../workspace/reading-preference';
import { MobileUpdate } from './mobile-update';

export function SettingsPreferences() {
  const [theme, setTheme] = useThemePreference();
  const [width, setWidth] = useReadingWidthPreference();
  const [font, setFont] = useReadingFontPreference();
  const account = useAccountPreferences();
  const disabled = account !== null && !account.ready;
  return (
    <div className="settings-preferences">
      {getPlatform().kind === 'mobile' && <MobileUpdate />}
      <section className="settings-card" aria-labelledby="theme-heading">
        <div className="settings-card-heading">
          <h3 id="theme-heading">主题</h3>
          <p>选择工作区的外观，跟随系统会随设备自动切换。</p>
        </div>
        <div className="settings-theme-choices" role="group" aria-label="主题">
          {(
            [
              ['light', '浅色', SunIcon],
              ['dark', '深色', MoonIcon],
              ['system', '跟随系统', MonitorIcon],
            ] as const
          ).map(([value, label, Icon]) => (
            <Button
              key={value}
              variant="ghost"
              className="settings-theme-choice"
              aria-pressed={theme === value}
              disabled={disabled}
              onClick={() => setTheme(value)}
            >
              <span className={`settings-theme-preview settings-theme-preview-${value}`} aria-hidden="true">
                <span />
                <span />
                <span />
              </span>
              <span className="settings-choice-label">
                <Icon size={16} aria-hidden="true" />
                {label}
                {theme === value && <CheckIcon size={14} aria-hidden="true" />}
              </span>
            </Button>
          ))}
        </div>
      </section>
      <section className="settings-card settings-reading-card" aria-labelledby="reading-heading">
        <div className="settings-card-heading">
          <h3 id="reading-heading">阅读与写作</h3>
          <p>调整正文排版，让长文和图表各有合适的空间。</p>
        </div>
        <div className="settings-preference-row">
          <div>
            <h4>正文宽度</h4>
            <p>标准适合连续阅读，宽版适合图表。</p>
          </div>
          <div className="settings-segmented" role="group" aria-label="正文宽度">
            {(['standard', 'wide'] as const).map(value => (
              <Button
                key={value}
                variant="ghost"
                aria-pressed={width === value}
                disabled={disabled}
                onClick={() => setWidth(value)}
              >
                <ArrowsOutLineHorizontalIcon size={16} aria-hidden="true" />
                {value === 'standard' ? '标准' : '宽版'}
              </Button>
            ))}
          </div>
        </div>
        <div className="settings-preference-row">
          <div>
            <h4>正文字体</h4>
            <p>仅影响正文，界面字体保持清晰。</p>
          </div>
          <div className="settings-segmented" role="group" aria-label="正文字体">
            {(['sans', 'serif'] as const).map(value => (
              <Button
                key={value}
                variant="ghost"
                aria-pressed={font === value}
                disabled={disabled}
                onClick={() => setFont(value)}
              >
                {value === 'sans' ? '无衬线' : '衬线'}
              </Button>
            ))}
          </div>
        </div>
        <div
          className="settings-reading-preview"
          data-width={width}
          aria-label={`正文宽度预览：${width === 'standard' ? '标准' : '宽版'}`}
        >
          <div data-reading-font={font} aria-label="正文字体预览">
            <span className="settings-preview-caption">排版预览</span>
            <h4>让思考慢慢成形</h4>
            <p>让文字安静地展开，在自己的节奏里记录想法。把有价值的片段留下来，让下一次阅读带来新的发现。</p>
          </div>
        </div>
      </section>
      <div
        className="settings-preferences-status"
        role={account?.error ? 'alert' : 'status'}
        aria-label="账号偏好保存状态"
      >
        {!account?.error && <CheckIcon size={16} aria-hidden="true" />}
        <span>
          {account?.error ??
            (account?.status === 'loading'
              ? '正在读取账号偏好…'
              : account?.status === 'saving'
                ? '正在保存到账号…'
                : account
                  ? '偏好已保存到账号，登录其他设备后会同步。'
                  : '偏好已保存在此设备。')}
        </span>
        {account?.error && (
          <Button variant="ghost" size="sm" onClick={account.retry}>
            {account.ready ? '重试保存偏好' : '重新读取偏好'}
          </Button>
        )}
      </div>
    </div>
  );
}
