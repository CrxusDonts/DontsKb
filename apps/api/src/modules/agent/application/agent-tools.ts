import type { ActorContext, DocumentId } from '@dontskb/shared';
import { ConflictException } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { DocumentChangesService, documentChangeRequestSchema } from '../../knowledge/application/document-changes-service';
import { DocumentService } from '../../knowledge/application/document-service';
import { SearchService } from '../../search/application/search-service';
import { SettingsService } from '../../settings/application/settings-service';
import { type AgentRun, type AgentState } from '../domain/agent-state';
import { contextId, readAgentContent, readAgentContext } from './agent-content-view';
import { type KnowledgeTool } from './agent-engine';
import { AgentPageOperations, agentPageRequestSchema } from './agent-page-operations';
import { AgentStore } from './agent-store';
import { AgentToolFailure } from './agent-tool-failure';
import type { AgentNetwork } from './network-tools';

interface AgentToolDependencies {
 store: AgentStore; documents: DocumentService; changes: DocumentChangesService; search: SearchService;
 settings: SettingsService; pageOperations: AgentPageOperations | undefined; network: AgentNetwork | undefined;
 check: () => Promise<void>; assertLease: (state: AgentState) => void;
}
export function createAgentTools(deps: AgentToolDependencies, actor: ActorContext, id: string, run: AgentRun, signal: AbortSignal, networkAvailable: boolean, contexts: import('../domain/agent-state').AgentContext[] = []): KnowledgeTool[] {
  const string = { type: 'string' }; const wrap = (name: string, description: string, properties: KnowledgeTool['properties'], required: string[], execute: KnowledgeTool['execute']): KnowledgeTool => ({ name, description, properties, required, execute: async args => { await deps.check(); return execute(args); } });
  const tools: KnowledgeTool[] = [
   wrap('search_knowledge', 'Search knowledge base. Results are sources you may cite.', { query: string }, ['query'], args => deps.search.search(actor, { query: z.string().max(200).parse(args.query), limit: 8 })),
   wrap('read_document', 'Read CURRENT saved document. Default view=markdown is compact reading; view=outline lists stable block IDs and previews; view=blocks returns complete structured subtrees for editing. Pass blockId to target one block, or continue with nextCursor using the same view/blockId. Cursors expire when the revision changes. For attached drafts or frozen content use read_attached_context instead. Read current revision before preparing a write.', { documentId: string, view: string, blockId: string, cursor: string }, ['documentId'], async args => {
    const options = z.object({ documentId: z.uuid(), view: z.enum(['markdown', 'outline', 'blocks']).optional(), blockId: z.string().optional(), cursor: z.string().max(512).optional() }).parse(args);
    const document = await deps.documents.get(actor, options.documentId as DocumentId);
    return readAgentContent({ documentId: document.id, revision: document.revision, title: document.title, content: document.content }, options);
   }),
   wrap('read_attached_context', 'Read an immutable user-attached snapshot by contextId from the prompt, including an unsaved draft, selection or text attachment. Same markdown/outline/blocks views and nextCursor pagination as read_document. Never replaces the frozen content with a live document. Reuse contextId/view/blockId with nextCursor until null.', { contextId: string, view: string, blockId: string, cursor: string }, ['contextId'], async args => {
    const options = z.object({ contextId: z.string().max(80), view: z.enum(['markdown', 'outline', 'blocks']).optional(), blockId: z.string().optional(), cursor: z.string().max(512).optional() }).parse(args);
    const context = contexts.find(item => contextId(item) === options.contextId);
    if (!context) throw new AgentToolFailure('not_found');
    return readAgentContext(context, options);
   }),
   wrap('read_tree', 'Read the active page tree.', {}, [], () => deps.documents.listTree(actor)),
   wrap('read_change_receipts', 'Read authoritative proposal outcomes in this conversation before reporting whether earlier changes were applied. Only applied with a receipt means a confirmed write; pending/executing are not success.', {}, [], async () => {
    const state = await deps.store.readControl(actor, id);
    return { items: state.proposals.slice(-50).map(proposal => {
     const receipt = proposal.receipt as { resultingRevision?: number; document?: { revision?: number } } | undefined;
     return { proposalId: proposal.id, documentId: proposal.documentId, summary: proposal.summary, status: proposal.status,
      ...(proposal.status === 'applied' && receipt ? { receipt: { documentId: proposal.documentId, resultingRevision: receipt.resultingRevision ?? receipt.document?.revision ?? null } } : {}) };
    }) };
   }),
   wrap('prepare_change', 'Prepare a content or title change ONLY; does not apply it. requestJson contains {baseRevision,operations,title?}; For a title-only request use title with operations:[]. Body edits use block IDs from outline and structured blocks from read_document. Keep the requested scope; preparing a preview requires no extra permission, applying it does. Supported operations: {type:replaceBlockContent,blockId,content:[Tiptap inline nodes such as {type:text,text:...}]}; {type:insertBlocks,parentBlockId:null|string,beforeBlockId:null|string,blocks:[Tiptap blocks with unique attrs.blockId]}; {type:deleteBlocks,blockIds:[...]}; {type:updateBlockAttributes,blockId,attributes:{...}}; {type:moveBlocks,blockIds:[...],parentBlockId:null|string,beforeBlockId:null|string}; {type:replaceImage,blockId,assetId}; {type:replaceDiagram,blockId,sourceAssetId,previewAssetId}. JSON strings/keys must be quoted. Empty operations is allowed only when title is supplied. User must confirm the immutable preview.', { documentId: string, requestJson: string, summary: string }, ['documentId', 'requestJson', 'summary'], async args => {
    const documentId = z.uuid().parse(args.documentId) as DocumentId; const summary = z.string().min(1).max(500).parse(args.summary);
    const raw = JSON.parse(z.string().max(150000).parse(args.requestJson)) as Record<string, unknown>;
    const request = documentChangeRequestSchema.parse({ ...raw, idempotencyKey: randomUUID() });
    const before = await deps.documents.get(actor, documentId);
    const changePreview = await deps.changes.change(actor, documentId, request, true, new Date());
    if (before.revision !== request.baseRevision) throw new ConflictException('Document changed while preparing preview');
    const preview = { ...changePreview, before: { title: before.title, content: before.content } };
    const digest = createHash('sha256').update(JSON.stringify({ documentId, request })).digest('hex');
    const proposal = { id: randomUUID(), runId: run.id, documentId, baseRevision: request.baseRevision, digest, summary, request, preview, status: 'pending' as const, expiresAt: new Date(Date.now() + 86400000).toISOString() };
    await deps.store.mutateControl(actor, id, (state, emit) => { deps.assertLease(state); state.proposals.push(proposal); emit('proposal', run.id, { proposalId: proposal.id, status: 'pending', summary }); });
    return { proposalId: proposal.id, status: 'pending', summary, message: 'Proposal saved. No document has been modified. Await user confirmation.' };
   }),
  ];
  if (deps.pageOperations) {
   tools.push(wrap('prepare_page_operation', 'Prepare a page lifecycle proposal ONLY; user must confirm. requestJson: create {action:create,title,parentId:null|UUID,content:Tiptap doc}; move {action:move,documentId,baseRevision,targetParentId:null|UUID,beforeDocumentId:null|UUID}; trash/restore {action,documentId,baseRevision}. JSON keys and strings must be quoted. Read tree/current revision first.', { requestJson: string, summary: string }, ['requestJson', 'summary'], async args => {
    const raw = JSON.parse(z.string().max(150000).parse(args.requestJson)) as Record<string, unknown>;
    if (raw.action === 'create') raw.documentId = randomUUID();
    const request = agentPageRequestSchema.parse(raw); const preview = await deps.pageOperations!.preview(actor, request);
    const payload = { pageRequest: request, operationKey: randomUUID(), treeFingerprint: (preview as { treeFingerprint: string }).treeFingerprint };
    const proposal = { id: randomUUID(), action: request.action, runId: run.id, documentId: request.documentId, baseRevision: 'baseRevision' in request ? request.baseRevision : 0, digest: createHash('sha256').update(JSON.stringify(payload)).digest('hex'), summary: z.string().min(1).max(500).parse(args.summary), request: payload, preview, status: 'pending' as const, expiresAt: new Date(Date.now() + 86400000).toISOString() };
    await deps.store.mutateControl(actor, id, (state, emit) => { deps.assertLease(state); state.proposals.push(proposal); emit('proposal', run.id, { proposalId: proposal.id, status: 'pending', summary: proposal.summary }); });
    return { proposalId: proposal.id, action: request.action, status: 'pending', message: 'Preview saved. No page has been created, moved, trashed or restored. Wait for confirmation.' };
   }));
   tools.push(wrap('read_trash', 'Read pages in the recycle bin and their revisions for restore proposals.', {}, [], () => deps.documents.listTrash(actor)));
  }
  if (run.networkEnabled && networkAvailable && deps.network) {
   const config = async () => { const value = (await deps.settings.getRuntime(actor.workspaceId)).tavily; if (!value.enabled || !value.apiKey) throw new Error('Web search is not configured'); return { ...value, apiKey: value.apiKey }; };
   tools.push(wrap('web_search', 'Search current public web sources. Send only a minimal search query, never entire private context.', { query: string }, ['query'], async args => deps.network!.search(z.string().parse(args.query), await config(), signal)));
   tools.push(wrap('read_web_page', 'Extract a specified public HTTPS web page. Search snippets are not full page content.', { url: string }, ['url'], async args => deps.network!.extract(z.url().parse(args.url), (await config()).apiKey, signal)));
  }
  return tools;
}
