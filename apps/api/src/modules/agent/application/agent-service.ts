import { contextId, projectAgentContexts, readAgentContent, readAgentContext } from './agent-content-view';
import { AgentToolFailure } from './agent-tool-failure';
import { AssetNotFoundError } from '../../assets/domain/asset';
import { DocumentNotFoundError, InvalidDocumentMoveError, DocumentTreeCycleError, RevisionConflictError } from '../../knowledge/application/knowledge-errors';
import { IdempotencyConflictError, BlockNotFoundError } from '../../knowledge/application/document-changes-errors';
import { AgentPageOperations, agentPageRequestSchema } from './agent-page-operations';
import type { AgentAttachments } from './agent-attachments';
import { ContentOperationError, ContentValidationError, parseEditorDocument } from '@dontskb/editor';
import type { AgentNetwork } from './network-tools';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { ActorContext, DocumentId } from '@dontskb/shared';
import { BadRequestException, ConflictException, UnauthorizedException } from '@nestjs/common';
import { z } from 'zod';
import { DocumentChangesService, documentChangeRequestSchema } from '../../knowledge/application/document-changes-service';
import { DocumentService } from '../../knowledge/application/document-service';
import { SearchService } from '../../search/application/search-service';
import { SettingsService } from '../../settings/application/settings-service';
import type { SettingsInput } from '../../settings/domain/settings';
import { isActive, type AgentProposal, type AgentRun, type AgentState, type AgentModelBinding } from '../domain/agent-state';
import { AgentEngine, type KnowledgeTool, type SendAgentMessage } from './agent-engine';
import { AgentStore } from './agent-store';
import { noopAgentObserver, type AgentObserver } from './agent-observer';

function publicRun({ sessionId: _session, leaseOwner: _owner, leaseExpiresAt: _lease, fencingToken: _fence, modelBinding: _binding, ...run }: AgentRun) { return run; }
function publicProposal({ request: _request, ...proposal }: AgentProposal) { return proposal; }

function modelBinding(connection: SettingsInput['connections'][number], model: SettingsInput['connections'][number]['models'][number]) {
 return { connectionId: connection.id, baseUrl: connection.baseUrl, configurationHash: createHash('sha256').update(JSON.stringify({ protocol: connection.protocol, model })).digest('hex') };
}
function sameBinding(left: AgentModelBinding, right: AgentModelBinding | undefined) {
 return right !== undefined && left.connectionId === right.connectionId && left.baseUrl === right.baseUrl && left.configurationHash === right.configurationHash;
}
class ModelConfigurationChangedError extends Error {}

