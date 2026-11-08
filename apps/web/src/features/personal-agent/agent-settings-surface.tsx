import { Dialog, DialogContent, DialogTitle } from '@dontskb/ui/kit/dialog';
import { type KeyboardEvent, type ReactNode, useRef } from 'react';
import { SettingsGroup } from '../settings/settings-layout';

export function AgentSettingsSurface({
  title,
  presentation = 'dialog',
  close,
  children,
  titleControl,
}: {
  title: string;
  presentation?: 'dialog' | 'page';
  close: () => void;
  children: ReactNode;
  titleControl?: ReactNode;
}) {
  const composing = useRef(false);
  const guard = (event: KeyboardEvent) => {
    if (
      (composing.current || event.nativeEvent.isComposing || event.keyCode === 229) &&
      (event.key === 'Enter' || event.key === 'Escape')
    ) {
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
      <section role="group" aria-label={title} className="min-w-0">
        <header className="mb-2 flex min-h-7 items-center justify-between gap-3">
          <h2 className="m-0 text-[12px] font-normal text-kb-fg-muted">{title}</h2>
          {titleControl}
        </header>
        <SettingsGroup>{content}</SettingsGroup>
      </section>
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
          if (composing.current || event.isComposing || event.keyCode === 229) event.preventDefault();
        }}
      >
        <DialogTitle>{title}</DialogTitle>
        {content}
      </DialogContent>
    </Dialog>
  );
}
