import type { EditorDocument } from '@dontskb/editor';
import type { AgentSelectionCommand, AgentSelectionSnapshot } from './agent-selection';

/** Freeze the editor intent before save IO; completion is bound to its original draft operation. */
export async function startAgentSelectionCommand(input: {
  documentId: string;
  title: string;
  baseRevision: number;
  snapshot: AgentSelectionSnapshot;
  command: AgentSelectionCommand;
  prepareEdit: (snapshot: { content: EditorDocument; title: string }) => Promise<number>;
  onError?: (message: string) => void;
}) {
  input.onError?.('');
  const operationId = crypto.randomUUID();
  const text =
    input.command === 'ask'
      ? '请解释这段选中文字。'
      : input.command === 'polish'
        ? '请润色选中文字，保留原意。'
        : '请精简选中文字，保留核心内容。';
  const publish = (revision: number, mode: 'ask' | 'edit', preparing = false, error = '', settled = false) => {
    window.dispatchEvent(
      new CustomEvent('dontskb:agent-command', {
        detail: {
          mode,
          text,
          preparing,
          error,
          operationId,
          settled,
          context: {
            kind: 'selection',
            documentId: input.documentId,
            title: input.title,
            content: input.snapshot.content,
            text: input.snapshot.text,
            blockIds: input.snapshot.blockIds,
            baseRevision: revision,
            ...(mode === 'edit' ? { selectionRanges: input.snapshot.selectionRanges } : {}),
          },
        },
      }),
    );
    if (!settled) window.dispatchEvent(new Event('dontskb:agent-focus'));
  };
  if (input.command === 'ask') {
    publish(input.baseRevision, 'ask');
    return;
  }
  if (input.snapshot.editError) {
    input.onError?.(input.snapshot.editError);
    publish(input.baseRevision, 'edit', false, input.snapshot.editError);
    return;
  }
  publish(input.baseRevision, 'edit', true);
  try {
    const revision = await input.prepareEdit({ content: input.snapshot.content, title: input.title });
    publish(revision, 'edit', false, '', true);
  } catch (error) {
    const message = error instanceof Error ? error.message : '暂时无法同步选区，文字和要求仍已保留。';
    input.onError?.(message);
    publish(input.baseRevision, 'edit', false, message, true);
  }
}
