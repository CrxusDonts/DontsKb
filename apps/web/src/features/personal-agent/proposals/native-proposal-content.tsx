import type { BackendComponents } from '@dontskb/api-client';
import { type EditorDocument, parseEditorDocument } from '@dontskb/editor';
import { useEffect, useRef } from 'react';
import { DocumentEditor } from '../../editor/document-editor';
import { HtmlPreviewPolicyProvider } from '../../html/html-preview-policy';

const ignorePreviewChange = () => {};
type NativeContent = BackendComponents['schemas']['AgentProposalDetail']['afterContent'];
export type NativeProposalState =
  | { status: 'absent' }
  | { status: 'invalid' }
  | { status: 'valid'; document: EditorDocument };

export function parseNativeProposal(content: NativeContent | null | undefined): NativeProposalState {
  if (content == null) return { status: 'absent' };
  try {
    if (content.schemaVersion !== 4) return { status: 'invalid' };
    return { status: 'valid', document: parseEditorDocument(content.editor) };
  } catch {
    return { status: 'invalid' };
  }
}

export function NativeProposalContent({
  content,
  label,
  onAvailabilityChange,
}: {
  content: EditorDocument;
  label: string;
  onAvailabilityChange?: ((ready: boolean) => void) | undefined;
}) {
  const root = useRef<HTMLElement>(null);
  function updateAvailability() {
    const figures = root.current?.querySelectorAll<HTMLElement>('.asset-image') ?? [];
    const ready = [...figures].every(figure => {
      const image = figure.querySelector('img');
      return !figure.querySelector('[role="alert"]') && !!image && image.complete && image.naturalWidth > 0;
    });
    onAvailabilityChange?.(ready);
  }
  useEffect(() => {
    if (!root.current || !onAvailabilityChange) return;
    const observer = new MutationObserver(updateAvailability);
    observer.observe(root.current, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['src', 'role'],
    });
    updateAvailability();
    return () => observer.disconnect();
  }, [content, onAvailabilityChange]);
  return (
    <section
      ref={root}
      onLoadCapture={updateAvailability}
      onErrorCapture={updateAvailability}
      aria-label={label}
      className="min-w-0 overflow-x-auto rounded-kb-control bg-kb-surface p-3"
    >
      <HtmlPreviewPolicyProvider value="manual">
        <DocumentEditor content={content} onChange={ignorePreviewChange} editable={false} ariaLabel="候选正文" />
      </HtmlPreviewPolicyProvider>
    </section>
  );
}
