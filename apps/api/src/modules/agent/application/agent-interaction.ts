import { isDeepStrictEqual } from 'node:util';
import { type EditorDocument, parseEditorDocument } from '@dontskb/editor';
import type { ActorContext, DocumentId } from '@dontskb/shared';
import type { AgentContext, AgentInteraction } from '../domain/agent-state';
import { InvalidAgentRequestError } from './agent-errors';
import { validateAgentSelection } from './agent-selection';

/** Resolve application capabilities from user-declared scope, never from a model tool argument. */
export async function resolveAgentInteraction(input: {
  mode?: AgentInteraction['mode'] | undefined;
  contexts: AgentContext[];
  editTargetDocumentId?: string | undefined;
  actor: ActorContext;
  documents: {
    get(
      actor: ActorContext,
      id: DocumentId,
    ): Promise<{ id?: string; title: string; revision: number; content: EditorDocument }>;
  };
}): Promise<AgentInteraction> {
  const mode = input.mode ?? 'ask';
  if (mode !== 'edit') {
    if (input.editTargetDocumentId) throw new InvalidAgentRequestError('An edit target requires edit mode');
    return { mode };
  }
  const selectionTargets = [
    ...new Set(
      input.contexts
        .filter(context => context.kind === 'selection')
        .map(context => context.documentId)
        .filter(Boolean),
    ),
  ];
  const targets = [...new Set(input.contexts.map(context => context.documentId).filter(Boolean))];
  const documentId =
    input.editTargetDocumentId ??
    (selectionTargets.length === 1 ? selectionTargets[0] : targets.length === 1 ? targets[0] : undefined);
  if (!documentId) throw new InvalidAgentRequestError('Select exactly one article to edit');
  const sources = input.contexts.filter(context => context.documentId === documentId);
  if (!sources.length) throw new InvalidAgentRequestError('The edit target must be attached');
  const selections = sources.filter(context => context.kind === 'selection');
  if (selections.length > 1) throw new InvalidAgentRequestError('Attach one selection snapshot for editing');
  const selection = selections[0];
  const authorizingSources = selection ? [selection] : sources;
  const document = await input.documents.get(input.actor, documentId as DocumentId);
  for (const source of authorizingSources) {
    if (source.baseRevision !== undefined && source.baseRevision !== document.revision)
      throw new InvalidAgentRequestError(
        selection
          ? 'Article revision changed; attach the current saved selection snapshot'
          : 'The edit target has outdated or multiple-version materials; remove old references and select the current saved article',
      );
    if (source.content !== undefined && !isDeepStrictEqual(parseEditorDocument(source.content), document.content))
      throw new InvalidAgentRequestError(
        selection
          ? 'Save the frozen selection draft before requesting an edit'
          : 'The edit target materials differ from the saved article; synchronize the draft or remove old references before editing',
      );
    if (source.kind === 'draft' && (source.content === undefined || source.baseRevision === undefined))
      throw new InvalidAgentRequestError('The draft must be synchronized before editing');
  }
  if (selection) {
    if (selection.baseRevision === undefined || selection.content === undefined || !selection.selectionRanges?.length)
      throw new InvalidAgentRequestError('The selection needs a saved snapshot and exact text ranges');
    if (selection.selectionRanges.some(range => range.from === range.to))
      throw new InvalidAgentRequestError('Select non-empty text to edit');
    validateAgentSelection(document.content, selection.selectionRanges);
  }
  return {
    mode,
    documentId,
    baseRevision: document.revision,
    ...(selection ? { selectionRanges: structuredClone(selection.selectionRanges!) } : {}),
  };
}
