import { FilePenLine, FileText, Paperclip } from 'lucide-react';
import { useContext } from 'react';
import { PeekDocumentContext } from '../../documents/peek-document-context';
import type { SentReference } from '../composer/submission-references';
import { AgentInternalLink } from '../navigation';
import { type WorkRef, workRefKey } from '../runtime/task-stream';

export function SentReferences({
  references,
  open,
}: {
  references: SentReference[] | undefined;
  open?: ((ref: WorkRef) => void) | undefined;
}) {
  const peek = useContext(PeekDocumentContext);
  if (!references?.length) return null;
  return (
    <div aria-label="随消息发送的引用" className="mt-1 flex min-w-0 max-w-[88%] flex-wrap justify-end gap-1.5">
      {references.map(({ purpose, ref, title, versionLabel }) => {
        const Icon = purpose === 'edit_target' ? FilePenLine : ref.refType === 'document' ? FileText : Paperclip;
        const key = purpose + workRefKey(ref);
        const label =
          ref.refType === 'document'
            ? purpose === 'edit_target'
              ? '要修改的文章'
              : '我附带的文章'
            : purpose === 'edit_target'
              ? '修改目标'
              : '我附带的材料';
        const content = (
          <>
            <Icon aria-hidden className="size-3.5 shrink-0" />
            <span className="shrink-0 text-kb-fg-muted">{label}</span>
            <span className="min-w-0 truncate font-medium text-foreground" title={title}>
              {title}
            </span>
            {versionLabel && <span className="shrink-0 text-kb-fg-muted tabular-nums">{versionLabel}</span>}
          </>
        );
        const className =
          'kb-glass-chrome inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-full px-3 py-1 text-xs text-kb-ink no-underline transition-colors hover:bg-kb-well/70 focus-visible:ring-2 focus-visible:ring-kb-ring';
        if (ref.refType === 'document' || ref.refType === 'capture') {
          const href =
            ref.refType === 'document'
              ? '/documents/' + encodeURIComponent(ref.documentId)
              : '/captures/' + encodeURIComponent(ref.captureId);
          return (
            <AgentInternalLink
              key={key}
              href={href}
              className={className}
              onClick={event => {
                if (
                  ref.refType === 'document' &&
                  peek &&
                  event.button === 0 &&
                  !event.metaKey &&
                  !event.ctrlKey &&
                  !event.altKey &&
                  !event.shiftKey
                ) {
                  event.preventDefault();
                  peek.openPeek(ref.documentId);
                }
              }}
            >
              {content}
            </AgentInternalLink>
          );
        }
        return (
          <button type="button" key={key} className={className} disabled={!open} onClick={() => open?.(ref)}>
            {content}
          </button>
        );
      })}
    </div>
  );
}
