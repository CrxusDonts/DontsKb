import { createEditorExtensions, createEmptyDocument } from '@dontskb/editor';
import { fireEvent } from '@testing-library/react';
import { Editor } from '@tiptap/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { watchEmptyEditorHint } from '../../../../src/features/editor/use-empty-editor-hint';

let editor: Editor;
let stop: (() => void) | undefined;
let motion: EventTarget & { matches: boolean };
const hint = () => editor.view.dom.style.getPropertyValue('--empty-editor-hint');
beforeEach(() => {
  vi.useFakeTimers();
  motion = Object.assign(new EventTarget(), { matches: false });
  vi.stubGlobal('matchMedia', () => motion);
  editor = new Editor({ extensions: createEditorExtensions(), content: createEmptyDocument('hint-block') });
  document.body.append(editor.view.dom);
  vi.advanceTimersByTime(0);
});
afterEach(() => {
  stop?.();
  stop = undefined;
  editor.view.dom.remove();
  editor.destroy();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('rotates only placeholder presentation without edits or transactions and cleans up its timer', () => {
  const transaction = vi.fn();
  const update = vi.fn();
  editor.on('transaction', transaction);
  editor.on('update', update);
  const content = editor.getJSON();
  stop = watchEmptyEditorHint(editor);
  expect(hint()).toContain('输入 /');
  vi.advanceTimersByTime(8_000);
  expect(hint()).toContain('输入 [[');
  vi.advanceTimersByTime(8_000);
  expect(hint()).toContain('输入 /');
  expect(editor.getJSON()).toEqual(content);
  expect(transaction).not.toHaveBeenCalled();
  expect(update).not.toHaveBeenCalled();
  stop();
  vi.advanceTimersByTime(16_000);
  expect(hint()).toBe('');
});

it('freezes the hint while focused or composing and stops after content is entered', () => {
  stop = watchEmptyEditorHint(editor);
  fireEvent.focus(editor.view.dom);
  expect(editor.isFocused).toBe(true);
  const focusedHint = hint();
  vi.advanceTimersByTime(16_000);
  expect(hint()).toBe(focusedHint);
  fireEvent.compositionStart(editor.view.dom);
  fireEvent.blur(editor.view.dom);
  vi.advanceTimersByTime(16_000);
  expect(hint()).toBe(focusedHint);
  fireEvent.compositionEnd(editor.view.dom);
  vi.advanceTimersByTime(8_000);
  expect(hint()).toContain('输入 [[');
  editor.commands.insertContent('写作内容');
  expect(hint()).toBe('');
  vi.advanceTimersByTime(16_000);
  expect(hint()).toBe('');
  expect(editor.getText()).toBe('写作内容');
});

it('uses the static extension hint for reduced motion and read-only editors', () => {
  motion.matches = true;
  stop = watchEmptyEditorHint(editor);
  vi.advanceTimersByTime(16_000);
  expect(hint()).toBe('');
  motion.matches = false;
  motion.dispatchEvent(new Event('change'));
  vi.advanceTimersByTime(8_000);
  expect(hint()).toContain('输入 [[');
  motion.matches = true;
  motion.dispatchEvent(new Event('change'));
  expect(hint()).toBe('');
  motion.matches = false;
  editor.setEditable(false);
  motion.dispatchEvent(new Event('change'));
  vi.advanceTimersByTime(16_000);
  expect(hint()).toBe('');
});