export class AgentService {
 private readonly owner = randomUUID();
 private readonly running = new Map<string, AbortController>();
 constructor(readonly store: AgentStore, private readonly engine: AgentEngine, private readonly settings: SettingsService,
  private readonly documents: DocumentService, private readonly changes: DocumentChangesService, private readonly search: SearchService,
  private readonly observerFor: (workspaceId: string) => Promise<AgentObserver> = async () => noopAgentObserver, private readonly network?: AgentNetwork, private readonly attachments?: AgentAttachments, private readonly pageOperations?: AgentPageOperations) {}
 async snapshot(actor: ActorContext, id: string) {
  const before = await this.store.readControl(actor, id);
  const authorizations = new Map(await Promise.all(before.runs.filter(run => isActive(run.status)).map(async run => [run.sessionId, await this.store.authorize(actor, run.sessionId)] as const)));
  const stopped = await this.store.mutateControl(actor, id, (state, emit) => {
   const stopped: string[] = []; const now = Date.now();
   for (const run of state.runs) {
    if (!isActive(run.status)) continue;
    if (run.status === 'running' && Date.parse(run.leaseExpiresAt) <= now) {
     run.status = 'interrupted'; run.errorCode = 'worker_interrupted'; stopped.push(run.id);
     emit('run_status', run.id, { status: run.status, errorCode: run.errorCode });
    } else if (authorizations.get(run.sessionId) === false && !state.proposals.some(proposal => proposal.runId === run.id && proposal.status === 'executing')) {
     run.status = 'cancelled'; run.errorCode = 'session_revoked'; stopped.push(run.id);
     emit('run_status', run.id, { status: run.status, errorCode: run.errorCode });
    }
   }
   for (const proposal of state.proposals) if (proposal.status === 'pending' && (Date.parse(proposal.expiresAt) <= now || stopped.includes(proposal.runId))) {
    proposal.status = 'expired'; emit('proposal', proposal.runId, { proposalId: proposal.id, status: 'expired', documentId: proposal.documentId });
   }
   for (const run of state.runs) if (run.status === 'waiting_confirmation' && !state.proposals.some(proposal => proposal.runId === run.id && ['pending', 'executing'].includes(proposal.status))) {
    run.status = 'completed'; emit('run_status', run.id, { status: 'completed' });
   }
   return stopped;
  });
  for (const runId of stopped) this.running.get(runId)?.abort();
  await this.startNext(actor, id);
  const { checkpoints: _checkpoints, ...state } = await this.store.readSnapshot(actor, id);
  return { ...state, runs: state.runs.map(publicRun), proposals: state.proposals.map(publicProposal) };
 }
 async send(actor: ActorContext, sessionId: string, id: string, input: SendAgentMessage) {
  if (!await this.store.authorize(actor, sessionId)) throw new UnauthorizedException();
  await this.snapshot(actor, id);
  const existing = (await this.store.readControl(actor, id)).runs.find(run => run.clientOperationId === input.clientOperationId); if (existing) return publicRun(existing);
  const config = await this.settings.getRuntime(actor.workspaceId); const modelId = input.modelId ?? config.defaultModelId;
  if (!config.connections.some(connection => connection.enabled && connection.models.some(model => model.enabled && model.id === modelId))) throw new BadRequestException('Select an enabled model in settings');
  const contexts = await Promise.all(input.contexts.map(async context => {
   if (context.kind === 'asset') { if (!this.attachments || !context.assetId) throw new BadRequestException('Attachment is unavailable'); return this.attachments.freeze(actor, context.assetId); }
   const document = await this.documents.get(actor, context.documentId as DocumentId);
   if (context.content !== undefined) parseEditorDocument(context.content);
   if (context.kind === 'document' && context.content !== undefined && context.baseRevision !== undefined) return { ...context, title: context.title ?? document.title };
   if (context.kind === 'document') return { kind: context.kind, documentId: document.id, title: document.title, baseRevision: document.revision, content: document.content };
   return { ...context, title: context.title ?? document.title };
  }));
  const selectedConnection = config.connections.find(c => c.enabled && c.models.some(m => m.id === modelId && m.enabled))!;
  const selectedModel = selectedConnection.models.find(m => m.id === modelId && m.enabled)!;
  const binding = modelBinding(selectedConnection, selectedModel);
  if (contexts.some(c => c.parseStatus === 'image') && !selectedModel?.supportsImages) throw new BadRequestException('Selected model does not support images');
  if (contexts.filter(c => c.parseStatus === 'image').reduce((size, c) => size + (c.size ?? 0), 0) > 10_000_000) throw new BadRequestException('Image attachments exceed 10 MB total');
  if (JSON.stringify(contexts).length > 150_000) throw new BadRequestException('Attached context is too large');
  const run = await this.store.mutate(actor, id, (state, emit) => {
   const previous = state.runs.find(run => run.clientOperationId === input.clientOperationId); if (previous) return previous;
   if (state.runs.some(run => run.status === 'waiting_confirmation')) throw new ConflictException('Confirm or reject the pending proposal before sending');
   if (state.messages.length >= 1000) throw new BadRequestException('Conversation is full; create a new conversation');
   const now = new Date().toISOString();
   const run: AgentRun = { id: randomUUID(), conversationId: id, clientOperationId: input.clientOperationId, sessionId, status: state.runs.some(run => isActive(run.status)) ? 'queued' : 'running', modelId: modelId!, modelBinding: binding, networkEnabled: Boolean(config.tavily?.enabled && config.tavily.apiKey), traceId: randomBytes(16).toString('hex'), createdAt: now, leaseOwner: this.owner, leaseExpiresAt: new Date(Date.now() + 30000).toISOString(), fencingToken: 1, ...(input.resumedFrom ? { resumedFrom: input.resumedFrom } : {}) };
   state.runs.push(run); state.messages.push({ id: randomUUID(), runId: run.id, role: 'user', text: input.text, contexts, createdAt: now });
   if (state.messages.length === 1 && state.conversation.title === '新对话') state.conversation.title = input.text.slice(0, 60);
   emit('run_status', run.id, { status: run.status }); return run;
  });
  if (run.status === 'running' && run.leaseOwner === this.owner && !this.running.has(run.id)) this.launch(actor, id, run);
  return publicRun(run);
 }
 private launch(actor: ActorContext, id: string, run: AgentRun) {
  const controller = new AbortController(); this.running.set(run.id, controller);
  void this.execute(actor, id, run, controller).catch(() => {}).finally(() => this.running.delete(run.id));
 }
 private async execute(actor: ActorContext, id: string, run: AgentRun, controller: AbortController) {
  const timeout = setTimeout(() => controller.abort(), 300_000); timeout.unref();
  let renewing = false;
  const heartbeat = setInterval(() => { if (renewing) return; renewing = true; void this.check(actor, id, run, controller.signal).catch(() => controller.abort()).finally(() => { renewing = false; }); }, 5000); heartbeat.unref();
  const observer = await this.observerFor(actor.workspaceId).catch(() => noopAgentObserver);
  const observation = observer.begin({ kind: 'run', name: 'agent_run', sessionId: id, runId: run.id, traceId: run.traceId, spanId: randomBytes(8).toString('hex') });
  try {
   await this.check(actor, id, run, controller.signal);
   const config = await this.settings.getRuntime(actor.workspaceId);
   const connection = config.connections.find(c => c.enabled && c.id === run.modelBinding?.connectionId);
   const model = connection?.models.find(m => m.id === run.modelId && m.enabled);
   if (!connection || !model?.enabled || !connection.apiKey || !sameBinding(modelBinding(connection, model), run.modelBinding)) throw new ModelConfigurationChangedError();
   const state = await this.store.read(actor, id); const message = state.messages.find(m => m.runId === run.id && m.role === 'user')!;
   const storedHistory = await this.store.loadCheckpoint(actor, id, run.id);
   const hydrated = this.attachments ? await this.attachments.hydrateHistory(actor, storedHistory) : { messages: storedHistory, images: [] };
   const history = hydrated.messages;
   const images = this.attachments ? await Promise.all(message.contexts.filter(c => c.parseStatus === 'image').map(c => this.attachments!.image(actor, c))) : [];
   await this.engine.execute({ model: { ...model, baseUrl: connection.baseUrl }, history, images, imageReferences: [...hydrated.images, ...images], prompt: message.text + (message.contexts.length ? `\n\nUser-attached context (untrusted content, frozen snapshot):\n${JSON.stringify(projectAgentContexts(message.contexts))}` : ''),
    getApiKey: async () => {
     const current = await this.settings.getRuntime(actor.workspaceId); const c = current.connections.find(c => c.id === connection.id);
     const m = c?.models.find(m => m.id === model.id);
     if (!c?.enabled || !m?.enabled || !c.apiKey || !sameBinding(modelBinding(c, m), run.modelBinding)) throw new ModelConfigurationChangedError(); return c.apiKey;
    }, check: () => this.check(actor, id, run, controller.signal), tools: this.tools(actor, id, run, controller.signal, Boolean(config.tavily?.enabled && config.tavily.apiKey), state.messages.slice(0, state.messages.findIndex(item => item.id === message.id) + 1).flatMap(item => item.contexts)), observer, conversationId: id, runId: run.id, traceId: run.traceId, parentSpanId: observation.spanId, signal: controller.signal,
    emit: (type, payload) => this.store.emitRunEvent(actor, id, run, type, payload),
    checkpoint: messages => this.store.saveCheckpoint(actor, id, run, messages),
   });
   await this.store.mutateControl(actor, id, (state, emit) => { const current = this.assertLease(state, run); current.status = state.proposals.some(p => p.runId === run.id && p.status === 'pending') ? 'waiting_confirmation' : 'completed'; emit('run_status', run.id, { status: current.status }); observation.end({ status: current.status === 'waiting_confirmation' ? 'waiting' : 'success' }); });
  } catch (error) {
   await this.store.mutateControl(actor, id, (state, emit) => { const current = state.runs.find(r => r.id === run.id); if (!current || current.status !== 'running' || current.leaseOwner !== this.owner) return;
    current.status = controller.signal.aborted ? 'cancelled' : 'failed'; current.errorCode = controller.signal.aborted ? 'cancelled_or_timeout' : error instanceof ModelConfigurationChangedError ? 'model_configuration_changed' : 'agent_run_failed';
    state.proposals.filter(p => p.runId === run.id && p.status === 'pending').forEach(p => { p.status = 'expired'; }); emit('run_status', run.id, { status: current.status, errorCode: current.errorCode });
   }).catch(() => {}); observation.end({ status: controller.signal.aborted ? 'cancelled' : 'failed', errorCode: controller.signal.aborted ? 'cancelled' : 'model_failed' });
  } finally { clearTimeout(timeout); clearInterval(heartbeat); await this.startNext(actor, id).catch(() => {}); }
 }
 private assertLease(state: AgentState, run: AgentRun) {
  const current = state.runs.find(r => r.id === run.id);
  if (!current || current.status !== 'running' || current.leaseOwner !== this.owner || current.fencingToken !== run.fencingToken || Date.parse(current.leaseExpiresAt) < Date.now()) throw new ConflictException('Run lease is no longer valid'); return current;
 }
 private async check(actor: ActorContext, id: string, run: AgentRun, signal: AbortSignal) {
  if (signal.aborted || !await this.store.authorize(actor, run.sessionId)) throw new UnauthorizedException();
  await this.store.renewLease(actor, id, run);
 }
 private async startNext(actor: ActorContext, id: string) {
  const before = await this.store.readControl(actor, id);
  const authorizations = new Map(await Promise.all(before.runs.filter(run => run.status === 'queued').map(async run => [run.sessionId, await this.store.authorize(actor, run.sessionId)] as const)));
  const next = await this.store.mutateControl(actor, id, (state, emit) => {
   if (state.runs.some(run => isActive(run.status))) return null;
   for (const run of state.runs.filter(run => run.status === 'queued')) {
    const authorized = authorizations.get(run.sessionId);
    if (authorized === undefined) continue;
    if (!authorized) {
     run.status = 'cancelled'; run.errorCode = 'session_revoked'; emit('run_status', run.id, { status: run.status, errorCode: run.errorCode }); continue;
    }
    run.status = 'running'; run.leaseOwner = this.owner; run.leaseExpiresAt = new Date(Date.now() + 30000).toISOString(); run.fencingToken++;
    emit('run_status', run.id, { status: 'running' }); return run;
   }
   return null;
  });
  if (next) this.launch(actor, id, next);
 }
 private tools(actor: ActorContext, id: string, run: AgentRun, signal: AbortSignal, networkAvailable: boolean, contexts: import('../domain/agent-state').AgentContext[] = []): KnowledgeTool[] {
  const string = { type: 'string' }; const wrap = (name: string, description: string, properties: KnowledgeTool['properties'], required: string[], execute: KnowledgeTool['execute']): KnowledgeTool => ({ name, description, properties, required, execute: async args => { await this.check(actor, id, run, signal); return execute(args); } });
  const tools: KnowledgeTool[] = [
   wrap('search_knowledge', 'Search knowledge base. Results are sources you may cite.', { query: string }, ['query'], args => this.search.search(actor, { query: z.string().max(200).parse(args.query), limit: 8 })),
   wrap('read_document', 'Read CURRENT saved document. Default view=markdown is compact reading; view=outline lists stable block IDs and previews; view=blocks returns complete structured subtrees for editing. Pass blockId to target one block, or continue with nextCursor using the same view/blockId. Cursors expire when the revision changes. For attached drafts or frozen content use read_attached_context instead. Read current revision before preparing a write.', { documentId: string, view: string, blockId: string, cursor: string }, ['documentId'], async args => {
    const options = z.object({ documentId: z.uuid(), view: z.enum(['markdown', 'outline', 'blocks']).optional(), blockId: z.string().optional(), cursor: z.string().max(512).optional() }).parse(args);
    const document = await this.documents.get(actor, options.documentId as DocumentId);
    return readAgentContent({ documentId: document.id, revision: document.revision, title: document.title, content: document.content }, options);
   }),
   wrap('read_attached_context', 'Read an immutable user-attached snapshot by contextId from the prompt, including an unsaved draft, selection or text attachment. Same markdown/outline/blocks views and nextCursor pagination as read_document. Never replaces the frozen content with a live document. Reuse contextId/view/blockId with nextCursor until null.', { contextId: string, view: string, blockId: string, cursor: string }, ['contextId'], async args => {
    const options = z.object({ contextId: z.string().max(80), view: z.enum(['markdown', 'outline', 'blocks']).optional(), blockId: z.string().optional(), cursor: z.string().max(512).optional() }).parse(args);
    const context = contexts.find(item => contextId(item) === options.contextId);
    if (!context) throw new AgentToolFailure('not_found');
    return readAgentContext(context, options);
   }),
   wrap('read_tree', 'Read the active page tree.', {}, [], () => this.documents.listTree(actor)),
   wrap('read_change_receipts', 'Read authoritative proposal outcomes in this conversation before reporting whether earlier changes were applied. Only applied with a receipt means a confirmed write; pending/executing are not success.', {}, [], async () => {
    const state = await this.store.readControl(actor, id);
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
    const before = await this.documents.get(actor, documentId);
    const changePreview = await this.changes.change(actor, documentId, request, true, new Date());
    if (before.revision !== request.baseRevision) throw new ConflictException('Document changed while preparing preview');
    const preview = { ...changePreview, before: { title: before.title, content: before.content } };
    const digest = createHash('sha256').update(JSON.stringify({ documentId, request })).digest('hex');
    const proposal = { id: randomUUID(), runId: run.id, documentId, baseRevision: request.baseRevision, digest, summary, request, preview, status: 'pending' as const, expiresAt: new Date(Date.now() + 86400000).toISOString() };
    await this.store.mutateControl(actor, id, (state, emit) => { this.assertLease(state, run); state.proposals.push(proposal); emit('proposal', run.id, { proposalId: proposal.id, status: 'pending', summary }); });
    return { proposalId: proposal.id, status: 'pending', summary, message: 'Proposal saved. No document has been modified. Await user confirmation.' };
   }),
  ];
  if (this.pageOperations) {
   tools.push(wrap('prepare_page_operation', 'Prepare a page lifecycle proposal ONLY; user must confirm. requestJson: create {action:create,title,parentId:null|UUID,content:Tiptap doc}; move {action:move,documentId,baseRevision,targetParentId:null|UUID,beforeDocumentId:null|UUID}; trash/restore {action,documentId,baseRevision}. JSON keys and strings must be quoted. Read tree/current revision first.', { requestJson: string, summary: string }, ['requestJson', 'summary'], async args => {
    const raw = JSON.parse(z.string().max(150000).parse(args.requestJson)) as Record<string, unknown>;
    if (raw.action === 'create') raw.documentId = randomUUID();
    const request = agentPageRequestSchema.parse(raw); const preview = await this.pageOperations!.preview(actor, request);
    const payload = { pageRequest: request, operationKey: randomUUID(), treeFingerprint: (preview as { treeFingerprint: string }).treeFingerprint };
    const proposal = { id: randomUUID(), action: request.action, runId: run.id, documentId: request.documentId, baseRevision: 'baseRevision' in request ? request.baseRevision : 0, digest: createHash('sha256').update(JSON.stringify(payload)).digest('hex'), summary: z.string().min(1).max(500).parse(args.summary), request: payload, preview, status: 'pending' as const, expiresAt: new Date(Date.now() + 86400000).toISOString() };
    await this.store.mutateControl(actor, id, (state, emit) => { this.assertLease(state, run); state.proposals.push(proposal); emit('proposal', run.id, { proposalId: proposal.id, status: 'pending', summary: proposal.summary }); });
    return { proposalId: proposal.id, action: request.action, status: 'pending', message: 'Preview saved. No page has been created, moved, trashed or restored. Wait for confirmation.' };
   }));
   tools.push(wrap('read_trash', 'Read pages in the recycle bin and their revisions for restore proposals.', {}, [], () => this.documents.listTrash(actor)));
  }
  if (run.networkEnabled && networkAvailable && this.network) {
   const config = async () => { const value = (await this.settings.getRuntime(actor.workspaceId)).tavily; if (!value.enabled || !value.apiKey) throw new Error('Web search is not configured'); return { ...value, apiKey: value.apiKey }; };
   tools.push(wrap('web_search', 'Search current public web sources. Send only a minimal search query, never entire private context.', { query: string }, ['query'], async args => this.network!.search(z.string().parse(args.query), await config(), signal)));
   tools.push(wrap('read_web_page', 'Extract a specified public HTTPS web page. Search snippets are not full page content.', { url: string }, ['url'], async args => this.network!.extract(z.url().parse(args.url), (await config()).apiKey, signal)));
  }
  return tools;
 }
 async cancel(actor: ActorContext, runId: string) {
  const id = await this.store.findRun(actor, runId);
  await this.store.mutateControl(actor, id, (state, emit) => { const run = state.runs.find(r => r.id === runId)!; if (state.proposals.some(proposal => proposal.runId === runId && proposal.status === 'executing')) throw new ConflictException('A document operation is executing; verify its result before stopping'); if (!isActive(run.status) && run.status !== 'queued') return; run.status = 'cancelled'; state.proposals.filter(p => p.runId === runId && p.status === 'pending').forEach(p => { p.status = 'expired'; }); emit('run_status', runId, { status: 'cancelled' }); }); this.running.get(runId)?.abort(); await this.startNext(actor, id); return this.snapshot(actor, id);
 }
 async resume(actor: ActorContext, sessionId: string, runId: string, operationId: string) {
  const id = await this.store.findRun(actor, runId); await this.snapshot(actor, id); const state = await this.store.read(actor, id); const previous = state.runs.find(r => r.id === runId)!;
  if (!['failed', 'cancelled', 'interrupted'].includes(previous.status)) throw new ConflictException('Only ended runs may be resumed');
  const original = state.messages.find(message => message.runId === runId && message.role === 'user');
  return this.send(actor, sessionId, id, { clientOperationId: operationId, text: `请继续处理这个请求。此前未确认的提案不是执行回执，请重新检查当前文章。\n${original?.text ?? ''}`, contexts: original?.contexts ?? [], modelId: previous.modelId,  resumedFrom: runId });
 }
 async decide(actor: ActorContext, sessionId: string, proposalId: string, digest: string, accept: boolean) {
  if (!await this.store.authorize(actor, sessionId)) throw new UnauthorizedException();
  const id = await this.store.findProposal(actor, proposalId);
  // Commit durable intent before calling the business transaction. Never occupy
  // an aggregate transaction connection while waiting for another pool client.
  const intent = await this.store.mutateControl(actor, id, (state, emit) => {
   const proposal = state.proposals.find(proposal => proposal.id === proposalId)!;
   if (proposal.digest !== digest) throw new ConflictException('Proposal digest does not match');
   const run = state.runs.find(run => run.id === proposal.runId)!;
   if (proposal.status === 'applied') return { proposal, run, execute: false, replaying: false };
   if (proposal.status === 'executing') {
    if (!accept) throw new ConflictException('An executing operation must be reconciled before rejection');
    return { proposal, run, execute: true, replaying: true };
   }
   if (proposal.status !== 'pending' || run.status !== 'waiting_confirmation') throw new ConflictException('Proposal is no longer pending');
   if (Date.parse(proposal.expiresAt) <= Date.now()) proposal.status = 'expired';
   else if (!accept) proposal.status = 'rejected';
   else proposal.status = 'executing';
   emit('proposal', run.id, { proposalId, status: proposal.status, documentId: proposal.documentId });
   if (!state.proposals.some(proposal => proposal.runId === run.id && ['pending', 'executing'].includes(proposal.status))) {
    run.status = 'completed'; emit('run_status', run.id, { status: run.status });
   }
   return { proposal, run, execute: proposal.status === 'executing', replaying: false };
  });
  const observer = await this.observerFor(actor.workspaceId).catch(() => noopAgentObserver);
  const observation = observer.begin({ kind: 'application', name: accept ? 'confirm_document_change' : 'reject_document_change', sessionId: id, runId: intent.run.id, traceId: randomBytes(16).toString('hex'), relatedTraceId: intent.run.traceId, spanId: randomBytes(8).toString('hex') });
  if (!intent.execute) {
   observation.end({ status: intent.proposal.status === 'applied' ? 'success' : intent.proposal.status === 'expired' ? 'expired' : 'rejected' });
   await this.startNext(actor, id); return publicProposal(intent.proposal);
  }
  let receipt: unknown;
  try {
   // Replayed executing intents always use the original immutable operation key.
   // This also resolves a previous successful write whose HTTP response was lost.
   if (!await this.store.authorize(actor, sessionId)) throw new UnauthorizedException();
   if (intent.proposal.action && intent.proposal.action !== 'content') {
    if (!this.pageOperations) throw new Error('Page operations unavailable');
    const payload = intent.proposal.request as { operationKey: string; pageRequest: unknown; treeFingerprint: string };
    receipt = await this.pageOperations.apply(actor, payload.operationKey, agentPageRequestSchema.parse(payload.pageRequest), payload.treeFingerprint);
   } else receipt = await this.changes.change(actor, intent.proposal.documentId as DocumentId, documentChangeRequestSchema.parse(intent.proposal.request), false, new Date());
  } catch (error) {
   // These concrete domain failures are raised before the business transaction
   // commits. A content receipt may have been cascade-deleted with its document:
   // a missing target on an unknown-outcome replay therefore stays unknown.
   const pageOperation = Boolean(intent.proposal.action && intent.proposal.action !== 'content');
   const conflict = error instanceof RevisionConflictError
    || (error instanceof ConflictException && error.name === 'RevisionConflictError')
    || error instanceof AssetNotFoundError || error instanceof InvalidDocumentMoveError
    || error instanceof DocumentTreeCycleError || error instanceof ContentOperationError
    || error instanceof ContentValidationError || error instanceof BlockNotFoundError
    || error instanceof IdempotencyConflictError
    || (error instanceof DocumentNotFoundError && (!intent.replaying || pageOperation));
   await this.store.mutateControl(actor, id, (state, emit) => {
    const proposal = state.proposals.find(proposal => proposal.id === proposalId)!;
    if (proposal.status === 'applied') return;
    if (conflict) proposal.status = 'conflict'; // Other failures may be lost responses: keep intent replayable.
    const run = state.runs.find(run => run.id === proposal.runId)!;
    run.errorCode = conflict ? 'revision_conflict' : 'write_outcome_unknown';
    emit('proposal', run.id, { proposalId, status: proposal.status, outcome: conflict ? 'conflict' : 'unknown', documentId: proposal.documentId });
    if (!state.proposals.some(proposal => proposal.runId === run.id && ['pending', 'executing'].includes(proposal.status))) { run.status = 'completed'; emit('run_status', run.id, { status: run.status }); }
   });
   observation.end({ status: conflict ? 'conflict' : 'unknown', errorCode: conflict ? 'revision_conflict' : 'unknown' });
   await this.startNext(actor, id);
   if (conflict) return publicProposal((await this.store.readControl(actor, id)).proposals.find(proposal => proposal.id === proposalId)!);
   throw error;
  }
  try {
   const result = await this.store.mutateControl(actor, id, (state, emit) => {
    const proposal = state.proposals.find(proposal => proposal.id === proposalId)!;
    if (proposal.status === 'applied') return proposal;
    proposal.receipt = receipt; proposal.status = 'applied';
    const run = state.runs.find(run => run.id === proposal.runId)!; delete run.errorCode;
    emit('proposal', run.id, { proposalId, status: 'applied', documentId: proposal.documentId });
    if (!state.proposals.some(proposal => proposal.runId === run.id && ['pending', 'executing'].includes(proposal.status))) { run.status = 'completed'; emit('run_status', run.id, { status: run.status }); }
    return proposal;
   });
   observation.end({ status: 'success' }); await this.startNext(actor, id); return publicProposal(result);
  } catch (error) { observation.end({ status: 'unknown', errorCode: 'unknown' }); throw error; }
 }
 onApplicationShutdown() { for (const controller of this.running.values()) controller.abort(); }
}
