import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
export class AgentSelectionRangeDto {
  @ApiProperty({ type: String }) declare blockId: string;
  @ApiProperty({ type: Number }) declare from: number;
  @ApiProperty({ type: Number }) declare to: number;
  @ApiProperty({ type: String }) declare selectedText: string;
}
export class AgentInteractionDto {
  @ApiProperty({ type: String, enum: ['auto', 'ask', 'edit', 'research'] }) declare mode:
    | 'auto'
    | 'ask'
    | 'edit'
    | 'research';
  @ApiPropertyOptional({
    type: String,
    description: 'Why automatic interaction cannot prepare edits; answering remains available.',
  })
  declare editUnavailableReason?: string;
  @ApiPropertyOptional({ type: String }) declare documentId?: string;
  @ApiPropertyOptional({ type: Number }) declare baseRevision?: number;
  @ApiPropertyOptional({ type: [AgentSelectionRangeDto] }) declare selectionRanges?: AgentSelectionRangeDto[];
}
export class AgentQuestionOptionDto {
  @ApiProperty({ type: String }) declare id: string;
  @ApiProperty({ type: String }) declare label: string;
}
export class AgentQuestionDto {
  @ApiProperty({ type: String }) declare id: string;
  @ApiProperty({ type: String }) declare prompt: string;
  @ApiPropertyOptional({ type: [AgentQuestionOptionDto] }) declare options?: AgentQuestionOptionDto[];
}
export class AgentContextDto {
  @ApiPropertyOptional({ type: [AgentSelectionRangeDto] }) declare selectionRanges?: AgentSelectionRangeDto[];
  @ApiPropertyOptional({
    type: String,
    readOnly: true,
    description: 'Server-bound immutable proposal context; use refineProposalId when sending.',
  })
  declare proposalId?: string;
  @ApiProperty({ type: String, enum: ['document', 'selection', 'draft', 'asset'] }) declare kind:
    | 'document'
    | 'selection'
    | 'draft'
    | 'asset';
  @ApiPropertyOptional({ type: String }) declare documentId?: string;
  @ApiPropertyOptional({ type: String }) declare assetId?: string;
  @ApiPropertyOptional({ type: String }) declare sha256?: string;
  @ApiPropertyOptional({ type: String }) declare mimeType?: string;
  @ApiPropertyOptional({ type: Number }) declare size?: number;
  @ApiPropertyOptional({ type: String, enum: ['text', 'image', 'reference'] }) declare parseStatus?: string;
  @ApiPropertyOptional({ type: String }) declare title?: string;
  @ApiPropertyOptional({ type: String }) declare text?: string;
  @ApiPropertyOptional({ type: [String] }) declare blockIds?: string[];
  @ApiPropertyOptional({ type: Number }) declare baseRevision?: number;
  @ApiPropertyOptional({ type: Object, additionalProperties: true }) declare content?: unknown;
}
export class AgentConversationDto {
  @ApiPropertyOptional({ type: String, enum: ['chat', 'blog_metadata', 'capture_enrichment'] })
  declare purpose?: 'chat' | 'blog_metadata' | 'capture_enrichment';
  @ApiProperty({ type: String }) declare id: string;
  @ApiProperty({ type: String }) declare title: string;
  @ApiProperty({ type: Boolean }) declare archived: boolean;
  @ApiProperty({ type: String }) declare createdAt: string;
  @ApiProperty({ type: String }) declare updatedAt: string;
}
export class AgentConversationListDto {
  @ApiProperty({ type: [AgentConversationDto] }) declare items: AgentConversationDto[];
  @ApiProperty({ type: String, nullable: true }) declare nextCursor: string | null;
}
export class CreateAgentConversationDto {
  @ApiPropertyOptional({ type: String, enum: ['chat', 'blog_metadata'], description: 'Defaults to chat when omitted.' })
  declare purpose?: 'chat' | 'blog_metadata';
  @ApiProperty({ type: String }) declare clientOperationId: string;
  @ApiPropertyOptional({ type: String }) declare title?: string;
}
export class UpdateAgentConversationDto {
  @ApiPropertyOptional({ type: String }) declare title?: string;
  @ApiPropertyOptional({ type: Boolean }) declare archived?: boolean;
}
export class SendAgentMessageDto {
  @ApiPropertyOptional({
    type: String,
    enum: ['auto', 'ask', 'edit', 'research'],
    description: 'Defaults to read-only ask.',
  })
  declare mode?: 'auto' | 'ask' | 'edit' | 'research';
  @ApiPropertyOptional({ type: String }) declare editTargetDocumentId?: string;
  @ApiPropertyOptional({
    type: String,
    description: 'Reply to a pending clarification without changing its capability scope.',
  })
  declare replyToTaskId?: string;
  @ApiPropertyOptional({ type: String }) declare refineProposalId?: string;
  @ApiProperty({ type: String }) declare clientOperationId: string;
  @ApiProperty({ type: String }) declare text: string;
  @ApiPropertyOptional({ type: String }) declare modelId?: string;
  @ApiProperty({ type: [AgentContextDto] }) declare contexts: AgentContextDto[];
}
export class AgentMessageDto {
  @ApiProperty({ type: String }) declare id: string;
  @ApiProperty({ type: String }) declare runId: string;
  @ApiProperty({ type: String, enum: ['user', 'assistant'] }) declare role: 'user' | 'assistant';
  @ApiProperty({ type: String }) declare text: string;
  @ApiProperty({ type: [AgentContextDto] }) declare contexts: AgentContextDto[];
  @ApiProperty({ type: String }) declare createdAt: string;
}

