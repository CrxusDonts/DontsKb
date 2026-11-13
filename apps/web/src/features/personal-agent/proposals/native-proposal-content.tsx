import type { BackendComponents } from '@dontskb/api-client';
import { type EditorDocument, parseEditorDocument } from '@dontskb/editor';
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

export function NativeProposalContent({ content, label }: { content: EditorDocument; label: string }) {
  return (
    <section aria-label={label} className="min-w-0 overflow-x-auto rounded-kb-control bg-kb-surface p-3">
      <HtmlPreviewPolicyProvider value="manual">
        <DocumentEditor content={content} onChange={ignorePreviewChange} editable={false} ariaLabel="候选正文" />
      </HtmlPreviewPolicyProvider>
    </section>
  );
}
