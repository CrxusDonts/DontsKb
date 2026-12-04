import { CURRENT_CONTENT_SCHEMA_VERSION } from '@dontskb/editor';
import type { Editor } from '@tiptap/core';
import type { AgentAnswerBridge, AgentInsertMode } from './agent-answer';
import type { createAssetPreview } from './asset-preview';
import type { CommandMenuController } from './command-menu';
import type { DiagramBridge } from './diagram-block';
import type { HtmlEmbedBridge } from './html-embed-bridge';
import type { ImagePasteBridge } from './image-paste';
import type { TitleFieldController } from './title-field';

export interface HostMessage {
  type: string;
  session?: string;
  requestId?: number;
  content?: unknown;
  attributes?: unknown;
  readOnly?: boolean;
  agentEnabled?: boolean;
  inlineHtmlEnabled?: boolean;
  blockLinksEnabled?: boolean;
  documentLinksEnabled?: boolean;
  referencePreviewEnabled?: boolean;
  highlight?: boolean;
  excerptId?: number;
  markdown?: string;
  message?: string;
  mode?: AgentInsertMode;
  freeze?: boolean;
  theme?: 'light' | 'dark';
  serif?: boolean;
  wide?: boolean;
  bytes?: string;
  source?: string;
  assetId?: string;
  blockId?: string;
  sourceAssetId?: string | null;
  previewAssetId?: string | null;
  filename?: string;
  mimeType?: string;
  size?: number;
  image?: boolean;
  workspaceId?: string;
  origin?: string;
  items?: unknown;
  title?: string;
  showTitle?: boolean;
  excerpt?: string;
}

declare global {
  interface Window {
    dontskbReceive: (message: HostMessage) => boolean | void;
    webkit?: { messageHandlers: { editor?: { postMessage: (message: string) => void } } };
  }
}

export interface EditorMessageContext {
  getEditor: () => Editor | undefined;
  getSession: () => string | undefined;
  isComposing: () => boolean;
  isReadOnly: () => boolean;
  isAgentEnabled: () => boolean;
  setAppOrigin: (origin: string | undefined) => void;
  openDocument: (message: HostMessage) => void;
  focusBodyStart: () => boolean;
  publishDocument: () => void;
  isDirty: () => boolean;
  revealBlock: (editor: Editor, blockId: string, highlight: boolean) => void;
  syncEditableState: (editor: Editor, editable: boolean) => void;
  openFindReplace: () => boolean | void;
  receivePreview: (requestId: number, title?: string, excerpt?: string) => void;
  closePreview: () => void;
  closeTransientOverlays: () => void;
  emit: (type: string, fields?: Record<string, unknown>) => void;
  titleField: TitleFieldController;
  commandMenu: CommandMenuController;
  htmlBridge: HtmlEmbedBridge;
  diagramBridge: DiagramBridge;
  imagePaste: ImagePasteBridge;
  agentAnswer: AgentAnswerBridge;
  assetPreview: ReturnType<typeof createAssetPreview>;
}

