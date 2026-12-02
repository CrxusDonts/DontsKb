import { isImeComposing } from '@dontskb/editor/browser/ime';
import { Button, IconButton } from '@dontskb/ui/kit/button';
import { Sheet, SheetContent, SheetTitle } from '@dontskb/ui/kit/sheet';
import { Tooltip, TooltipProvider } from '@dontskb/ui/kit/tooltip';
import { useNavigate } from '@tanstack/react-router';
import { ChevronDown, Maximize2, Plus, X } from 'lucide-react';
import { lazy, type ReactNode, Suspense } from 'react';
import type { AgentConversationProps } from './conversation/agent-conversation';
import { AgentHistoryDialog } from './conversation/agent-history-dialog';
import { AgentRenameDialog } from './conversation/agent-rename-dialog';
import { AgentRouteLoading } from './conversation/agent-route-loading';
import { usePersonalAgent } from './runtime/use-personal-agent';

const AgentConversation = lazy(() =>
  import('./conversation/agent-conversation').then(module => ({ default: module.AgentConversation })),
);

export function AgentPanel({
  onClose,
  onOpenFullPage,
  headerAccessory,
  ...props
}: Omit<AgentConversationProps, 'agent'> & {
  onClose: () => void;
  onOpenFullPage?: ((href: string) => void) | undefined;
  headerAccessory?: ReactNode | undefined;
}) {
  const captureSelectionContext = props.currentCapture
    ? `capture:${props.currentCapture.id}`
    : props.currentCaptures?.length
      ? `captures:${props.currentCaptures
          .map(item => item.id)
          .sort()
          .join(',')}`
      : undefined;
  const agent = usePersonalAgent(undefined, undefined, captureSelectionContext);
  const conversation = agent.conversation;
  const title = conversation?.title ?? 'Agent';
  const navigate = useNavigate();
  const fullPageSearch: { c?: string; captureId?: string; docId?: string; view?: 'new' } = agent.conversationId
    ? { c: agent.conversationId }
    : props.currentCapture
      ? { captureId: props.currentCapture.id }
      : props.currentDocument
        ? { docId: props.currentDocument.id }
        : { view: 'new' };
  return (
    <TooltipProvider>
      <section
        aria-label="Agent 面板"
        data-agent-panel
        className="flex h-full min-h-0 w-full flex-1 flex-col overflow-hidden bg-kb-panel text-kb-fg"
      >
        <header className="flex h-[44px] shrink-0 items-center gap-0.5 border-b border-kb-line/70 bg-kb-panel px-2.5">
          <div className="flex min-w-0 flex-1 items-center">
            <AgentHistoryDialog
              trigger={
                <Button
                  aria-label={`${title}，会话历史`}
                  variant="ghost"
                  className="h-7 min-w-0 shrink justify-start gap-1 rounded-kb-menu-item px-2 text-[13px] font-medium text-kb-fg hover:bg-kb-hover pointer-coarse:min-h-11"
                >
                  <span className="truncate">{title}</span>
                  <ChevronDown className="size-3.5 shrink-0 text-kb-fg-muted" aria-hidden />
                </Button>
              }
              history={{
                conversations: agent.list.data ?? [],
                selectedId: agent.conversationId,
                onSelect: agent.select,
                onCreate: () => agent.select(null),
                onSchedules: () => void navigate({ to: '/agent', search: { view: 'schedules' } }),
                busy: agent.busy,
                loading: agent.list.isPending,
                error: agent.list.isError,
                retry: () => void agent.list.refetch(),
              }}
            />
            {conversation && (
              <AgentRenameDialog
                key={JSON.stringify([agent.approvalScope, conversation.id])}
                title={title}
                onSave={newTitle => agent.renameConversation(conversation.id, newTitle)}
              />
            )}
          </div>
          {headerAccessory}
          <Tooltip content="新对话">
            <IconButton
              size="sm"
              label="新对话"
              icon={<Plus aria-hidden />}
              disabled={agent.busy}
              onClick={() => agent.select(null)}
            />
          </Tooltip>
          <Tooltip content="展开为完整页">
            <IconButton
              size="sm"
              label="展开为完整页"
              icon={<Maximize2 aria-hidden />}
              onClick={() => {
                if (onOpenFullPage) {
                  const query = new URLSearchParams(
                    Object.entries(fullPageSearch).filter((entry): entry is [string, string] => Boolean(entry[1])),
                  ).toString();
                  onOpenFullPage('/agent' + (query ? '?' + query : ''));
                  return;
                }
                onClose();
                void navigate({ to: '/agent', search: fullPageSearch });
              }}
            />
          </Tooltip>
          <Tooltip content="关闭 Agent" shortcut="⌘J">
            <IconButton size="sm" label="关闭 Agent" icon={<X aria-hidden />} onClick={onClose} />
          </Tooltip>
        </header>
        <Suspense fallback={<AgentRouteLoading />}>
          <AgentConversation agent={agent} {...props} embeddedReview />
        </Suspense>
      </section>
    </TooltipProvider>
  );
}

export function ContextAgentSidebar({
  embedded = false,
  document,
  capture,
  captures,
  onClose,
  onOpenFullPage,
  beforeConfirm,
  onInsertToDocument,
  onCreatePageFromAnswer,
  hasActiveSelection,
}: {
  embedded?: boolean;
  document?: { id: string; title: string; revision: number } | undefined;
  capture?: { id: string; title: string; revision: number } | undefined;
  captures?: { id: string; title: string; revision: number }[] | undefined;
  onClose: () => void;
  onOpenFullPage?: ((href: string) => void) | undefined;
  beforeConfirm?: ((id: string) => Promise<boolean>) | undefined;
  onInsertToDocument?: AgentConversationProps['onInsertToDocument'];
  onCreatePageFromAnswer?: AgentConversationProps['onCreatePageFromAnswer'];
  hasActiveSelection?: boolean | undefined;
}) {
  const panelKey =
    capture?.id ??
    (captures?.length
      ? captures
          .map(item => item.id)
          .sort()
          .join(',')
      : undefined);
  const content = (
    <AgentPanel
      key={panelKey}
      currentDocument={document}
      currentCapture={capture}
      currentCaptures={captures}
      onClose={onClose}
      onOpenFullPage={onOpenFullPage}
      beforeConfirm={beforeConfirm}
      onInsertToDocument={onInsertToDocument}
      onCreatePageFromAnswer={onCreatePageFromAnswer}
      hasActiveSelection={hasActiveSelection}
    />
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
          if (isImeComposing(e)) e.preventDefault();
        }}
      >
        <SheetTitle className="sr-only">情境 Agent</SheetTitle>
        {content}
      </SheetContent>
    </Sheet>
  );
}