export class AgentRunDto {
  @ApiPropertyOptional({ type: AgentInteractionDto }) declare interaction?: AgentInteractionDto;
  @ApiPropertyOptional({ type: 'array', items: { type: 'object', additionalProperties: true } })
  declare timeline?: Record<string, unknown>[];
  @ApiPropertyOptional({ type: Object, additionalProperties: { type: 'number' } }) declare usage?: {
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
    cacheReadTokens?: number;
    cacheWriteTokens?: number;
  };
  @ApiProperty({ type: String }) declare id: string;
  @ApiProperty({ type: String }) declare taskId: string;
  @ApiProperty({ type: String }) declare conversationId: string;
  @ApiProperty({ type: String }) declare clientOperationId: string;
  @ApiProperty({
    type: String,
    enum: ['queued', 'running', 'waiting_confirmation', 'completed', 'failed', 'cancelled', 'interrupted'],
  })
  declare status: string;
  @ApiProperty({ type: String }) declare modelId: string;
  @ApiProperty({ type: Boolean }) declare networkEnabled: boolean;
  @ApiProperty({ type: String }) declare traceId: string;
  @ApiProperty({ type: String }) declare createdAt: string;
  @ApiPropertyOptional({ type: String }) declare errorCode?: string;
  @ApiPropertyOptional({ type: String }) declare resumedFrom?: string;
}
export class AgentTaskProgressDto {
  @ApiProperty({ type: String }) declare id: string;
  @ApiProperty({ type: String }) declare label: string;
  @ApiProperty({ type: String, enum: ['pending', 'in_progress', 'completed', 'blocked'] }) declare status: string;
  @ApiPropertyOptional({ type: String }) declare detail?: string;
}
export class AgentTaskBlockerDto {
  @ApiProperty({ type: String, enum: ['revision_conflict'] }) declare code: 'revision_conflict';
  @ApiProperty({ type: Boolean, enum: [true] }) declare needsNewInteraction: true;
  @ApiProperty({ type: String }) declare documentId: string;
  @ApiProperty({ type: Number }) declare expectedRevision: number;
  @ApiProperty({ type: Number }) declare baselineRevision: number;
}
export class AgentTaskCheckDto {
  @ApiProperty({ type: Number }) declare goalRevision: number;
  @ApiProperty({ type: String }) declare boundaryKey: string;
  @ApiPropertyOptional({ type: Boolean }) declare hasFinalDelivery?: boolean;
  @ApiProperty({ type: String, enum: ['satisfied', 'incomplete', 'unknown'] }) declare status: string;
  @ApiPropertyOptional({ type: String }) declare feedback?: string;
  @ApiPropertyOptional({ type: AgentTaskBlockerDto }) declare blocker?: AgentTaskBlockerDto;
  @ApiProperty({ type: String }) declare checkedAt: string;
}
export class AgentTaskDto {
  @ApiPropertyOptional({ type: AgentQuestionDto }) declare question?: AgentQuestionDto;
  @ApiPropertyOptional({ type: String }) declare runId?: string;
  @ApiProperty({ type: String }) declare id: string;
  @ApiProperty({ type: String }) declare goal: string;
  @ApiProperty({ type: Number }) declare goalRevision: number;
  @ApiProperty({ type: String, enum: ['answer', 'proposal', 'applied_change'] }) declare delivery: string;
  @ApiProperty({ type: Boolean }) declare structured: boolean;
  @ApiProperty({ type: [String] }) declare criteria: string[];
  @ApiProperty({ type: [AgentTaskProgressDto] }) declare progress: AgentTaskProgressDto[];
  @ApiProperty({
    type: String,
    enum: ['active', 'waiting_input', 'waiting_confirmation', 'completed', 'blocked', 'cancelled'],
  })
  declare status: string;
  @ApiPropertyOptional({ type: Object, additionalProperties: true }) declare result?: unknown;
  @ApiPropertyOptional({ type: AgentTaskCheckDto }) declare check?: AgentTaskCheckDto;
  @ApiProperty({ type: Number }) declare modelRequests: number;
  @ApiProperty({ type: Number }) declare toolCalls: number;
  @ApiProperty({ type: Number }) declare repairCount: number;
  @ApiProperty({ type: String }) declare updatedAt: string;
}
export class AgentTaskArtifactDto {
  @ApiProperty({ type: String }) declare id: string;
  @ApiProperty({ type: String }) declare taskId: string;
  @ApiProperty({ type: Number }) declare revision: number;
  @ApiProperty({ type: String, enum: ['evidence', 'note', 'draft'] }) declare kind: string;
  @ApiProperty({ type: String }) declare title: string;
  @ApiProperty({ type: Number }) declare size: number;
  @ApiPropertyOptional({ type: Object, additionalProperties: true }) declare source?: unknown;
  @ApiProperty({ type: String }) declare createdAt: string;
}
export class AgentTaskArtifactContentDto extends AgentTaskArtifactDto {
  @ApiProperty({ type: String }) declare content: string;
}
export class AgentProposalDto {
  @ApiPropertyOptional({ type: String }) declare decisionOperationId?: string;
  @ApiPropertyOptional({ type: String, enum: ['content', 'create', 'move', 'trash', 'restore'] })
  declare action?: string;
  @ApiProperty({ type: String }) declare id: string;
  @ApiProperty({ type: String }) declare runId: string;
  @ApiProperty({ type: String }) declare documentId: string;
  @ApiProperty({ type: Number }) declare baseRevision: number;
  @ApiProperty({ type: String }) declare digest: string;
  @ApiProperty({ type: String }) declare summary: string;
  @ApiProperty({ type: Object, additionalProperties: true }) declare preview: unknown;
  @ApiProperty({ type: String, enum: ['pending', 'executing', 'applied', 'rejected', 'conflict', 'expired'] })
  declare status: string;
  @ApiProperty({ type: String }) declare expiresAt: string;
  @ApiPropertyOptional({ type: Object, additionalProperties: true }) declare receipt?: unknown;
}
export class AgentSnapshotDto {
  @ApiPropertyOptional({
    type: 'object',
    additionalProperties: { type: 'string', enum: ['generating', 'checking', 'repairing'] },
  })
  declare responsePhases?: Record<string, 'generating' | 'checking' | 'repairing'>;

