import { createContext } from 'react';

export type AgentInsertMode = 'cursor' | 'append' | 'replace';

export interface AskAgentSelectionInput {
  text: string;
  from: number;
  to: number;
  prompt?: string | undefined;
  autoSend?: boolean | undefined;
}

export interface AskAgentAction {
  askAgent: (selection: AskAgentSelectionInput) => void;
  askAgentDiagram?: (blockId: string) => Promise<void>;
  insertIntoDocument?: ((markdown: string, mode: AgentInsertMode) => void | Promise<void>) | undefined;
  createPageFromAnswer?: ((markdown: string) => void | Promise<void>) | undefined;
}

export const AskAgentContext = createContext<AskAgentAction | null>(null);
