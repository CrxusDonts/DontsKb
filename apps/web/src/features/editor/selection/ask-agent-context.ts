import { createContext } from 'react';

export interface AskAgentAction {
  askAgent: (selection: { text: string; from: number; to: number }) => void;
}

export const AskAgentContext = createContext<AskAgentAction | null>(null);
