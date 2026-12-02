import type { BackendComponents } from '@dontskb/api-client';
import type { SendOptions } from './agent-draft-storage';

export type SentReference = BackendComponents['schemas']['AgentSentReference'];

export function submissionReferences(options?: SendOptions): SentReference[] {
  if (!options || options.steer) return [];
  if (options.workflow) {
    const workflow = options.workflow;
    return workflow.type === 'replace_article_diagram'
      ? [
          {
            purpose: 'edit_target',
            title: options.workflowTitle || '目标文章',
            ref: { refType: 'document', documentId: workflow.documentId, revision: workflow.baseRevision },
          },
        ]
      : [
          {
            purpose: 'context',
            title: options.workflowTitle || '收集卡片',
            ref: { refType: 'capture', captureId: workflow.captureId, revision: workflow.captureRevision },
          },
        ];
  }
  const refs: SentReference[] = [];
  const draft = options.documentDraft;
  const insert = draft?.request.kind === 'insert' ? draft.request : undefined;
  const target = options.targetRef;
  for (const item of options.contexts ?? []) {
    if (item.id === insert?.documentId || (target?.refType === 'document' && item.id === target.documentId)) continue;
    refs.push({
      purpose: 'context',
      ref: { refType: 'document', documentId: item.id, revision: item.revision ?? 0 },
      title: item.title,
    });
  }
  for (const item of options.captures ?? []) {
    if (target?.refType === 'capture' && item.id === target.captureId) continue;
    refs.push({
      purpose: 'context',
      ref: { refType: 'capture', captureId: item.id, revision: item.revision ?? 0 },
      title: item.title,
    });
  }
  if (options.outputContext) refs.push({ purpose: 'context', ...options.outputContext });
  if (target)
    refs.push({
      purpose: 'edit_target',
      ref: target,
      title: options.targetRefMeta?.title ?? '选定对象',
      versionLabel: options.targetRefMeta?.versionLabel ?? null,
    });
  if (insert)
    refs.push({
      purpose: 'edit_target',
      ref: { refType: 'document', documentId: insert.documentId, revision: insert.baseRevision },
      title: draft?.title || '目标文章',
    });
  return refs;
}
