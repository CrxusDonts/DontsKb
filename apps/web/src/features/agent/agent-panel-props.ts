import type { EditorDocument } from '@dontskb/editor';
import type { SaveStatus } from '../documents/save-controller';
export interface AgentPanelProps {
  open: boolean;
  presentation?: 'mobile-main' | undefined;
  onClose: () => void;
  currentDocumentId?: string | undefined;
  documentTitle?: string | undefined;
  documentContent?: EditorDocument | undefined;
  documentRevision?: number | undefined;
  saveStatus?: SaveStatus | undefined;
  onOpenDocument?: ((documentId: string, blockId?: string) => void | Promise<void>) | undefined;
  beforeAgentApply?: ((documentId: string) => Promise<boolean>) | undefined;
  prepareAgentEdit?: ((snapshot: { content: EditorDocument; title: string }) => Promise<number>) | undefined;
  onApplied?: ((documentId: string) => void) | undefined;
  onApplyingChange?: ((documentId: string | null) => void) | undefined;
}
