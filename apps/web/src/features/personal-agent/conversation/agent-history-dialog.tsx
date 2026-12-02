import { isImeComposing } from '@dontskb/editor/browser/ime';
import { Button } from '../cuelark/button';
import { Dialog, DialogClose, DialogContent, DialogTitle, DialogTrigger } from '../cuelark/dialog';
import { X } from 'lucide-react';
import { type ComponentProps, type ReactElement, useRef, useState } from 'react';
import { AgentHistory } from './agent-history';

export function AgentHistoryDialog({
  trigger,
  history,
}: {
  trigger: ReactElement;
  history: ComponentProps<typeof AgentHistory>;
}) {
  const [open, setOpen] = useState(false);
  const locating = useRef(false);
  const { onSelect, onCreate, onLocate, onSchedules } = history;

  return (
    <Dialog
      open={open}
      onOpenChange={next => {
        if (next) locating.current = false;
        setOpen(next);
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent
        aria-describedby={undefined}
        showClose={false}
        onCloseAutoFocus={event => {
          if (locating.current) event.preventDefault();
        }}
        onEscapeKeyDown={event => {
          if (isImeComposing(event)) event.preventDefault();
        }}
        className="flex h-[min(720px,calc(100dvh-2rem))] flex-col gap-2 overflow-hidden bg-kb-paper p-0 max-md:inset-0 max-md:h-dvh max-md:max-h-dvh max-md:w-full max-md:max-w-none max-md:translate-x-0 max-md:translate-y-0 max-md:rounded-none max-md:border-0"
      >
        <header className="flex shrink-0 items-center justify-between border-b border-kb-line/70 px-4 pt-[env(safe-area-inset-top)]">
          <DialogTitle>会话历史</DialogTitle>
          <DialogClose asChild>
            <Button size="icon" variant="ghost" aria-label="关闭会话历史" className="min-h-11 min-w-11">
              <X aria-hidden />
            </Button>
          </DialogClose>
        </header>
        <AgentHistory
          {...history}
          fullHistory
          onSelect={id => {
            setOpen(false);
            onSelect(id);
          }}
          onCreate={() => {
            setOpen(false);
            onCreate();
          }}
          onSchedules={
            onSchedules &&
            (() => {
              setOpen(false);
              onSchedules();
            })
          }
          onLocate={
            onLocate &&
            ((id, target) => {
              locating.current = true;
              setOpen(false);
              onLocate(id, target);
            })
          }
        />
      </DialogContent>
    </Dialog>
  );
}
