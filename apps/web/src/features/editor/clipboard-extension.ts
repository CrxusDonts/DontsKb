import { calloutKindSchema, fromMarkdown, normalizeSafeLink, parseEditorDocument, repairMissingBlockIds, type EditorDocument } from '@dontskb/editor';
import { Extension } from '@tiptap/react';
import { DOMParser as ProseMirrorDOMParser, Fragment, Slice, type Schema } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';

const allowedTags = new Set(['p','div','aside','h1','h2','h3','h4','h5','h6','strong','b','em','i','s','del','strike','u','mark','a','ul','ol','li','blockquote','pre','code','br','hr']);
const discardedTags = new Set(['script','style','iframe','object','embed','svg','math','template','noscript','head']);

function structuredHtml(html: string, schema: Schema): EditorDocument {
  // Template contents stay inert, including resource elements. Only new whitelisted
  // elements enter the parser; no source DOM or source attributes enter the editor.
  const source = document.createElement('template');
  source.innerHTML = html;
  const clean = document.createElement('div');
  function copy(node: Node, parent: HTMLElement) {
    if (node.nodeType === Node.TEXT_NODE) {
      parent.append(document.createTextNode(node.textContent ?? ''));
      return;
    }
    if (!(node instanceof Element)) return;
    const tag = node.localName.toLowerCase();
    if (discardedTags.has(tag)) return;
    if (tag === 'img') {
      parent.append(document.createTextNode(node.getAttribute('alt') || '图片'));
      return;
    }
    let target = parent;
    if (allowedTags.has(tag)) {
      target = document.createElement(tag);
      if (tag === 'aside') {
        const kind = calloutKindSchema.safeParse(node.getAttribute('data-callout-kind'));
        if (kind.success) target.setAttribute('data-callout-kind', kind.data);
      }
      if (tag === 'ul' && node.getAttribute('data-type') === 'taskList') target.setAttribute('data-type', 'taskList');
      if (tag === 'li' && parent.matches('ul[data-type="taskList"]') && node.getAttribute('data-type') === 'taskItem') {
        target.setAttribute('data-type', 'taskItem');
        target.setAttribute('data-checked', node.getAttribute('data-checked') === 'true' ? 'true' : 'false');
      }
      if (tag === 'a') {
        const sourceHref = node.getAttribute('href') ?? '';
        const href = /^(?:https?:|mailto:)/i.test(sourceHref) ? normalizeSafeLink(sourceHref) : null;
        if (href !== null) target.setAttribute('href', href);
      }
      if (tag === 'ol' && /^\d+$/.test(node.getAttribute('start') ?? '')) target.setAttribute('start', node.getAttribute('start')!);
      if (tag === 'code') {
        const language = /(?:^|\s)language-([\w#+.-]+)(?:\s|$)/.exec(node.getAttribute('class') ?? '')?.[1];
        if (language) target.className = `language-${language}`;
      }
      parent.append(target);
    } else if (['tr','td','th'].includes(tag)) {
      target = document.createElement('p');
      parent.append(target);
    }
    for (const child of node.childNodes) copy(child, target);
  }
  for (const child of source.content.childNodes) copy(child, clean);
  const parsed = ProseMirrorDOMParser.fromSchema(schema).parse(clean).toJSON() as EditorDocument;
  return parseEditorDocument(repairMissingBlockIds(parsed));
}

export const ClipboardExtension = Extension.create({
  name: 'structuredClipboard',
  // Own text/HTML policy before the stock Link and CodeBlock paste handlers.
  priority: 1100,
  addProseMirrorPlugins() {
    const editor = this.editor;
    let composing = false;
    return [new Plugin({
      key: new PluginKey('structuredClipboard'),
      props: {
        handleDOMEvents: {
          compositionstart: () => { composing = true; return false; },
          compositionend: () => { composing = false; return false; },
        },
        handlePaste(view, event) {
          const data = event.clipboardData;
          if (!editor.isEditable || composing || view.composing || !data || data.files.length || [...data.types].includes('Files')) return false;
          const plain = data.getData('text/plain').replace(/\r\n?/g, '\n');
          const html = data.getData('text/html');
          if (!plain && !html) return false;
          const transaction = view.state.tr;
          if (view.state.selection.$from.parent.type.spec.code) {
            view.dispatch(transaction.insertText(plain).setMeta('paste', true).setMeta('uiEvent', 'paste').scrollIntoView());
            return true;
          }
          const href = /^(?:https?:\/\/|mailto:|www\.)/i.test(plain.trim()) ? normalizeSafeLink(plain) : null;
          if (href && !view.state.selection.empty) {
            const { from, to } = view.state.selection;
            view.dispatch(transaction.addMark(from, to, view.state.schema.marks.link!.create({ href })).setMeta('paste', true).setMeta('uiEvent', 'paste'));
            return true;
          }
          let slice: Slice;
          try {
            const content = html ? structuredHtml(html, view.state.schema) : fromMarkdown(plain).content;
            const nodes = content.content!.map(node => view.state.schema.nodeFromJSON(node));
            // Only paragraphs are open for inline insertion. Opening a defining
            // callout or list would discard its wrapper when pasted into text.
            slice = new Slice(Fragment.fromArray(nodes), nodes[0]?.type.name === 'paragraph' ? 1 : 0, nodes.at(-1)?.type.name === 'paragraph' ? 1 : 0);
          } catch {
            // Preserve clipboard text if a parser cannot represent an unusual fragment.
            view.dispatch(view.state.tr.insertText(plain).setMeta('paste', true).setMeta('uiEvent', 'paste').scrollIntoView());
            return true;
          }
          view.dispatch(transaction.replaceSelection(slice).setMeta('paste', true).setMeta('uiEvent', 'paste').scrollIntoView());
          return true;
        },
      },
    })];
  },
});
