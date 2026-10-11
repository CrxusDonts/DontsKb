import { createHash, randomUUID } from 'node:crypto';
import { contentNodeShapeSchema, parseEditorDocument } from '@dontskb/editor';
import type { ActorContext, DocumentId } from '@dontskb/shared';
import { z } from 'zod';
import {
  DocumentChangesService,
  documentChangeRequestSchema,
} from '../../knowledge/application/document-changes-service';
import { DocumentService } from '../../knowledge/application/document-service';
import { SearchService } from '../../search/application/search-service';
import { SettingsService } from '../../settings/application/settings-service';
import { type AgentProposal, type AgentRun, type AgentState, hasAgentEditCapability } from '../domain/agent-state';
import { createBlockCitation } from './agent-citations';
import {
  agentContentEditJsonSchema,
  agentContentEditsSchema,
  convertContentEdits,
  convertContentFragment,
} from './agent-content-edits';
import { type ContentReadOptions, contextId, readAgentContent, readAgentContext } from './agent-content-view';
import { type KnowledgeTool } from './agent-engine';
import { AgentPageOperations, agentPageRequestSchema } from './agent-page-operations';
import { combineRefinement, refinementBaseline, refinementState } from './agent-refinement';
import type { AgentRelations } from './agent-relations';
import { replaceAgentSelection } from './agent-selection';
import { AgentStore } from './agent-store';
import { AgentToolFailure, parseToolArguments } from './agent-tool-failure';
import type { AgentNetwork } from './network-tools';

interface AgentToolDependencies {
  relations?: AgentRelations | undefined;
  store: AgentStore;
  documents: DocumentService;
  changes: DocumentChangesService;
  search: SearchService;
  settings: SettingsService;
  pageOperations: AgentPageOperations | undefined;
  network: AgentNetwork | undefined;
  check: () => Promise<void>;
  assertLease: (state: AgentState) => void;
}

const contentReadOptions = z.object({
  view: z.enum(['markdown', 'outline', 'blocks']).optional(),
  blockId: z.string().min(1).max(256).optional(),
  cursor: z.string().max(512).optional(),
});
const fragmentShape = {
  markdown: z.string().min(1).max(60_000).optional(),
  blocks: z.array(contentNodeShapeSchema).min(1).max(50).optional(),
};
/** Model-facing write protocol: intent plus stable targets. No serialized request envelopes, no flow state. */
const prepareChangeArguments = z
  .object({
    documentId: z.uuid(),
    baseRevision: z.number().int().positive(),
    summary: z.string().min(1).max(500),
    edits: agentContentEditsSchema.optional(),
    title: z.string().min(1).max(500).optional(),
  })
  .strict()
  .refine(input => (input.edits?.length ?? 0) > 0 || input.title !== undefined, {
    message: 'Provide at least one edit or a new title.',
    path: ['edits'],
  });

const pageSummary = { summary: z.string().min(1).max(500) };
const preparePageOperationArguments = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('create'),
      title: z.string().min(1).max(300),
      parentId: z.uuid().nullable().optional(),
      ...fragmentShape,
      ...pageSummary,
    })
    .strict()
    .refine(input => (input.markdown !== undefined ? 1 : 0) + (input.blocks !== undefined ? 1 : 0) === 1, {
      message: 'create requires exactly one of markdown or blocks.',
      path: ['markdown'],
    }),
  z
    .object({
      action: z.literal('move'),
      documentId: z.uuid(),
      baseRevision: z.number().int().positive(),
      targetParentId: z.uuid().nullable().optional(),
      beforeDocumentId: z.uuid().nullable().optional(),
      ...pageSummary,
    })
    .strict(),
  z
    .object({
      action: z.literal('trash'),
      documentId: z.uuid(),
      baseRevision: z.number().int().positive(),
      ...pageSummary,
    })
    .strict(),
  z
    .object({
      action: z.literal('restore'),
      documentId: z.uuid(),
      baseRevision: z.number().int().positive(),
      ...pageSummary,
    })
    .strict(),
]);

