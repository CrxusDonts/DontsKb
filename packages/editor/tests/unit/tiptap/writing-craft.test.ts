// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { parseEditorDocument } from '../../../src';
import { createTestEditor } from '../../support/create-test-editor';

function dispatchKey(dom: HTMLElement, init: KeyboardEventInit & { keyCode?: number }) {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  if (init.keyCode !== undefined) {
    Object.defineProperty(event, 'keyCode', { value: init.keyCode });
  }
  dom.dispatchEvent(event);
  return event;
}

function triggerTextInput(editor: ReturnType<typeof createTestEditor>, text: string) {
  const { from, to } = editor.state.selection;
  let handled = false;
  editor.view.someProp('handleTextInput', fn => {
    if (fn(editor.view, from, to, text, () => editor.state.tr.insertText(text, from, to))) {
      handled = true;
      return true;
    }
    return false;
  });
  if (!handled) {
    editor.view.dispatch(editor.state.tr.insertText(text, from, to));
  }
}

describe('writing craft shortcuts and input rules', () => {
  it('indents and outdents with Tab and Shift+Tab inside codeBlock while keeping focus inside the editor', () => {
    const editor = createTestEditor({
      type: 'doc',
      content: [
        {
          type: 'codeBlock',
          attrs: { blockId: 'code-1', language: 'ts' },
          content: [{ type: 'text', text: 'const a = 1;\nconst b = 2;' }],
        },
      ],
    });
    editor.commands.setTextSelection(1);

    const tabEvent = dispatchKey(editor.view.dom, { key: 'Tab' });
    expect(tabEvent.defaultPrevented).toBe(true);
    expect(editor.state.doc.firstChild?.textContent).toBe('  const a = 1;\nconst b = 2;');

    // Multi-line indent across both lines
    editor.commands.setTextSelection({ from: 1, to: editor.state.doc.firstChild!.content.size + 1 });
    expect(dispatchKey(editor.view.dom, { key: 'Tab' }).defaultPrevented).toBe(true);
    expect(editor.state.doc.firstChild?.textContent).toBe('    const a = 1;\n  const b = 2;');

    // Multi-line outdent
    expect(dispatchKey(editor.view.dom, { key: 'Tab', shiftKey: true }).defaultPrevented).toBe(true);
    expect(editor.state.doc.firstChild?.textContent).toBe('  const a = 1;\nconst b = 2;');

    // Outdent again strips remaining 2 spaces on line 1 without corrupting line 2
    expect(dispatchKey(editor.view.dom, { key: 'Tab', shiftKey: true }).defaultPrevented).toBe(true);
    expect(editor.state.doc.firstChild?.textContent).toBe('const a = 1;\nconst b = 2;');

    // Shift+Tab on already unindented code still prevents focus from escaping
    expect(dispatchKey(editor.view.dom, { key: 'Tab', shiftKey: true }).defaultPrevented).toBe(true);
    expect(editor.state.doc.firstChild?.textContent).toBe('const a = 1;\nconst b = 2;');

    editor.destroy();
  });

  it.each([
    ['`', '`hello`'],
    ['*', '*hello*'],
    ['~', '~hello~'],
    ['(', '(hello)'],
    ['"', '"hello"'],
  ] as const)('auto-wraps selected text when pressing %s and preserves inner selection', (key, expected) => {
    const editor = createTestEditor('<p data-blockid="wrap-1">say hello world</p>');
    editor.commands.setTextSelection({ from: 5, to: 10 });

    const event = dispatchKey(editor.view.dom, { key });
    expect(event.defaultPrevented).toBe(true);
    expect(editor.getText()).toBe(`say ${expected} world`);
    expect(editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to)).toBe('hello');

    editor.commands.undo();
    expect(editor.getText()).toBe('say hello world');
    editor.destroy();
  });

  it('does not auto-wrap during IME composition', () => {
    const editor = createTestEditor('<p data-blockid="wrap-ime">hello</p>');
    editor.commands.setTextSelection({ from: 1, to: 6 });

    const event = dispatchKey(editor.view.dom, { key: '(', isComposing: true, keyCode: 229 });
    expect(event.defaultPrevented).toBe(false);
    expect(editor.getText()).toBe('hello');
    editor.destroy();
  });

  it.each(['[]', '[ ]'])('converts line-start "%s " into a taskList', trigger => {
    const editor = createTestEditor('<p data-blockid="todo-1"></p>');
    editor.commands.setTextSelection(1);
    for (const ch of trigger) triggerTextInput(editor, ch);
    triggerTextInput(editor, ' ');

    const doc = parseEditorDocument(editor.getJSON());
    expect(doc.content?.[0]?.type).toBe('taskList');
    expect(doc.content?.[0]?.content?.[0]?.type).toBe('taskItem');
    expect(doc.content?.[0]?.content?.[0]?.attrs?.checked).toBe(false);
    editor.destroy();
  });

  it('converts line-start "::: " and ":::tip " into a valid callout block', () => {
    const editor = createTestEditor('<p data-blockid="callout-1"></p>');
    editor.commands.setTextSelection(1);
    for (const ch of ':::') triggerTextInput(editor, ch);
    triggerTextInput(editor, ' ');

    const noteDoc = parseEditorDocument(editor.getJSON());
    expect(noteDoc.content?.[0]?.type).toBe('callout');
    expect(noteDoc.content?.[0]?.attrs?.kind).toBe('note');
    editor.destroy();

    const tipEditor = createTestEditor('<p data-blockid="callout-2"></p>');
    tipEditor.commands.setTextSelection(1);
    for (const ch of ':::tip') triggerTextInput(tipEditor, ch);
    triggerTextInput(tipEditor, ' ');

    const tipDoc = parseEditorDocument(tipEditor.getJSON());
    expect(tipDoc.content?.[0]?.type).toBe('callout');
    expect(tipDoc.content?.[0]?.attrs?.kind).toBe('tip');
    tipEditor.destroy();
  });
});
