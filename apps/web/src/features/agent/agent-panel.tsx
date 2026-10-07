import { AgentChatShell } from './agent-chat-shell';
import type { AgentPanelProps } from './agent-panel-props';
import { useAgentPanelController } from './use-agent-panel-controller';

export type { AgentPanelProps } from './agent-panel-props';
export { attachSelectionToAgent } from './agent-provider';
export function AgentPanel(props: AgentPanelProps) {
  return <AgentChatShell controller={useAgentPanelController(props)} />;
}
