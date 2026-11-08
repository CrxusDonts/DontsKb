import { Sheet, SheetContent, SheetTitle } from '@dontskb/ui/kit/sheet';
import { AgentPanel } from './agent-panel';

/** Compatibility entry for capture details until their Agent entry moves to the shell. */
export function ContextAgentSidebar({
  embedded = false,
  document,
  capture,
  onClose,
  beforeConfirm,
}: {
  embedded?: boolean;
  document?: { id: string; title: string; revision: number } | undefined;
  capture?: { id: string; title: string; revision: number } | undefined;
  onClose: () => void;
  onOpenSettings?: ((href: string) => void) | undefined;
  beforeConfirm?: ((id: string) => Promise<boolean>) | undefined;
}) {
  const content = (
    <AgentPanel currentDocument={document} currentCapture={capture} onClose={onClose} beforeConfirm={beforeConfirm} />
  );
  if (embedded) return content;
  return (
    <Sheet
      open
      onOpenChange={open => {
        if (!open) onClose();
      }}
    >
      <SheetContent
        side="right"
        className="w-[min(92vw,340px)] gap-0 p-0 [&>[data-slot=sheet-close]]:hidden"
        aria-describedby={undefined}
        onEscapeKeyDown={e => {
          if (e.isComposing || e.keyCode === 229) e.preventDefault();
        }}
      >
        <SheetTitle className="sr-only">情境 Agent</SheetTitle>
        {content}
      </SheetContent>
    </Sheet>
  );
}
