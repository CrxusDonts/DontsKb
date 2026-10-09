import type { components, paths } from '@dontskb/api-client';
export type AgentMode = components['schemas']['AgentInteractionDto']['mode'];
export type AgentContext = components['schemas']['AgentContextDto'];
export type AgentSnapshot = components['schemas']['AgentSnapshotDto'];
export type AgentConversation = components['schemas']['AgentConversationDto'];
export type AgentProposal = components['schemas']['AgentProposalDto'];
export type AgentEvent = components['schemas']['AgentEventDto'];
export type AgentSettings = paths['/api/v1/settings']['get']['responses'][200]['content']['application/json'];
