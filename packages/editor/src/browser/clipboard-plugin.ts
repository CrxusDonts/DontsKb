import { Fragment, Slice } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { fromMarkdown, normalizeSafeLink, validateColumns } from '../index';
import { INTERNAL_CLIPBOARD_MIME, payloadForSlice, plainTextForSlice, readInternalSlice } from './clipboard-codec';
import {
  hasSemanticHtmlStructure,
  looksLikeMarkdown,
  markedClipboardHtml,
  markerPayload,
  structuredHtml,
} from './clipboard-html';

export interface ClipboardScope {
  workspaceId: string;
  origin: string;
}

export interface StructuredClipboardPluginOptions {
  key?: PluginKey;
  getScope: () => ClipboardScope | undefined;
  isComposing?: () => boolean;
  handleFilePaste?: (view: EditorView, event: ClipboardEvent) => boolean;
}

function handleCopyOrCut(
  view: EditorView,
  event: ClipboardEvent,
  options: {
    cut: boolean;
    scope: ClipboardScope | undefined;
    composing: boolean;
    isComposing?: () => boolean;
  },
): boolean {
  if (
    (options.cut && !view.editable) ||
    options.composing ||
    options.isComposing?.() ||
    view.composing ||
    options.scope === undefined ||
    view.state.selection.empty ||
    event.clipboardData === null
  ) {
    return false;
  }
  const serialized = view.serializeForClipboard(view.state.selection.content());
  const payload = JSON.stringify(
    payloadForSlice(serialized.slice, options.scope.workspaceId, options.scope.origin),
  );
  event.clipboardData.clearData();
  event.clipboardData.setData('text/html', markedClipboardHtml(serialized.dom, payload));
  event.clipboardData.setData('text/plain', plainTextForSlice(serialized.slice, serialized.text, options.scope.origin));
  try {
    event.clipboardData.setData(INTERNAL_CLIPBOARD_MIME, payload);
  } catch {
    // WebKit may reject custom clipboard MIME types; HTML carries the same validated payload.
  }
  event.preventDefault();
  if (options.cut) {
    view.dispatch(view.state.tr.deleteSelection().scrollIntoView().setMeta('uiEvent', 'cut'));
  }
  return true;
}

/**
 * Shared ProseMirror clipboard plugin handling validated internal slices,
 * safe URL link wrapping, Markdown parsing, and sanitized HTML paste.
 */
export function createStructuredClipboardPlugin(options: StructuredClipboardPluginOptions): Plugin {
  let composing = false;
  return new Plugin({
    key: options.key ?? new PluginKey('structuredClipboard'),
    props: {
      handleDOMEvents: {
        compositionstart: () => {
          composing = true;
          return false;
        },
        compositionend: () => {
          composing = false;
          return false;
        },
        copy: (view, event) =>
          handleCopyOrCut(view, event, {
            cut: false,
            scope: options.getScope(),
            composing,
            ...(options.isComposing ? { isComposing: options.isComposing } : {}),
          }),
        cut: (view, event) =>
          handleCopyOrCut(view, event, {
            cut: true,
            scope: options.getScope(),
            composing,
            ...(options.isComposing ? { isComposing: options.isComposing } : {}),
          }),
      },
      handlePaste(view, event) {
        const data = event.clipboardData;
        if (!view.editable || composing || options.isComposing?.() || view.composing || !data) {
          return false;
        }
        if (options.handleFilePaste?.(view, event)) {
          return true;
        }
        if (data.files.length || [...data.types].includes('Files')) {
          return false;
        }
        const plain = data.getData('text/plain').replace(/\r\n?/g, '\n');
        const html = data.getData('text/html');
        if (!plain && !html) return false;
        const transaction = view.state.tr;
        if (view.state.selection.$from.parent.type.spec.code) {
          view.dispatch(
            transaction.insertText(plain).setMeta('paste', true).setMeta('uiEvent', 'paste').scrollIntoView(),
          );
          return true;
        }
        const scope = options.getScope();
        if (scope !== undefined) {
          const internalSlice = readInternalSlice(
            [data.getData(INTERNAL_CLIPBOARD_MIME), markerPayload(html)],
            view.state.schema,
            scope.workspaceId,
            scope.origin,
          );
          if (internalSlice !== null) {
            try {
              const pasted = transaction.replaceSelection(internalSlice);
              if (!validateColumns(pasted.doc.toJSON())) {
                // A transaction filter rejects nested columns without throwing.
                // Preserve readable clipboard content instead of consuming a silent no-op.
                view.dispatch(
                  view.state.tr
                    .insertText(plain)
                    .setMeta('paste', true)
                    .setMeta('uiEvent', 'paste')
                    .scrollIntoView(),
                );
                return true;
              }
              view.dispatch(pasted.setMeta('paste', true).setMeta('uiEvent', 'paste').scrollIntoView());
              return true;
            } catch {
              // A structurally valid Slice may still be invalid at this selection; use the safe fallback.
            }
          }
        }
        const href = /^(?:https?:\/\/|mailto:|www\.)/i.test(plain.trim()) ? normalizeSafeLink(plain) : null;
        if (href && !view.state.selection.empty) {
          const { from, to } = view.state.selection;
          view.dispatch(
            transaction
              .addMark(from, to, view.state.schema.marks.link!.create({ href }))
              .setMeta('paste', true)
              .setMeta('uiEvent', 'paste'),
          );
          return true;
        }
        let slice: Slice;
        try {
          const preferMarkdown =
            Boolean(plain) && (!html || (!hasSemanticHtmlStructure(html) && looksLikeMarkdown(plain)));
          const content = preferMarkdown ? fromMarkdown(plain).content : structuredHtml(html, view.state.schema);
          const nodes = (content.content ?? []).map(node => view.state.schema.nodeFromJSON(node));
          if (!nodes.length) throw new Error('No representable clipboard content');
          // Only paragraphs are open for inline insertion. Opening a defining
          // callout or list would discard its wrapper when pasted into text.
          slice = new Slice(
            Fragment.fromArray(nodes),
            nodes[0]?.type.name === 'paragraph' ? 1 : 0,
            nodes.at(-1)?.type.name === 'paragraph' ? 1 : 0,
          );
        } catch {
          // Preserve clipboard text if a parser cannot represent an unusual fragment.
          if (plain) {
            view.dispatch(
              view.state.tr.insertText(plain).setMeta('paste', true).setMeta('uiEvent', 'paste').scrollIntoView(),
            );
          }
          return true;
        }
        view.dispatch(
          transaction.replaceSelection(slice).setMeta('paste', true).setMeta('uiEvent', 'paste').scrollIntoView(),
        );
        return true;
      },
    },
  });
}
