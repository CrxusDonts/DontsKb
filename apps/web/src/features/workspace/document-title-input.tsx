import { isImeComposing } from '@dontskb/editor/browser/ime';
import { Textarea } from '@dontskb/ui/kit/textarea';
import { useEffect, useLayoutEffect, useRef } from 'react';

export function DocumentTitleInput({
  title,
  documentId,
  disabled,
  onChange,
  onCompositionChange,
  onEnter,
}: {
  title: string;
  documentId: string | undefined;
  disabled: boolean | undefined;
  onChange: ((title: string) => void) | undefined;
  onCompositionChange: (composing: boolean) => void;
  onEnter: () => void;
}) {
  const input = useRef<HTMLTextAreaElement>(null);
  const composing = useRef(false);
  const commitFrame = useRef(0);
  const touched = useRef(false);
  const previousDocument = useRef(documentId);
  const lastEmitted = useRef(title);
  const compositionCallback = useRef(onCompositionChange);
  compositionCallback.current = onCompositionChange;
  const initialValue = title === '未命名页面' ? '' : title;

  useLayoutEffect(() => {
    if (previousDocument.current !== documentId) {
      previousDocument.current = documentId;
      touched.current = false;
      if (composing.current) {
        composing.current = false;
        compositionCallback.current(false);
      }
      cancelAnimationFrame(commitFrame.current);
      commitFrame.current = 0;
    }
    if (composing.current || !input.current) return;
    const value = title === '未命名页面' && !touched.current ? '' : title;
    if (input.current.value !== value) input.current.value = value;
    lastEmitted.current = title;
  }, [title, documentId]);
  useEffect(
    () => () => {
      cancelAnimationFrame(commitFrame.current);
      if (composing.current) compositionCallback.current(false);
    },
    [],
  );

  const commit = (element: HTMLTextAreaElement) => {
    touched.current = true;
    const value = element.value.replace(/[\r\n]+/g, ' ');
    if (element.value !== value) element.value = value;
    if (lastEmitted.current === value) return;
    lastEmitted.current = value;
    onChange?.(value);
  };

  return (
    <Textarea
      ref={input}
      className="document-title-input m-0 mb-3 block min-h-0 w-full min-w-0 resize-none overflow-hidden rounded-none border-0 bg-transparent px-0 py-0.5 font-kb-ui [[data-reading-font=serif]_&]:font-kb-serif text-[26px] sm:text-[32px] font-[650] leading-[1.24] tracking-[-0.02em] text-kb-ink whitespace-pre-wrap [overflow-wrap:anywhere] transition-colors duration-(--kb-dur-fast) placeholder:text-kb-ink-3 focus-visible:border-0 focus-visible:bg-transparent focus-visible:ring-0 focus-visible:outline-none"
      aria-label="页面标题"
      rows={1}
      placeholder="未命名页面"
      defaultValue={initialValue}
      readOnly={disabled}
      aria-readonly={!!disabled}
      onCompositionStart={() => {
        composing.current = true;
        onCompositionChange(true);
      }}
      onCompositionEnd={event => {
        composing.current = false;
        // Safari can report the candidate's Enter after compositionend.
        cancelAnimationFrame(commitFrame.current);
        commitFrame.current = requestAnimationFrame(() => {
          commitFrame.current = 0;
        });
        commit(event.currentTarget);
        onCompositionChange(false);
      }}
      onChange={event => {
        // Keep native marked text untouched until the IME commits its candidate.
        if (composing.current || (event.nativeEvent as InputEvent).isComposing) return;
        commit(event.currentTarget);
      }}
      onKeyDown={event => {
        if (isImeComposing(event) || composing.current || commitFrame.current) return;
        if (event.key === 'Enter') {
          event.preventDefault();
          onEnter();
          return;
        }
        if (
          event.key === 'ArrowDown' &&
          !event.shiftKey &&
          !event.altKey &&
          !event.ctrlKey &&
          !event.metaKey &&
          event.currentTarget.selectionStart === event.currentTarget.value.length &&
          event.currentTarget.selectionEnd === event.currentTarget.value.length
        ) {
          event.preventDefault();
          onEnter();
        }
      }}
    />
  );
}