  @ApiProperty({ type: 'object', additionalProperties: { type: 'string' } }) declare live: Record<string, string>;
  @ApiProperty({ type: String, nullable: true }) declare nextMessageCursor: string | null;
  @ApiProperty({ type: Number }) declare schemaVersion: number;
  @ApiProperty({ type: AgentConversationDto }) declare conversation: AgentConversationDto;
  @ApiProperty({ type: [AgentMessageDto] }) declare messages: AgentMessageDto[];
  @ApiProperty({ type: [AgentRunDto] }) declare runs: AgentRunDto[];
  @ApiProperty({ type: [AgentProposalDto] }) declare proposals: AgentProposalDto[];
  @ApiProperty({ type: [AgentTaskDto] }) declare tasks: AgentTaskDto[];
  @ApiProperty({ type: [AgentTaskArtifactDto] }) declare artifacts: AgentTaskArtifactDto[];
  @ApiProperty({ type: Number }) declare sequence: number;
}
export class AgentDecisionDto {
  @ApiProperty({ type: String }) declare digest: string;
  @ApiProperty({ type: String }) declare clientOperationId: string;
}
export class AgentProblemDetailsDto {
  @ApiProperty({ type: String }) declare type: string;
  @ApiProperty({ type: String }) declare title: string;
  @ApiProperty({ type: Number }) declare status: number;
  @ApiProperty({ type: String }) declare code: string;
  @ApiProperty({ type: String }) declare detail: string;
}
export class ResumeAgentRunDto {
  @ApiProperty({ type: String }) declare clientOperationId: string;
}
export class AgentEventDto {
  @ApiProperty({ type: Number }) declare schemaVersion: number;
  @ApiProperty({ type: String }) declare conversationId: string;
  @ApiProperty({ type: String, nullable: true }) declare runId: string | null;
  @ApiProperty({ type: Number }) declare sequence: number;
  @ApiProperty({ type: String }) declare type: string;
  @ApiProperty({ type: Object, additionalProperties: true }) declare payload: Record<string, unknown>;
}

export class AgentMessageListDto {
  @ApiPropertyOptional({
    type: 'object',
    additionalProperties: { type: 'string', enum: ['generating', 'checking', 'repairing'] },
  })
  declare responsePhases?: Record<string, 'generating' | 'checking' | 'repairing'>;
  @ApiPropertyOptional({ type: 'object', additionalProperties: { type: 'string' } }) declare live?: Record<
    string,
    string
  >;
  @ApiPropertyOptional({ type: Number }) declare sequence?: number;
  @ApiProperty({ type: [AgentMessageDto] }) declare items: AgentMessageDto[];
  @ApiProperty({ type: String, nullable: true }) declare nextCursor: string | null;
  @ApiProperty({ type: [AgentRunDto] }) declare runs: AgentRunDto[];
  @ApiProperty({ type: [AgentProposalDto] }) declare proposals: AgentProposalDto[];
  @ApiProperty({ type: [AgentTaskDto] }) declare tasks: AgentTaskDto[];
  @ApiProperty({ type: [AgentTaskArtifactDto] }) declare artifacts: AgentTaskArtifactDto[];
}