export function registerEditorMessageHandler(ctx: EditorMessageContext): void {
  window.dontskbReceive = message => {
    if (message.type === 'probe') {
      ctx.emit('ready', { schema: CURRENT_CONTENT_SCHEMA_VERSION });
      return;
    }
    if (message.type === 'appearance') {
      document.documentElement.dataset.theme = message.theme;
      document.documentElement.dataset.font = message.serif ? 'serif' : 'sans';
      document.documentElement.dataset.width = message.wide ? 'wide' : 'standard';
      ctx.titleField.resize();
      return;
    }
    if (message.type === 'open') {
      ctx.openDocument(message);
      return;
    }
    const editor = ctx.getEditor();
    if (message.session !== ctx.getSession() || !editor) return;

    switch (message.type) {
      case 'focusBody':
        return ctx.focusBodyStart();
      case 'focusTitle':
        return ctx.titleField.focus('end');
      case 'setTitle':
        if (typeof message.title === 'string') return ctx.titleField.setTitle(message.title);
        return;
      case 'htmlApply':
        if (typeof message.requestId === 'number') ctx.htmlBridge.apply(editor, message.requestId, message.attributes);
        return;
      case 'htmlCancel':
        ctx.htmlBridge.cancel(message.requestId);
        return;
      case 'diagramUpdate':
        ctx.diagramBridge.apply(message);
        return;
      case 'diagramCancel':
        ctx.diagramBridge.cancel(message.requestId);
        return;
      case 'inlineHtml':
        if (typeof message.requestId === 'number') ctx.htmlBridge.inline.receive(message.requestId, message);
        return;
      case 'invalidateInlineHtml':
      case 'resumeInlineHtml':
        ctx.htmlBridge.inline.setEnabled(message.type === 'resumeInlineHtml');
        return;
      case 'clipboardScope':
        ctx.setAppOrigin(message.origin);
        ctx.imagePaste.setScope(message.workspaceId, message.origin);
        return;
      case 'insertAgentAnswer': {
        if (typeof message.requestId !== 'number') return;
        const { requestId, mode, markdown, excerptId } = message;
        let result = 'unavailable';
        if (
          ctx.isAgentEnabled() &&
          !ctx.isComposing() &&
          editor.isEditable &&
          markdown?.trim() &&
          markdown.length <= 131072 &&
          (mode === 'cursor' || mode === 'append' || mode === 'replace')
        ) {
          try {
            result = ctx.agentAnswer.insert(editor, { id: requestId, mode, markdown: markdown.trim(), excerptId });
            if (result === 'inserted') ctx.publishDocument();
          } catch {
            result = 'invalid';
          }
        }
        ctx.emit('agentAnswerInserted', { requestId, result });
        return;
      }
      case 'openFindReplace':
        return ctx.openFindReplace();
      case 'documentPreview':
        if (typeof message.requestId === 'number')
          ctx.receivePreview(message.requestId, message.title, message.excerpt);
        return;
      case 'closeDocumentPreview':
        ctx.closePreview();
        return;
      case 'focusBlock':
        if (typeof message.blockId === 'string') ctx.revealBlock(editor, message.blockId, message.highlight === true);
        return;
      case 'documentResults':
        ctx.commandMenu.receiveDocumentResults(message.requestId, message.items);
        return;
      case 'cancelAssetTransfer':
        if (typeof message.requestId === 'number') ctx.imagePaste.cancel(editor, message.requestId);
        return;
      case 'assetTransferUploading':
        if (typeof message.requestId === 'number') ctx.imagePaste.uploading(editor, message.requestId);
        return;
      case 'assetTransferFailed':
        if (typeof message.requestId === 'number') ctx.imagePaste.failed(editor, message.requestId, message.message);
        return;
      case 'insertTransferredAsset':
        if (
          editor.isEditable &&
          !ctx.isComposing() &&
          !editor.view.composing &&
          typeof message.requestId === 'number' &&
          message.assetId &&
          message.filename &&
          message.mimeType &&
          Number.isInteger(message.size)
        ) {
          ctx.imagePaste.insert(editor, {
            requestId: message.requestId,
            assetId: message.assetId,
            filename: message.filename,
            mimeType: message.mimeType,
            size: message.size!,
            image: message.image === true,
          });
        }
        return;
      case 'asset':
        if (typeof message.requestId === 'number') ctx.assetPreview.receive(message.requestId, message.bytes);
        return;
      case 'snapshot':
        if (!ctx.isComposing() && message.freeze && editor.isEditable) {
          ctx.syncEditableState(editor, false);
          ctx.closeTransientOverlays();
        }
        ctx.emit('snapshot', {
          requestId: message.requestId,
          content: ctx.isComposing() ? null : editor.getJSON(),
          title: ctx.isComposing() ? null : ctx.titleField.value(),
          dirty: ctx.isComposing() ? null : ctx.isDirty(),
        });
        return;
      case 'resume':
        if (!ctx.isReadOnly() && !editor.isEditable) {
          ctx.syncEditableState(editor, true);
          ctx.commandMenu.update();
        }
        return;
    }
  };
}
