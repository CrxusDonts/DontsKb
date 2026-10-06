import type { ComponentProps } from 'react';
import { AgentPanel } from '../agent/agent-panel';
import { ContextPanel } from './context-panel';
import { useWorkspaceLiveContent } from './workspace-live-content';

export function WorkspaceAgentPanel(props: ComponentProps<typeof AgentPanel>) {
  const live = useWorkspaceLiveContent(props.currentDocumentId);
  return <AgentPanel {...props} documentContent={live ? live.documentContent : props.documentContent} />;
}
export function WorkspaceContextPanel(props: ComponentProps<typeof ContextPanel>) {
  const live = useWorkspaceLiveContent(props.documentId);
  return (
    <ContextPanel
      {...props}
      backlinks={live ? live.backlinks : props.backlinks}
      referenceTargets={live ? live.referenceTargets : props.referenceTargets}
      content={live ? live.documentContent : props.content}
      history={live ? live.history : props.history}
    />
  );
}
export function WorkspacePageAction({
  documentId,
  fallback,
}: {
  documentId?: string | undefined;
  fallback: ComponentProps<typeof ContextPanel>['history'];
}) {
  const live = useWorkspaceLiveContent(documentId);
  return live ? live.currentPageAction : fallback;
}
