import { isImeComposing } from '@dontskb/editor/browser/ime';
import { X } from 'lucide-react';
import { type ComponentProps, type ReactElement, type RefObject, useRef, useState } from 'react';
import { Button } from '../cuelark/button';
import { Dialog, DialogClose, DialogContent, DialogTitle, DialogTrigger } from '../cuelark/dialog';
import { AgentHistory } from './agent-history';

export function AgentHistoryDialog({
  trigger,
  history,
  open: controlledOpen,
  onOpenChange: controlledOnOpenChange,
  returnFocusRef,
}: {
  trigger?: ReactElement | undefined;
  history: ComponentProps<typeof AgentHistory>;
  open?: boolean | undefined;
  onOpenChange?: ((open: boolean) => void) | undefined;
  returnFocusRef?: RefObject<HTMLElement | null> | undefined;
}) {
  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlledOpen ?? internalOpen;
  const setOpen = (next: boolean) => {
    if (controlledOnOpenChange) controlledOnOpenChange(next);
    else setInternalOpen(next);
  };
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
      {trigger ? <DialogTrigger asChild>{trigger}</DialogTrigger> : null}
      <DialogContent
        aria-describedby={undefined}
        showClose={false}
        onCloseAutoFocus={event => {
          if (locating.current) {
            event.preventDefault();
            return;
          }
          if (returnFocusRef?.current) {
            event.preventDefault();
            returnFocusRef.current.focus();
          }
        }}
        onEscapeKeyDown={event => {
          if (isImeComposing(event)) event.preventDefault();
        }}
        className="flex h-[min(720px,calc(100dvh-2rem))] flex-col gap-2 overflow-hidden p-0 max-md:inset-0 max-md:h-dvh max-md:max-h-dvh max-md:w-full max-md:max-w-none max-md:translate-x-0 max-md:translate-y-0 max-md:rounded-none max-md:border-0"
      >
        <header className="flex shrink-0 items-center justify-between border-b-[0.5px] border-kb-hairline px-4 py-2.5 pt-[max(0.625rem,env(safe-area-inset-top))]">
          <DialogTitle>会话历史</DialogTitle>
          <DialogClose asChild>
            <Button size="icon" variant="ghost" aria-label="关闭会话历史">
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
