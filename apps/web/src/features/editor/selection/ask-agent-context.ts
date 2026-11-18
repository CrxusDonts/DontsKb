import { createContext } from 'react';

export interface AskAgentAction {
  askAgent: (selection: { text: string; from: number; to: number }) => void;
  askAgentDiagram?: (blockId: string) => Promise<void>;
}

export const AskAgentContext = createContext<AskAgentAction | null>(null);
