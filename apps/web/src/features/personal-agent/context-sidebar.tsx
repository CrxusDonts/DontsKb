import { Dialog } from '@dontskb/ui/dialog';
import { lazy, Suspense } from 'react';

const AgentCenter = lazy(() => import('./agent-center'));
/** Shares server conversations and snapshots with the main Agent page; never mounts the retired runtime. */
export function ContextAgentSidebar({
  document,
  capture,
  onClose,
  onOpenSettings,
  beforeConfirm,
}: {
  capture?: { id: string; title: string; revision: number } | undefined;
  document?: { id: string; title: string; revision: number } | undefined;
  onClose: () => void;
  onOpenSettings?: ((href: string) => void) | undefined;
  beforeConfirm?: ((id: string) => Promise<boolean>) | undefined;
}) {
  return (
    <Dialog
      open
      aria-label="情境 Agent"
      onOpenChange={open => {
        if (!open) onClose();
      }}
      className="personal-agent-context !fixed !inset-y-0 !right-0 !left-auto !m-0 !flex !h-dvh !max-h-dvh !w-screen !max-w-none !translate-x-0 !translate-y-0 !flex-col !rounded-none !p-0 sm:!w-[min(720px,90vw)]"
    >
      <Suspense fallback={<p className="p-5">正在读取 Agent…</p>}>
        <AgentCenter
          embedded
          onOpenSettings={onOpenSettings}
          currentDocument={document}
          currentCapture={capture}
          onClose={onClose}
          beforeConfirm={beforeConfirm}
        />
      </Suspense>
    </Dialog>
  );
}
