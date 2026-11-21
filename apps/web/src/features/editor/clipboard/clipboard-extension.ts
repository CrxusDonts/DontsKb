import { fromMarkdown, normalizeSafeLink, validateColumns } from '@dontskb/editor';
import { Fragment, Slice } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Extension } from '@tiptap/react';
import { getPlatform } from '../../../platform/runtime';
import { INTERNAL_CLIPBOARD_MIME, payloadForSlice, plainTextForSlice, readInternalSlice } from './clipboard-codec';
import { markedClipboardHtml, markerPayload, structuredHtml } from './clipboard-html';

export { INTERNAL_CLIPBOARD_MIME } from './clipboard-codec';

const SEMANTIC_HTML_SELECTOR =
  'h1, h2, h3, h4, h5, h6, ul, ol, table, blockquote, details, aside, a[href], strong, b, em, i, u, s, del, strike, mark, hr, img, [data-text-color], [data-callout-kind], [data-type="taskList"], code[class*="language-"]';

export function hasSemanticHtmlStructure(html: string): boolean {
  const template = document.createElement('template');
  template.innerHTML = html;
  return template.content.querySelector(SEMANTIC_HTML_SELECTOR) !== null;
}

export function looksLikeMarkdown(plain: string): boolean {
  const trimmed = plain.trim();
  if (!trimmed) return false;
  return (
    /^#{1,6}\s+\S/m.test(trimmed) ||
    /^```[^\n]*\n[\s\S]*?^```\s*$/m.test(trimmed) ||
    /^[ \t]*[-*+]\s+(?:\[[ xX]\]\s+)?\S/m.test(trimmed) ||
    /^[ \t]*\d+\.\s+\S/m.test(trimmed) ||
    /^>\s+\S/m.test(trimmed) ||
    /^(?:---+|\*\*\*+|___+)\s*$/m.test(trimmed) ||
    /(?:^|[^\w\\])(\*\*|__)(?=\S)([^\n]*?\S)\1(?![\w])/m.test(trimmed) ||
    /\[[^\]\n]+\]\(https?:\/\/[^\s)]+\)/.test(trimmed)
  );
}

interface ClipboardExtensionOptions {
  workspaceId: string | undefined;
}

export const ClipboardExtension = Extension.create<ClipboardExtensionOptions>({
  name: 'structuredClipboard',
  // Own text/HTML policy before the stock Link and CodeBlock paste handlers.
  priority: 1100,
  addOptions() {
    return { workspaceId: undefined };
  },
  addProseMirrorPlugins() {
    const editor = this.editor;
    const { workspaceId } = this.options;
    let composing = false;
    return [
      new Plugin({
        key: new PluginKey('structuredClipboard'),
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
            copy(view, event) {
              if (
                composing ||
                view.composing ||
                workspaceId === undefined ||
                view.state.selection.empty ||
                event.clipboardData === null
              )
                return false;
              const serialized = view.serializeForClipboard(view.state.selection.content());
              const payload = JSON.stringify(payloadForSlice(serialized.slice, workspaceId, getPlatform().apiOrigin));
              event.clipboardData.clearData();
              event.clipboardData.setData('text/html', markedClipboardHtml(serialized.dom, payload));
              event.clipboardData.setData('text/plain', plainTextForSlice(serialized.slice, serialized.text));
              try {
                event.clipboardData.setData(INTERNAL_CLIPBOARD_MIME, payload);
              } catch {
                // WebKit may reject custom clipboard MIME types; HTML carries the same validated payload.
              }
              event.preventDefault();
              return true;
            },
            cut(view, event) {
              if (
                !editor.isEditable ||
                composing ||
                view.composing ||
                workspaceId === undefined ||
                view.state.selection.empty ||
                event.clipboardData === null
              )
                return false;
              const serialized = view.serializeForClipboard(view.state.selection.content());
              const payload = JSON.stringify(payloadForSlice(serialized.slice, workspaceId, getPlatform().apiOrigin));
              event.clipboardData.clearData();
              event.clipboardData.setData('text/html', markedClipboardHtml(serialized.dom, payload));
              event.clipboardData.setData('text/plain', plainTextForSlice(serialized.slice, serialized.text));
              try {
                event.clipboardData.setData(INTERNAL_CLIPBOARD_MIME, payload);
              } catch {
                // WebKit may reject custom clipboard MIME types; HTML carries the same validated payload.
              }
              event.preventDefault();
              view.dispatch(view.state.tr.deleteSelection().scrollIntoView().setMeta('uiEvent', 'cut'));
              return true;
            },
          },
          handlePaste(view, event) {
            const data = event.clipboardData;
            if (
              !editor.isEditable ||
              composing ||
              view.composing ||
              !data ||
              data.files.length ||
              [...data.types].includes('Files')
            )
              return false;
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
            if (workspaceId !== undefined) {
              const internalSlice = readInternalSlice(
                [data.getData(INTERNAL_CLIPBOARD_MIME), markerPayload(html)],
                view.state.schema,
                workspaceId,
                getPlatform().apiOrigin,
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
              const nodes = content.content!.map(node => view.state.schema.nodeFromJSON(node));
              // Only paragraphs are open for inline insertion. Opening a defining
              // callout or list would discard its wrapper when pasted into text.
              slice = new Slice(
                Fragment.fromArray(nodes),
                nodes[0]?.type.name === 'paragraph' ? 1 : 0,
                nodes.at(-1)?.type.name === 'paragraph' ? 1 : 0,
              );
            } catch {
              // Preserve clipboard text if a parser cannot represent an unusual fragment.
              view.dispatch(
                view.state.tr.insertText(plain).setMeta('paste', true).setMeta('uiEvent', 'paste').scrollIntoView(),
              );
              return true;
            }
            view.dispatch(
              transaction.replaceSelection(slice).setMeta('paste', true).setMeta('uiEvent', 'paste').scrollIntoView(),
            );
            return true;
          },
        },
      }),
    ];
  },
});