function invocationUuid(invocationId: string | undefined, purpose: string) {
  if (!invocationId) return randomUUID();
  const hex = createHash('sha256').update(`${invocationId}:${purpose}`).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-7${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export function createAgentTools(
  deps: AgentToolDependencies,
  actor: ActorContext,
  id: string,
  run: AgentRun,
  signal: AbortSignal,
  networkAvailable: boolean,
  contexts: import('../domain/agent-state').AgentContext[] = [],
  refinementProposalId?: string,
): KnowledgeTool[] {
  const replaySafeTools = new Set([
    'search_knowledge',
    'read_document',
    'read_attached_context',
    'cite_document_block',
    'read_proposal',
    'read_tree',
    'read_change_receipts',
    'read_document_relations',
    'read_trash',
    'web_search',
    'read_web_page',
    'read_task_artifact',
  ]);
  const string = { type: 'string' } as const;
  const integer = { type: 'integer' } as const;
  const contentView = {
    type: 'string',
    enum: ['markdown', 'outline', 'blocks'],
    description: 'Content projection. Omit for markdown.',
  } as const;
  const verifiedEvidence = new Map<
    string,
    { documentId?: string; revision?: number; url?: string; contextId?: string }
  >();
  const frozenRevisionConflict = async (documentRevision: number): Promise<never> => {
    const interaction = run.interaction!;
    const blocker = {
      code: 'revision_conflict' as const,
      needsNewInteraction: true as const,
      documentId: interaction.documentId!,
      expectedRevision: documentRevision,
      baselineRevision: interaction.baseRevision!,
    };
    await deps.store.mutateControl(
      actor,
      id,
      (state, emit) => {
        deps.assertLease(state);
        const task = state.tasks.find(item => item.id === run.taskId);
        if (!task) throw new AgentToolFailure('not_found', { reason: 'task_not_found' });
        task.status = 'blocked';
        task.check = {
          goalRevision: task.goalRevision,
          boundaryKey: `frozen-revision:${documentRevision}`,
          status: 'incomplete',
          blocker,
          checkedAt: new Date().toISOString(),
        };
        task.updatedAt = task.check.checkedAt;
        emit('task_blocked', run.id, { taskId: task.id, blocker });
      },
      { runId: run.id, taskId: run.taskId, includeActive: false },
    );
    throw new AgentToolFailure('revision_conflict', {
      ...blocker,
      expected: documentRevision,
      provided: interaction.baseRevision,
    });
  };
  const assertNoConflictingProposal = (state: AgentState) => {
    if (!run.interaction) return; // Legacy persisted runs retain their original proposal flow.
    const pending = state.proposals.find(
      proposal =>
        proposal.runId !== run.id &&
        !(proposal.id === refinementProposalId && proposal.status === 'pending') &&
        ['pending', 'executing'].includes(proposal.status),
    );
    if (pending)
      throw new AgentToolFailure('proposal_state_conflict', { reason: 'pending_proposal', proposalId: pending.id });
  };
  const wrap = (
    name: string,
    description: string,
    properties: KnowledgeTool['properties'],
    required: string[],
    execute: KnowledgeTool['execute'],
  ): KnowledgeTool => ({
    name,
    description,
    properties,
    required,
    replay: replaySafeTools.has(name) ? 'safe' : 'never',
    execute: async (args, execution) => {
      await deps.check();
      if (['prepare_change', 'prepare_page_operation', 'prepare_selection_change'].includes(name) && run.interaction) {
        if (!hasAgentEditCapability(run.interaction))
          throw new AgentToolFailure('invalid_arguments', { reason: 'read_only_interaction' });
        if (name === 'prepare_page_operation' || (name === 'prepare_change' && run.interaction.selectionRanges))
          throw new AgentToolFailure('invalid_arguments', { reason: 'edit_capability_outside_scope' });
      }
      if (
        [
          'prepare_change',
          'prepare_page_operation',
          'prepare_selection_change',
          'define_task',
          'update_task_progress',
          'save_task_artifact',
          'submit_task_result',
          'ask_user',
        ].includes(name)
      ) {
        const current = await deps.store.readControl(actor, id, {
          runId: run.id,
          includeActive: false,
          includeProposals: false,
        });
        const task = current.tasks.find(task => task.id === run.taskId);
        if (task?.check?.blocker) throw new AgentToolFailure('revision_conflict', task.check.blocker);
        if (task?.question && name !== 'ask_user')
          throw new AgentToolFailure('invalid_arguments', { reason: 'task_waiting_for_user_reply' });
      }
      if (['prepare_change', 'prepare_page_operation', 'prepare_selection_change'].includes(name)) {
        const current = await deps.store.readControl(actor, id, { runId: run.id });
        assertNoConflictingProposal(current);
      }
      return execute(args, execution);
    },
  });
  const readProposal = async (proposalId: string, options: ContentReadOptions) => {
    const proposal = (await deps.store.readControl(actor, id, { proposalId, includeActive: false })).proposals.find(
      item => item.id === proposalId,
    );
    if (!proposal) throw new AgentToolFailure('not_found');
    const preview = proposal.preview as {
      document?: { title?: string; content?: unknown };
      selectionRanges?: import('../domain/agent-state').AgentSelectionRange[];
    };
    if (!preview?.document?.content) throw new AgentToolFailure('not_found');
    return {
      ...readAgentContent(
        {
          documentId: proposal.documentId,
          revision: proposal.baseRevision,
          title: preview.document.title ?? '',
          content: preview.document.content,
        },
        options,
      ),
      proposalId: proposal.id,
      status: proposal.status,
      source: 'unapplied-proposal',
      ...(preview.selectionRanges ? { selectionRanges: preview.selectionRanges } : {}),
    };
  };
  const tools: KnowledgeTool[] = [
    wrap(
      'search_knowledge',
      'Search knowledge base. Results are sources you may cite.',
      { query: string },
      ['query'],
      args => {
        const input = parseToolArguments(z.object({ query: z.string().min(1).max(200) }).strict(), args);
        return deps.search.search(actor, { query: input.query, limit: 8 });
      },
    ),
    wrap(
      'read_document',
      'Read CURRENT saved document. Default view=markdown is compact reading; view=outline lists stable block IDs and previews; view=blocks returns complete structured subtrees for editing. Pass blockId to target one block, or continue with nextCursor using the same view/blockId. Cursors expire when the revision changes. For attached drafts or frozen content use read_attached_context instead. Read current revision before preparing a write.',
      { documentId: string, view: contentView, blockId: string, cursor: string },
      ['documentId'],
      async (args, execution) => {
        const options = parseToolArguments(
          z.object({ documentId: z.uuid(), ...contentReadOptions.shape }).strict(),
          args,
        );
        const document = await deps.documents.get(actor, options.documentId as DocumentId);
        const evidenceToken = execution?.invocationId ?? randomUUID();
        verifiedEvidence.set(evidenceToken, { documentId: document.id, revision: document.revision });
        return {
          evidenceToken,
          ...readAgentContent(
            { documentId: document.id, revision: document.revision, title: document.title, content: document.content },
            options,
          ),
        };
      },
    ),
    wrap(
      'read_attached_context',
      'Read an immutable user-attached snapshot by contextId from the prompt, including an unsaved draft, selection or text attachment. Same markdown/outline/blocks views and nextCursor pagination as read_document. Never replaces the frozen content with a live document. Reuse contextId/view/blockId with nextCursor until null.',
      { contextId: string, view: contentView, blockId: string, cursor: string },
      ['contextId'],
      async (args, execution) => {
        const options = parseToolArguments(
          z.object({ contextId: z.string().min(1).max(80), ...contentReadOptions.shape }).strict(),
          args,
        );
        const context = contexts.find(item => contextId(item) === options.contextId);
        if (!context) throw new AgentToolFailure('not_found');
        return context.proposalId ? readProposal(context.proposalId, options) : readAgentContext(context, options);
      },
    ),
    wrap(
      'cite_document_block',
      'Create a verified citation to an exact quote in a saved document block. First read the block. Pass its current revision and a verbatim quote (max 600 characters); fabricated quotes are rejected. Use the returned URL directly in the answer and distinguish inference from evidence.',
      { documentId: string, blockId: string, quote: string, revision: integer },
      ['documentId', 'blockId', 'quote', 'revision'],
      async (args, execution) => {
        const input = parseToolArguments(
          z
            .object({
              documentId: z.uuid(),
              blockId: z.string().min(1).max(256),
              quote: z.string().min(1).max(600),
              revision: z.number().int().positive(),
            })
            .strict(),
          args,
        );
        const document = await deps.documents.get(actor, input.documentId as DocumentId);
        const source = createBlockCitation(
          { documentId: document.id, revision: document.revision, title: document.title, content: document.content },
          input.blockId,
          input.quote,
          input.revision,
        );
        return {
          sources: [source],
          instruction:
            'Cite this exact URL beside the supported statement. This evidence is from the stated revision, not a guarantee about future revisions.',
        };
      },
    ),
    wrap(
      'read_proposal',
      'Read an immutable content proposal snapshot from this conversation. Use the proposed document, not the saved article, when continuing an explicitly selected proposal. Supports markdown/outline/blocks pagination.',
      { proposalId: string, view: contentView, blockId: string, cursor: string },
      ['proposalId'],
      async (args, execution) => {
        const options = parseToolArguments(
          z.object({ proposalId: z.uuid(), ...contentReadOptions.shape }).strict(),
          args,
        );
        return readProposal(options.proposalId, options);
      },
    ),
    wrap('read_tree', 'Read the active page tree.', {}, [], () => deps.documents.listTree(actor)),
    wrap(
      'read_change_receipts',
      'Read authoritative proposal outcomes in this conversation before reporting whether earlier changes were applied. Only applied with a receipt means a confirmed write; pending/executing are not success.',
      {},
      [],
      async () => {
        const receipts = await deps.store.readProposalReceipts(actor, id);
        return {
          items: receipts.map(proposal => {
            const receipt = proposal.receipt as
              | { resultingRevision?: number; document?: { revision?: number } }
              | undefined;
            return {
              proposalId: proposal.id,
              documentId: proposal.documentId,
              summary: proposal.summary,
              status: proposal.status,
              ...(proposal.status === 'applied' && receipt
                ? {
                    receipt: {
                      documentId: proposal.documentId,
                      resultingRevision: receipt.resultingRevision ?? receipt.document?.revision ?? null,
                    },
                  }
                : {}),
            };
          }),
        };
      },
    ),
    wrap(
      'prepare_change',
      'Prepare a content and/or title change ONLY; nothing is written until the user confirms the immutable preview. Declare the baseRevision you actually read and an ordered edits list; block IDs come from read_document outline/blocks and node identities are assigned for you, so never write blockId into new content. Each edit states one intent: insert (markdown or blocks at exactly one anchor: afterBlockId, beforeBlockId, or parentBlockId plus optional at), replace (rewrite one block), replace_text (exact literal swap inside one block, add replaceAll when it matches more than once), delete, move, set_attributes, set_image, set_diagram. Every one-block operation uses blockId; blockIds is only for deleting or moving multiple blocks together. Prefer markdown for prose, lists, quotes, tables and fenced code including mermaid; use blocks only for structures markdown cannot express. Errors name the offending edit, path and block, so repair the arguments instead of asking the user. When this turn refines a proposal the application already binds it: send edits relative to that proposal snapshot and keep its baseRevision; never pass proposal state yourself.',
      {
        documentId: string,
        baseRevision: {
          ...integer,
          description:
            'The revision you read: the bound proposal revision when refining, otherwise the current document revision.',
        },
        summary: { ...string, description: 'One short user-facing line describing the change.' },
        edits: {
          type: 'array',
          description: 'Ordered content edits applied to the baseline document. Omit for a title-only change.',
          items: agentContentEditJsonSchema,
        },
        title: { ...string, description: 'New article title, at most 500 characters. Omit to keep the current title.' },
      },
      ['documentId', 'baseRevision', 'summary'],
      async (args, execution) => {
        const input = parseToolArguments(prepareChangeArguments, args);
        const documentId = input.documentId as DocumentId;
        if (hasAgentEditCapability(run.interaction) && documentId !== run.interaction.documentId)
          throw new AgentToolFailure('invalid_arguments', { reason: 'edit_target_outside_scope' });

        // Proposal flow state belongs to the application: the binding arrives from the user's selection, never from the model.
        const bound: AgentProposal | undefined =
          refinementProposalId === undefined
            ? undefined
            : (
                await deps.store.readControl(actor, id, { proposalId: refinementProposalId, includeActive: false })
              ).proposals.find(proposal => proposal.id === refinementProposalId);
        if (refinementProposalId !== undefined && bound === undefined)
          throw new AgentToolFailure('not_found', { proposalId: refinementProposalId, reason: 'proposal_not_found' });
        const proposalState = bound === undefined ? undefined : refinementState(bound, documentId);
        if (proposalState?.reason === 'page_proposal' || proposalState?.reason === 'document_mismatch')
          throw new AgentToolFailure('proposal_state_conflict', { proposalState });
        const document = await deps.documents.get(actor, documentId);
        if (hasAgentEditCapability(run.interaction)) {
          if (document.revision !== run.interaction.baseRevision) await frozenRevisionConflict(document.revision);
          if (input.baseRevision !== run.interaction.baseRevision)
            throw new AgentToolFailure('revision_conflict', {
              expected: run.interaction.baseRevision,
              provided: input.baseRevision,
            });
        }
        const baseline = bound === undefined ? null : refinementBaseline(bound, documentId);
        const refinement = bound !== undefined && baseline !== null ? { proposal: bound, baseline } : null;
        const expectedRevision = refinement === null ? document.revision : refinement.proposal.baseRevision;
        if (input.baseRevision !== expectedRevision)
          throw new AgentToolFailure('revision_conflict', {
            expected: expectedRevision,
            provided: input.baseRevision,
            source: refinement === null ? 'document' : 'proposal',
          });
        const converted = convertContentEdits(
          refinement === null ? document.content : refinement.baseline.content,
          input.edits ?? [],
        );
        if (converted.operations.length === 0 && input.title === undefined)
          throw new AgentToolFailure('invalid_arguments', {
            reason: 'empty_change',
            message: 'These edits reproduce the stored content exactly; state the intended change or a new title.',
          });
        let request = parseToolArguments(documentChangeRequestSchema, {
          baseRevision: input.baseRevision,
          idempotencyKey: invocationUuid(execution?.invocationId, 'document-change'),
          operations: converted.operations,
          ...(input.title === undefined ? {} : { title: input.title }),
        });
        if (refinement !== null) request = combineRefinement(refinement.proposal, request);
        const changePreview = await deps.changes.change(actor, documentId, request, true, new Date());
        const preview = {
          ...changePreview,
          ...(refinement === null ? {} : { previousProposalId: refinement.proposal.id, previous: refinement.baseline }),
          before: { title: document.title, content: document.content },
        };
        const digest = createHash('sha256')
          .update(JSON.stringify({ documentId, input, refinement: refinement?.proposal.digest ?? null }))
          .digest('hex');
        const proposal = {
          id: invocationUuid(execution?.invocationId, 'proposal'),
          runId: run.id,
          documentId,
          baseRevision: request.baseRevision,
          digest,
          summary: input.summary,
          request,
          preview,
          status: 'pending' as const,
          expiresAt: new Date(Date.now() + 86400000).toISOString(),
        };
        const completion = await deps.store.mutateControl(
          actor,
          id,
          (state, emit) => {
            deps.assertLease(state);
            assertNoConflictingProposal(state);
            const existing = state.proposals.find(item => item.id === proposal.id);
            if (existing && existing.digest !== proposal.digest)
              throw new AgentToolFailure('invalid_arguments', { reason: 'idempotency_conflict' });
            if (!existing) {
              state.proposals.push(proposal);
              emit('proposal', run.id, { proposalId: proposal.id, status: 'pending', summary: proposal.summary });
            }
            const task = state.tasks.find(item => item.id === run.taskId);
            if (task) {
              task.structured = true;
              if (task.delivery === 'answer') task.delivery = 'proposal';
              task.updatedAt = new Date().toISOString();
              return { goalRevision: task.goalRevision, criteria: [...task.criteria] };
            }
            return undefined;
          },
          { runId: run.id, taskId: run.taskId, includeActive: true },
        );
        return {
          proposalId: proposal.id,
          status: 'pending' as const,
          summary: proposal.summary,
          baseRevision: request.baseRevision,
          documentRevision: document.revision,
          ...(converted.warnings.length === 0 ? {} : { warnings: converted.warnings }),
          ...(proposalState === undefined ? {} : { refinementBase: proposalState }),
          ...(completion ? { completion } : {}),
          message:
            'Proposal saved. No document has been modified. Review every completion.criteria string and copy each exactly once into satisfiedCriteria or unmetCriteria when calling submit_task_result with completion.goalRevision and this proposalId. Then give the user a concise preview handoff; confirmation is still required.',
        };
      },
    ),
  ];
  if (deps.relations)
    tools.push(
      wrap(
        'read_document_relations',
        'Read tags, parent, children, backlinks and outgoing links for an active document. Follow nextOffset for the remaining relationships. This tool does not edit tags or links.',
        { documentId: string, offset: integer },
        ['documentId'],
        async (args, execution) => {
          const input = parseToolArguments(
            z.object({ documentId: z.uuid(), offset: z.number().int().min(0).max(100000).default(0) }).strict(),
            args,
          );
          return deps.relations!.read(actor, input.documentId as DocumentId, input.offset);
        },
      ),
    );
  if (deps.pageOperations) {
    tools.push(
      wrap(
        'prepare_page_operation',
        'Prepare a page lifecycle proposal ONLY; nothing happens until the user confirms. create takes a title, an optional parentId and an initial body as markdown (or blocks for structures markdown cannot express); a new page ID is assigned for you. move takes documentId, baseRevision and optional targetParentId/beforeDocumentId. trash and restore take documentId and baseRevision. Read read_tree and the current revision first; never invent identifiers.',
        {
          action: {
            type: 'string',
            enum: ['create', 'move', 'trash', 'restore'],
            description: 'Page lifecycle operation.',
          },
          summary: { ...string, description: 'One short user-facing line describing the operation.' },
          title: { ...string, description: 'create: new page title, at most 300 characters.' },
          parentId: { ...string, description: 'create: parent page UUID. Omit for a root page.' },
          markdown: { ...string, description: 'create: initial body as Markdown. Mutually exclusive with blocks.' },
          blocks: {
            type: 'array',
            description:
              'create: escape hatch for structures Markdown cannot express. Omit every blockId. Mutually exclusive with markdown.',
            items: { type: 'object', additionalProperties: true },
          },
          documentId: { ...string, description: 'move/trash/restore: target page UUID from read_tree.' },
          baseRevision: { ...integer, description: 'move/trash/restore: the current page revision you read.' },
          targetParentId: { ...string, description: 'move: new parent page UUID. Omit for a root page.' },
          beforeDocumentId: {
            ...string,
            description: 'move: sibling page UUID to place the page before. Omit to append.',
          },
        },
        ['action', 'summary'],
        async (args, execution) => {
          const input = parseToolArguments(preparePageOperationArguments, args);
          const request =
            input.action === 'create'
              ? agentPageRequestSchema.parse({
                  action: 'create',
                  documentId: invocationUuid(execution?.invocationId, 'page-document'),
                  title: input.title,
                  parentId: input.parentId ?? null,
                  content: parseEditorDocument({ type: 'doc', content: convertContentFragment(input).blocks }),
                })
              : input.action === 'move'
                ? agentPageRequestSchema.parse({
                    action: 'move',
                    documentId: input.documentId,
                    baseRevision: input.baseRevision,
                    targetParentId: input.targetParentId ?? null,
                    beforeDocumentId: input.beforeDocumentId ?? null,
                  })
                : agentPageRequestSchema.parse({
                    action: input.action,
                    documentId: input.documentId,
                    baseRevision: input.baseRevision,
                  });
          const preview = await deps.pageOperations!.preview(actor, request);
          const payload = {
            pageRequest: request,
            operationKey: invocationUuid(execution?.invocationId, 'page-operation'),
            treeFingerprint: (preview as { treeFingerprint: string }).treeFingerprint,
          };
          const proposal = {
            id: invocationUuid(execution?.invocationId, 'proposal'),
            action: request.action,
            runId: run.id,
            documentId: request.documentId,
            baseRevision: 'baseRevision' in request ? request.baseRevision : 0,
            digest: createHash('sha256').update(JSON.stringify(payload)).digest('hex'),
            summary: input.summary,
            request: payload,
            preview,
            status: 'pending' as const,
            expiresAt: new Date(Date.now() + 86400000).toISOString(),
          };
          await deps.store.mutateControl(
            actor,
            id,
            (state, emit) => {
              deps.assertLease(state);
              assertNoConflictingProposal(state);
              const existing = state.proposals.find(item => item.id === proposal.id);
              if (existing && existing.digest !== proposal.digest)
                throw new AgentToolFailure('invalid_arguments', { reason: 'idempotency_conflict' });
              if (!existing) {
                state.proposals.push(proposal);
                emit('proposal', run.id, { proposalId: proposal.id, status: 'pending', summary: proposal.summary });
              }
              const task = state.tasks.find(item => item.id === run.taskId);
              if (task) {
                task.structured = true;
                if (task.delivery === 'answer') task.delivery = 'proposal';
                task.updatedAt = new Date().toISOString();
              }
            },
            { runId: run.id, taskId: run.taskId, includeActive: true },
          );
          return {
            proposalId: proposal.id,
            action: request.action,
            status: 'pending' as const,
            message: 'Preview saved. No page has been created, moved, trashed or restored. Wait for confirmation.',
          };
        },
      ),
    );
    tools.push(
      wrap('read_trash', 'Read pages in the recycle bin and their revisions for restore proposals.', {}, [], () =>
        deps.documents.listTrash(actor),
      ),
    );
  }
  if (run.networkEnabled && networkAvailable && deps.network) {
    const config = async () => {
      const value = (await deps.settings.getRuntime(actor.workspaceId)).tavily;
      if (!value.enabled || !value.apiKey) throw new Error('Web search is not configured');
      return { ...value, apiKey: value.apiKey };
    };
    tools.push(
      wrap(
        'web_search',
        'Search current public web sources. Send only a minimal search query, never entire private context.',
        { query: string },
        ['query'],
        async args =>
          deps.network!.search(
            parseToolArguments(z.object({ query: z.string().min(1).max(500) }).strict(), args).query,
            await config(),
            signal,
          ),
      ),
    );
    tools.push(
      wrap(
        'read_web_page',
        'Extract a specified public HTTPS web page. Search snippets are not full page content.',
        { url: string },
        ['url'],
        async args =>
          deps.network!.extract(
            parseToolArguments(z.object({ url: z.url() }).strict(), args).url,
            (await config()).apiKey,
            signal,
          ),
      ),
    );
  }
  tools.push(
    wrap(
      'define_task',
      'Define the current request delivery, concrete completion criteria, and initial progress before multi-step work. Keep the goal inside the user request. An editable target alone does not require a proposal: use answer for reading, explanation or research; promote to proposal only for requested content changes.',
      {
        delivery: {
          type: 'string',
          enum: ['answer', 'proposal', 'applied_change'],
          description:
            'answer=chat response; proposal=await user confirmation; applied_change=confirmed write required.',
        },
        criteria: { type: 'array', items: string },
        progress: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['id', 'label'],
            properties: {
              id: { ...string, description: 'Stable short step key.' },
              label: { ...string, description: 'Short observable step label.' },
              status: {
                type: 'string',
                enum: ['pending', 'in_progress', 'completed', 'blocked'],
                description: 'Omit to start as pending.',
              },
            },
          },
        },
      },
      ['delivery', 'criteria', 'progress'],
      async args => {
        const input = parseToolArguments(
          z
            .object({
              delivery: z.enum(['answer', 'proposal', 'applied_change']),
              criteria: z.array(z.string().min(1).max(300)).min(1).max(12),
              progress: z
                .array(
                  z
                    .object({
                      id: z.string().min(1).max(80),
                      label: z.string().min(1).max(240),
                      status: z.enum(['pending', 'in_progress', 'completed', 'blocked']).default('pending'),
                    })
                    .strict(),
                )
                .max(20),
            })
            .strict(),
          args,
        );
        if (run.interaction && !hasAgentEditCapability(run.interaction) && input.delivery !== 'answer')
          throw new AgentToolFailure('invalid_arguments', { reason: 'read_only_delivery' });
        await deps.store.mutateControl(
          actor,
          id,
          (state, emit) => {
            deps.assertLease(state);
            const task = state.tasks.find(item => item.id === run.taskId);
            if (!task) throw new AgentToolFailure('not_found');
            const rank = { answer: 0, proposal: 1, applied_change: 2 } as const;
            const delivery = rank[input.delivery] < rank[task.delivery] ? task.delivery : input.delivery;
            const criteria = [...new Set([...task.criteria, ...input.criteria])];
            const changed =
              delivery !== task.delivery ||
              JSON.stringify(criteria) !== JSON.stringify(task.criteria) ||
              JSON.stringify(input.progress) !== JSON.stringify(task.progress);
            task.delivery = delivery;
            task.criteria = criteria;
            task.progress = input.progress;
            task.structured = true;
            if (changed) task.goalRevision++;
            delete task.result;
            delete task.check;
            task.updatedAt = new Date().toISOString();
            emit('task_defined', run.id, {
              taskId: task.id,
              goalRevision: task.goalRevision,
              delivery: task.delivery,
              criteria: task.criteria,
              progress: task.progress,
            });
          },
          { runId: run.id, taskId: run.taskId, includeActive: false },
        );
        const task = (
          await deps.store.readControl(actor, id, { runId: run.id, includeActive: false, includeProposals: false })
        ).tasks.find(item => item.id === run.taskId)!;
        return { taskId: task.id, goalRevision: task.goalRevision, delivery: task.delivery, criteria: task.criteria };
      },
    ),
    wrap(
      'update_task_progress',
      'Replace the current task progress checklist. Use short observable steps and truthful states.',
      {
        items: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['id', 'label', 'status'],
            properties: {
              id: { ...string, description: 'Reuse the stable step key from define_task.' },
              label: { ...string, description: 'Short observable step label.' },
              status: { type: 'string', enum: ['pending', 'in_progress', 'completed', 'blocked'] },
              detail: { ...string, description: 'Optional short evidence or blocker.' },
            },
          },
        },
      },
      ['items'],
      async args => {
        const input = parseToolArguments(
          z
            .object({
              items: z
                .array(
                  z
                    .object({
                      id: z.string().min(1).max(80),
                      label: z.string().min(1).max(240),
                      status: z.enum(['pending', 'in_progress', 'completed', 'blocked']),
                      detail: z.string().max(1000).optional(),
                    })
                    .strict(),
                )
                .max(20),
            })
            .strict(),
          args,
        );
        await deps.store.mutateControl(
          actor,
          id,
          (state, emit) => {
            deps.assertLease(state);
            const task = state.tasks.find(item => item.id === run.taskId);
            if (!task) throw new AgentToolFailure('not_found');
            task.progress = input.items.map(item => ({
              id: item.id,
              label: item.label,
              status: item.status,
              ...(item.detail === undefined ? {} : { detail: item.detail }),
            }));
            task.updatedAt = new Date().toISOString();
            emit('task_progress', run.id, { taskId: task.id, progress: task.progress });
          },
          { runId: run.id, taskId: run.taskId, includeActive: false },
        );
        return { status: 'recorded' };
      },
    ),
    wrap(
      'read_task_artifact',
      'Read one version of a current-task evidence, note, or draft artifact. Use offset to continue long content.',
      { artifactId: string, revision: integer, offset: integer },
      ['artifactId', 'revision'],
      async args => {
        const input = parseToolArguments(
          z
            .object({
              artifactId: z.uuid(),
              revision: z.number().int().positive(),
              offset: z.number().int().min(0).default(0),
            })
            .strict(),
          args,
        );
        const artifact = await deps.store.readTaskArtifact(actor, id, run.taskId, input.artifactId, input.revision);
        if (!artifact) throw new AgentToolFailure('not_found');
        const content = artifact.content.slice(input.offset, input.offset + 12_000);
        return {
          artifactId: artifact.id,
          revision: artifact.revision,
          kind: artifact.kind,
          title: artifact.title,
          content,
          nextOffset: input.offset + content.length < artifact.content.length ? input.offset + content.length : null,
          ...(artifact.source ? { source: artifact.source } : {}),
        };
      },
    ),
    wrap(
      'save_task_artifact',
      'Append a versioned evidence, note, or draft artifact. Evidence requires an evidenceToken returned by an actual read tool.',
      {
        artifactId: { ...string, description: 'Existing artifact UUID when appending a new version; omit to create.' },
        kind: { type: 'string', enum: ['evidence', 'note', 'draft'] },
        title: string,
        content: string,
        evidenceToken: {
          ...string,
          description: 'Required only for evidence; copy it from the read tool that supplied this content.',
        },
      },
      ['kind', 'title', 'content'],
      async (args, execution) => {
        const input = parseToolArguments(
          z
            .object({
              artifactId: z.uuid().optional(),
              kind: z.enum(['evidence', 'note', 'draft']),
              title: z.string().min(1).max(240),
              content: z.string().min(1).max(65536),
              evidenceToken: z.string().optional(),
            })
            .strict(),
          args,
        );
        const source = input.evidenceToken ? verifiedEvidence.get(input.evidenceToken) : undefined;
        if (input.kind === 'evidence' && !source)
          throw new AgentToolFailure('invalid_arguments', { reason: 'unverified_evidence' });
        const artifactId = input.artifactId ?? invocationUuid(execution?.invocationId, 'task-artifact');
        if (input.artifactId === undefined) {
          const existing = (
            await deps.store.readControl(actor, id, {
              runId: run.id,
              includeActive: false,
              includeProposals: false,
              includeArtifacts: true,
            })
          ).artifacts
            .filter(item => item.taskId === run.taskId && item.id === artifactId)
            .sort((left, right) => right.revision - left.revision)[0];
          if (existing) {
            const content = await deps.store.readTaskArtifact(actor, id, run.taskId, artifactId, existing.revision);
            if (content?.kind !== input.kind || content.title !== input.title || content.content !== input.content)
              throw new AgentToolFailure('invalid_arguments', { reason: 'idempotency_conflict' });
            return { artifactId, revision: existing.revision, kind: input.kind };
          }
        }
        const artifact = await deps.store.appendTaskArtifact(actor, id, run, {
          id: artifactId,
          taskId: run.taskId,
          kind: input.kind,
          title: input.title,
          content: input.content,
          ...(source ? { source } : {}),
        });
        await deps.store.emitRunEvent(actor, id, run, 'task_artifact', {
          taskId: run.taskId,
          artifactId,
          revision: artifact.revision,
          kind: input.kind,
          title: input.title,
        });
        return { artifactId, revision: artifact.revision, kind: input.kind };
      },
    ),
    wrap(
      'submit_task_result',
      'Submit the candidate result against every current completion criterion before ending a structured task. Copy each criterion exactly once into either satisfiedCriteria or unmetCriteria; never paraphrase it. Use goalRevision and the full criteria list from the latest trusted task state or the preparation tool completion contract; an earlier define_task result may be stale.',
      {
        goalRevision: {
          ...integer,
          description:
            'Current goalRevision from the latest trusted task state or prepared suggestion completion contract.',
        },
        summary: string,
        satisfiedCriteria: {
          type: 'array',
          description: 'Exact criterion strings currently satisfied.',
          items: string,
        },
        unmetCriteria: {
          type: 'array',
          description: 'Exact criterion strings not currently satisfied.',
          items: string,
        },
        proposalIds: {
          type: 'array',
          description: 'Proposal UUIDs created for this task. Omit when there are none.',
          items: string,
        },
      },
      ['goalRevision', 'summary', 'satisfiedCriteria', 'unmetCriteria'],
      async args => {
        const input = parseToolArguments(
          z
            .object({
              goalRevision: z.number().int().positive(),
              summary: z.string().min(1).max(4000),
              satisfiedCriteria: z.array(z.string()).max(20),
              unmetCriteria: z.array(z.string()).max(20),
              proposalIds: z.array(z.uuid()).max(20).default([]),
            })
            .strict(),
          args,
        );
        await deps.store.mutateControl(
          actor,
          id,
          (state, emit) => {
            deps.assertLease(state);
            const task = state.tasks.find(item => item.id === run.taskId);
            if (!task) throw new AgentToolFailure('not_found', { reason: 'task_not_found' });
            if (task.goalRevision !== input.goalRevision)
              throw new AgentToolFailure('revision_conflict', {
                expected: task.goalRevision,
                provided: input.goalRevision,
              });
            const taskRunIds = new Set(state.runs.filter(item => item.taskId === task.id).map(item => item.id));
            if (
              input.proposalIds.some(
                proposalId =>
                  !state.proposals.some(proposal => proposal.id === proposalId && taskRunIds.has(proposal.runId)),
              )
            )
              throw new AgentToolFailure('invalid_arguments', { reason: 'proposal_outside_task' });
            const classified = new Set([...input.satisfiedCriteria, ...input.unmetCriteria]);
            const missingCriteria = task.criteria.filter(criterion => !classified.has(criterion));
            if (missingCriteria.length > 0)
              throw new AgentToolFailure('invalid_arguments', {
                reason: 'criteria_incomplete',
                missingCriteria,
                currentCriteria: task.criteria,
              });
            task.result = input;
            task.updatedAt = new Date().toISOString();
            emit('task_result', run.id, {
              taskId: task.id,
              goalRevision: task.goalRevision,
              unmetCriteria: input.unmetCriteria,
            });
          },
          { runId: run.id, taskId: run.taskId, includeActive: false },
        );
        return { status: 'submitted', goalRevision: input.goalRevision };
      },
    ),
  );

  if (hasAgentEditCapability(run.interaction) && run.interaction.selectionRanges) {
    const interaction = run.interaction!;
    tools.push(
      wrap(
        'prepare_selection_change',
        'Prepare an immutable proposal replacing ONLY the application-bound selected text. Provide every bound blockId exactly once with plain inline replacement text. The application preserves unselected text, formatting and all other blocks. During refinement the application uses the suggestion current ranges; do not supply offsets, document IDs or revisions. Nothing is saved until the user confirms the preview.',
        {
          summary: string,
          replacements: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['blockId', 'text'],
              properties: { blockId: string, text: string },
            },
          },
        },
        ['summary', 'replacements'],
        async (args, execution) => {
          const input = parseToolArguments(
            z
              .object({
                summary: z.string().min(1).max(500),
                replacements: z
                  .array(z.object({ blockId: z.string().min(1), text: z.string().max(60000) }).strict())
                  .min(1)
                  .max(20),
              })
              .strict(),
            args,
          );
          const documentId = interaction.documentId as DocumentId;
          const document = await deps.documents.get(actor, documentId);
          if (document.revision !== interaction.baseRevision) await frozenRevisionConflict(document.revision);
          const bound = refinementProposalId
            ? (
                await deps.store.readControl(actor, id, { proposalId: refinementProposalId, includeActive: false })
              ).proposals.find(item => item.id === refinementProposalId)
            : undefined;
          if (refinementProposalId && !bound) throw new AgentToolFailure('not_found', { reason: 'proposal_not_found' });
          const baseline = bound ? refinementBaseline(bound, documentId) : null;
          if (bound && !baseline)
            throw new AgentToolFailure('proposal_state_conflict', { reason: 'proposal_cannot_be_refined' });
          const ranges = bound
            ? (bound.preview as { selectionRanges?: import('../domain/agent-state').AgentSelectionRange[] })
                .selectionRanges
            : interaction.selectionRanges;
          if (!ranges)
            throw new AgentToolFailure('proposal_state_conflict', { reason: 'selection_snapshot_unavailable' });
          const replacement = replaceAgentSelection(baseline?.content ?? document.content, ranges, input.replacements);
          let request = documentChangeRequestSchema.parse({
            baseRevision: interaction.baseRevision,
            idempotencyKey: invocationUuid(execution?.invocationId, 'document-change'),
            operations: replacement.operations,
          });
          if (bound) request = combineRefinement(bound, request);
          const changePreview = await deps.changes.change(actor, documentId, request, true, new Date());
          const proposal: AgentProposal = {
            id: invocationUuid(execution?.invocationId, 'proposal'),
            runId: run.id,
            documentId,
            baseRevision: request.baseRevision,
            summary: input.summary,
            digest: createHash('sha256')
              .update(JSON.stringify({ documentId, input, refinement: bound?.digest ?? null }))
              .digest('hex'),
            request,
            preview: {
              ...changePreview,
              before: { title: document.title, content: document.content },
              selectionRanges: replacement.selectionRanges,
              ...(bound && baseline ? { previousProposalId: bound.id, previous: baseline } : {}),
            },
            status: 'pending',
            expiresAt: new Date(Date.now() + 86400000).toISOString(),
          };
          const completion = await deps.store.mutateControl(
            actor,
            id,
            (state, emit) => {
              deps.assertLease(state);
              assertNoConflictingProposal(state);
              const existing = state.proposals.find(item => item.id === proposal.id);
              if (existing && existing.digest !== proposal.digest)
                throw new AgentToolFailure('invalid_arguments', { reason: 'idempotency_conflict' });
              if (!existing) {
                state.proposals.push(proposal);
                emit('proposal', run.id, { proposalId: proposal.id, status: 'pending', summary: proposal.summary });
              }
              const task = state.tasks.find(item => item.id === run.taskId);
              if (task) {
                task.structured = true;
                if (task.delivery === 'answer') task.delivery = 'proposal';
                task.updatedAt = new Date().toISOString();
                return { goalRevision: task.goalRevision, criteria: [...task.criteria] };
              }
              return undefined;
            },
            { runId: run.id, taskId: run.taskId, includeActive: true },
          );
          return {
            proposalId: proposal.id,
            status: 'pending',
            summary: proposal.summary,
            baseRevision: proposal.baseRevision,
            selectionRanges: replacement.selectionRanges,
            ...(completion ? { completion } : {}),
            message:
              'Proposal saved. No document has been modified. Review every completion.criteria string and copy each exactly once into satisfiedCriteria or unmetCriteria when calling submit_task_result with completion.goalRevision and this proposalId. Then give the user a concise preview handoff; confirmation is still required.',
          };
        },
      ),
    );
  }
  tools.push(
    wrap(
      'ask_user',
      'Pause this task for one material clarification. Supply a short question and up to five optional choices. A real user reply resumes this same task and capability scope; do not claim completion or continue tools after asking.',
      {
        prompt: string,
        options: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['id', 'label'],
            properties: { id: string, label: string },
          },
        },
      },
      ['prompt'],
      async (args, execution) => {
        const input = parseToolArguments(
          z
            .object({
              prompt: z.string().min(1).max(2000),
              options: z
                .array(z.object({ id: z.string().min(1).max(80), label: z.string().min(1).max(200) }).strict())
                .max(5)
                .optional(),
            })
            .strict(),
          args,
        );
        if (input.options && new Set(input.options.map(item => item.id)).size !== input.options.length)
          throw new AgentToolFailure('invalid_arguments', { reason: 'duplicate_question_options' });
        const question = { id: invocationUuid(execution?.invocationId, 'question'), ...input };
        await deps.store.mutateControl(
          actor,
          id,
          (state, emit) => {
            deps.assertLease(state);
            const task = state.tasks.find(item => item.id === run.taskId);
            if (!task) throw new AgentToolFailure('not_found', { reason: 'task_not_found' });
            if (state.proposals.some(item => item.runId === run.id && ['pending', 'executing'].includes(item.status)))
              throw new AgentToolFailure('proposal_state_conflict', { reason: 'proposal_already_pending' });
            if (task.question && task.question.id !== question.id)
              throw new AgentToolFailure('invalid_arguments', { reason: 'task_waiting_for_user_reply' });
            if (task.question && JSON.stringify(task.question) !== JSON.stringify(question))
              throw new AgentToolFailure('invalid_arguments', { reason: 'idempotency_conflict' });
            task.question = question;
            task.status = 'waiting_input';
            task.updatedAt = new Date().toISOString();
            emit('task_question', run.id, { taskId: task.id, question });
          },
          { runId: run.id, taskId: run.taskId, includeActive: false },
        );
        return { status: 'waiting_input', question };
      },
    ),
  );

  if (run.toolScope === 'capture_enrichment') {
    const allowed = new Set([
      'read_attached_context',
      'define_task',
      'update_task_progress',
      'read_task_artifact',
      'save_task_artifact',
      'submit_task_result',
    ]);
    return tools.filter(tool => allowed.has(tool.name));
  }
  if (!run.interaction) return tools; // Persisted legacy runs retain their recorded capabilities.
  return tools.filter(tool => {
    if (tool.name === 'prepare_page_operation') return false;
    if (tool.name === 'prepare_change')
      return hasAgentEditCapability(run.interaction) && !run.interaction.selectionRanges;
    if (tool.name === 'prepare_selection_change')
      return hasAgentEditCapability(run.interaction) && Boolean(run.interaction.selectionRanges);
    return true;
  });
}
