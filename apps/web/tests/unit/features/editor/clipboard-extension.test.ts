import { createEditorExtensions, parseEditorDocument } from '@dontskb/editor';
import { Editor } from '@tiptap/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ClipboardExtension } from '../../../../src/features/editor/clipboard-extension';
import { richHtml } from '../../../../../../packages/editor/tests/fixtures/markdown/samples';

let editor: Editor;
afterEach(() => { editor?.destroy(); document.body.replaceChildren(); });
function setup(content = {type:'doc',content:[{type:'paragraph',attrs:{blockId:'existing'},content:[{type:'text',text:'label'}]}]}) {
  const element = document.createElement('div'); document.body.append(element);
  editor = new Editor({element,extensions:[...createEditorExtensions(),ClipboardExtension],content});
  editor.commands.setTextSelection({from:1,to:6});
}
function paste(plain: string, html = '', files: File[] = []) {
  const event = new Event('paste', {bubbles:true,cancelable:true});
  Object.defineProperty(event,'clipboardData',{value:{getData:(type: string)=>type==='text/html'?html:type==='text/plain'?plain:'', files,types:files.length?['Files']:['text/plain','text/html']}});
  editor.view.dom.dispatchEvent(event);
  return event;
}
describe('structured clipboard', () => {
  it('pastes multiline Markdown with one undo and keeps pre-existing block IDs', () => {
    setup(); editor.commands.setTextSelection(6);
    paste('\n\n# Heading\n\n- [x] done\n\n```java\nclass Note {}\n```');
    expect(editor.getJSON().content?.map(n=>n.type)).toEqual(expect.arrayContaining(['heading','taskList','codeBlock']));
    expect(editor.getJSON().content?.[0]?.attrs?.blockId).toBe('existing');
    expect(parseEditorDocument(editor.getJSON())).toBeTruthy();
    editor.commands.undo(); expect(editor.getText()).toBe('label');
  });
  it('sanitizes a real webpage sample while preserving text/list/link structure', () => {
    setup(); paste('网页 重点 链接\n第一项\n第二项\nunsafe远程图',richHtml);
    expect(editor.getHTML()).not.toMatch(/<script|onclick|onerror|style=|javascript:|<img|data-asset/);
    expect(editor.getHTML()).toContain('<strong>重点</strong>');
    expect(editor.getHTML()).toContain('href="https://example.test/notes"');
    expect(editor.getHTML()).toContain('<ul');
    expect(editor.getText()).toContain('远程图');
    expect(editor.getText()).not.toContain('evil()');
    expect(parseEditorDocument(editor.getJSON())).toBeTruthy();
  });
  it('links selected text without changing its label and inserts literal code text', () => {
    setup(); paste('https://example.test/notes');
    expect(editor.getText()).toBe('label');
    expect(editor.getJSON().content?.[0]?.content?.[0]?.marks?.[0]?.attrs?.href).toBe('https://example.test/notes');
    editor.commands.setCodeBlock(); editor.commands.setTextSelection({from:1,to:6});
    paste('# literal\n- item','<b>wrong</b>');
    expect(editor.state.doc.firstChild?.textContent).toBe('# literal\n- item');
    expect(editor.getJSON().content?.[0]?.type).toBe('codeBlock');
  });
  it('does not claim file clipboard events or perform conversions during composition', () => {
    setup();
    const plugin = editor.state.plugins.find(p => p.props.handleDOMEvents?.compositionstart && p.props.handlePaste);
    expect(plugin).toBeDefined();
    const handler = plugin!.props.handlePaste!;
    const event = {clipboardData:{files:[new File(['image'],'x.png',{type:'image/png'})],types:['Files'],getData:()=> '# bad'}} as unknown as ClipboardEvent;
    expect(handler.call(plugin!,editor.view,event,editor.state.selection.content())).toBe(false);
    editor.view.dom.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true,data:'中'}));
    const duringComposition = {...event,clipboardData:{...event.clipboardData,files:[],types:['text/plain']}} as unknown as ClipboardEvent;
    expect(handler.call(plugin!,editor.view,duringComposition,editor.state.selection.content())).toBe(false);
    expect(editor.getText()).toBe('label');
  });
  it('preserves validated callout/task structure while discarding source IDs and unsafe attributes', () => {
    setup(); editor.commands.setTextSelection(6);
    paste('Watch out\nDone\nTodo', '<aside data-callout-kind="warning" data-blockid="source-callout" onclick="evil()"><p data-blockid="source-p" style="color:red">Watch out</p></aside><ul data-type="taskList" data-blockid="source-list"><li data-type="taskItem" data-checked="true" data-blockid="source-item"><label><input type="checkbox" checked><span></span></label><div><p>Done</p></div></li><li data-type="taskItem" data-checked="false"><div><p>Todo</p></div></li></ul>');
    const content = parseEditorDocument(editor.getJSON());
    expect(content.content?.find(node => node.type === 'callout')?.attrs?.kind).toBe('warning');
    expect(content.content?.find(node => node.type === 'taskList')?.content?.map(node => node.attrs?.checked)).toEqual([true, false]);
    expect(editor.getHTML()).not.toMatch(/source-|onclick|style=/);
    expect(content.content?.[0]?.attrs?.blockId).toBe('existing');
    editor.commands.undo(); expect(editor.getText()).toBe('label');
  });
  it('does not trust arbitrary callout kinds or task attributes on unrelated elements', () => {
    setup();
    paste('readable', '<aside data-callout-kind="evil"><p>readable</p></aside><p data-type="taskItem" data-checked="true">ordinary</p>');
    expect(editor.getJSON().content?.some(node => node.type === 'callout' || node.type === 'taskItem')).toBe(false);
    expect(editor.getText()).toContain('readable');
    expect(editor.getText()).toContain('ordinary');
  });

});
