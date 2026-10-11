import { useEffect, useLayoutEffect, useRef } from 'react';
import { Textarea } from '../../ui/textarea';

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
      variant="plain"
      className="document-title-input"
      aria-label="页面标题"
      rows={1}
      placeholder="请输入标题"
      defaultValue={initialValue}
      disabled={disabled}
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
        if (event.key !== 'Enter' || event.nativeEvent.isComposing || composing.current || commitFrame.current) return;
        event.preventDefault();
        onEnter();
      }}
    />
  );
}
