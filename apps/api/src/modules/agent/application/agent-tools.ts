import { createBlockCitation } from './agent-citations';
import {
  agentContentEditJsonSchema,
  agentContentEditsSchema,
  convertContentEdits,
  convertContentFragment,
} from './agent-content-edits';
import { combineRefinement, refinementBaseline, refinementState } from './agent-refinement';
import type { AgentRelations } from './agent-relations';
import type { ActorContext, DocumentId } from '@dontskb/shared';
import { contentNodeShapeSchema, parseEditorDocument } from '@dontskb/editor';
import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  DocumentChangesService,
  documentChangeRequestSchema,
} from '../../knowledge/application/document-changes-service';
import { DocumentService } from '../../knowledge/application/document-service';
import { SearchService } from '../../search/application/search-service';
import { SettingsService } from '../../settings/application/settings-service';
import { type AgentProposal, type AgentRun, type AgentState } from '../domain/agent-state';
import { contextId, readAgentContent, readAgentContext, type ContentReadOptions } from './agent-content-view';
import { type KnowledgeTool } from './agent-engine';
import { AgentPageOperations, agentPageRequestSchema } from './agent-page-operations';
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
    .refine(input => input.markdown !== undefined || input.blocks !== undefined, {
      message: 'create requires markdown or blocks.',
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
  const string = { type: 'string' } as const;
  const integer = { type: 'integer' } as const;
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
    execute: async args => {
      await deps.check();
      return execute(args);
    },
  });
  const readProposal = async (proposalId: string, options: ContentReadOptions) => {
    const proposal = (await deps.store.readControl(actor, id)).proposals.find(item => item.id === proposalId);
    if (!proposal) throw new AgentToolFailure('not_found');
    const preview = proposal.preview as { document?: { title?: string; content?: unknown } };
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
      { documentId: string, view: string, blockId: string, cursor: string },
      ['documentId'],
      async args => {
        const options = parseToolArguments(
          z.object({ documentId: z.uuid(), ...contentReadOptions.shape }).strict(),
          args,
        );
        const document = await deps.documents.get(actor, options.documentId as DocumentId);
        return readAgentContent(
          { documentId: document.id, revision: document.revision, title: document.title, content: document.content },
          options,
        );
      },
    ),
    wrap(
      'read_attached_context',
      'Read an immutable user-attached snapshot by contextId from the prompt, including an unsaved draft, selection or text attachment. Same markdown/outline/blocks views and nextCursor pagination as read_document. Never replaces the frozen content with a live document. Reuse contextId/view/blockId with nextCursor until null.',
      { contextId: string, view: string, blockId: string, cursor: string },
      ['contextId'],
      async args => {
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
      { documentId: string, blockId: string, quote: string, revision: { type: 'number' } },
      ['documentId', 'blockId', 'quote', 'revision'],
      async args => {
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
      { proposalId: string, view: string, blockId: string, cursor: string },
      ['proposalId'],
      async args => {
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
        const state = await deps.store.readControl(actor, id);
        return {
          items: state.proposals.slice(-50).map(proposal => {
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
      'Prepare a content and/or title change ONLY; nothing is written until the user confirms the immutable preview. Declare the baseRevision you actually read and an ordered edits list; block IDs come from read_document outline/blocks and node identities are assigned for you, so never write blockId into new content. Each edit states one intent: insert (markdown or blocks at exactly one anchor: afterBlockId, beforeBlockId, or parentBlockId plus optional at), replace (rewrite one block), replace_text (exact literal swap inside one block, add replaceAll when it matches more than once), delete, move, set_attributes, set_image, set_diagram. Prefer markdown for prose, lists, quotes, tables and fenced code including mermaid; use blocks only for structures markdown cannot express. Errors name the offending edit, path and block, so repair the arguments instead of asking the user. When this turn refines a proposal the application already binds it: send edits relative to that proposal snapshot and keep its baseRevision; never pass proposal state yourself.',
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
      async args => {
        const input = parseToolArguments(prepareChangeArguments, args);
        const documentId = input.documentId as DocumentId;
        // Proposal flow state belongs to the application: the binding arrives from the user's selection, never from the model.
        const bound: AgentProposal | undefined =
          refinementProposalId === undefined
            ? undefined
            : (await deps.store.readControl(actor, id)).proposals.find(
                proposal => proposal.id === refinementProposalId,
              );
        if (refinementProposalId !== undefined && bound === undefined)
          throw new AgentToolFailure('not_found', { proposalId: refinementProposalId, reason: 'proposal_not_found' });
        const proposalState = bound === undefined ? undefined : refinementState(bound, documentId);
        if (proposalState?.reason === 'page_proposal' || proposalState?.reason === 'document_mismatch')
          throw new AgentToolFailure('proposal_state_conflict', { proposalState });
        const document = await deps.documents.get(actor, documentId);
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
          idempotencyKey: randomUUID(),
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
        const digest = createHash('sha256').update(JSON.stringify({ documentId, request })).digest('hex');
        const proposal = {
          id: randomUUID(),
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
        await deps.store.mutateControl(actor, id, (state, emit) => {
          deps.assertLease(state);
          state.proposals.push(proposal);
          emit('proposal', run.id, { proposalId: proposal.id, status: 'pending', summary: proposal.summary });
        });
        return {
          proposalId: proposal.id,
          status: 'pending' as const,
          summary: proposal.summary,
          baseRevision: request.baseRevision,
          documentRevision: document.revision,
          ...(converted.warnings.length === 0 ? {} : { warnings: converted.warnings }),
          ...(proposalState === undefined ? {} : { refinementBase: proposalState }),
          message: 'Proposal saved. No document has been modified. Await user confirmation.',
        };
      },
    ),
  ];
  if (deps.relations)
    tools.push(
      wrap(
        'read_document_relations',
        'Read tags, parent, children, backlinks and outgoing links for an active document. Follow nextOffset for the remaining relationships. This tool does not edit tags or links.',
        { documentId: string, offset: { type: 'number' } },
        ['documentId'],
        async args => {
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
          parentId: { ...string, description: 'create: parent page UUID, or null for a root page.' },
          markdown: { ...string, description: 'create: initial body as Markdown. Mutually exclusive with blocks.' },
          blocks: {
            type: 'array',
            description:
              'create: escape hatch for structures Markdown cannot express. Omit every blockId. Mutually exclusive with markdown.',
            items: { type: 'object', additionalProperties: true },
          },
          documentId: { ...string, description: 'move/trash/restore: target page UUID from read_tree.' },
          baseRevision: { ...integer, description: 'move/trash/restore: the current page revision you read.' },
          targetParentId: { ...string, description: 'move: new parent page UUID, or null for a root page.' },
          beforeDocumentId: {
            ...string,
            description: 'move: sibling page UUID to place the page before, or null to append.',
          },
        },
        ['action', 'summary'],
        async args => {
          const input = parseToolArguments(preparePageOperationArguments, args);
          const request =
            input.action === 'create'
              ? agentPageRequestSchema.parse({
                  action: 'create',
                  documentId: randomUUID(),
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
            operationKey: randomUUID(),
            treeFingerprint: (preview as { treeFingerprint: string }).treeFingerprint,
          };
          const proposal = {
            id: randomUUID(),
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
          await deps.store.mutateControl(actor, id, (state, emit) => {
            deps.assertLease(state);
            state.proposals.push(proposal);
            emit('proposal', run.id, { proposalId: proposal.id, status: 'pending', summary: proposal.summary });
          });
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
  return tools;
}
