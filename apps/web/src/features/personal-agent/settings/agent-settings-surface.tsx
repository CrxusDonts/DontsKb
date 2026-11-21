import { Dialog, DialogContent, DialogTitle } from '@dontskb/ui/kit/dialog';
import { type KeyboardEvent, type ReactNode, useRef } from 'react';
import { isImeComposing } from '../../../ui/ime';
import { SettingsGroup } from '../../settings/settings-layout';

export function AgentSettingsSurface({
  title,
  description,
  presentation = 'dialog',
  close,
  children,
  titleControl,
}: {
  title: string;
  description?: string | undefined;
  presentation?: 'dialog' | 'page';
  close: () => void;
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
  const content = (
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
  );
  if (presentation === 'page')
    return (
      <SettingsGroup title={title} description={description} actions={titleControl}>
        {content}
      </SettingsGroup>
    );
  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open) close();
      }}
    >
      <DialogContent
        size="lg"
        aria-describedby={undefined}
        onEscapeKeyDown={event => {
          if (composing.current || isImeComposing(event)) event.preventDefault();
        }}
      >
        <DialogTitle>{title}</DialogTitle>
        {content}
      </DialogContent>
    </Dialog>
  );
}
