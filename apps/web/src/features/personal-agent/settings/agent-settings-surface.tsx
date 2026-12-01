import { type KeyboardEvent, type ReactNode, useRef } from 'react';
import { isImeComposing } from '@dontskb/editor/browser/ime';
import { SettingsGroup } from '../../settings/settings-layout';

export function AgentSettingsSurface({
  title,
  description,
  children,
  titleControl,
}: {
  title: string;
  description?: string | undefined;
  children: ReactNode;
  titleControl?: ReactNode | undefined;
}) {
  const composing = useRef(false);
  const guard = (event: KeyboardEvent) => {
    if ((composing.current || isImeComposing(event)) && (event.key === 'Enter' || event.key === 'Escape')) {
      event.preventDefault();
      event.stopPropagation();
    }
  };
  return (
    <SettingsGroup title={title} description={description} actions={titleControl}>
      <div
        onCompositionStartCapture={() => {
          composing.current = true;
        }}
        onCompositionEndCapture={() => {
          composing.current = false;
        }}
        onKeyDownCapture={guard}
      >
        {children}
      </div>
    </SettingsGroup>
  );
}
