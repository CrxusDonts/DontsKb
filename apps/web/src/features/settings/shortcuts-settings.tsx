import { KeyboardShortcutsContent } from '../../ui/keyboard-shortcuts';
import { SettingsGroup } from './settings-layout';

export function ShortcutsSettings() {
  return (
    <KeyboardShortcutsContent
      renderGroup={({ title, children }) => (
        <SettingsGroup key={title} title={title}>
          {children}
        </SettingsGroup>
      )}
    />
  );
}
