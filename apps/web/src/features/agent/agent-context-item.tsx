import { extractPlainText, parseEditorDocument } from '@dontskb/editor';
import { Button } from '../../ui/button';
import type { AgentContext } from './agent-types';
export function ContextItem({
  context,
  onOpen,
}: {
  context: AgentContext;
  onOpen?: ((id: string) => void) | undefined;
}) {
  return (
    <details>
      <summary className="cursor-pointer rounded py-2 leading-relaxed [overflow-wrap:anywhere] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]">
        {context.proposalId
          ? '上一版提案'
          : context.kind === 'asset'
            ? '附件'
            : context.kind === 'selection'
              ? context.documentId
                ? '选区'
                : '材料'
              : context.kind === 'draft'
                ? '未保存草稿'
                : '文章'}{' '}
        · {context.title ?? '无标题'}
      </summary>
      {context.proposalId ? (
        <p>本轮基于此前保存的建议稿继续调整，正式文章尚未因此修改。可在上一轮「查看修改」中查看完整建议。</p>
      ) : context.kind === 'asset' ? (
        <p>附件将在发送时读取；不支持的格式只附加资源，不读取正文。</p>
      ) : context.text ? (
        <p className="agent-context-text max-h-40 overflow-auto whitespace-pre-wrap">{context.text}</p>
      ) : (
        <p className="agent-context-text max-h-40 overflow-auto whitespace-pre-wrap">{contextPlainText(context)}</p>
      )}
      {context.documentId ? (
        <Button
          variant="ghost"
          type="button"
          onClick={() => {
            if (context.documentId) onOpen?.(context.documentId);
          }}
        >
          打开当前文章
        </Button>
      ) : null}
    </details>
  );
}

function contextPlainText(context: AgentContext) {
  try {
    return extractPlainText(parseEditorDocument(context.content)) || '空文章';
  } catch {
    return '文章将在发送时读取。';
  }
}
