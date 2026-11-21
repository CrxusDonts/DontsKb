import type { BackendComponents } from '@dontskb/api-client';

export type AgentDocumentWorkflow = BackendComponents['schemas']['AgentDocumentWorkflowInput'];

export interface AgentSelection {
  id: string;
  text: string;
  from?: number;
  to?: number;
  prompt?: string | undefined;
  autoSend?: boolean | undefined;
  workflow?: AgentDocumentWorkflow;
}
